import { AUTO_LOCK_CHOICES } from "../shared/auto-lock";
import { CommandError, errorCode } from "../shared/errors";
import type {
  Handlers,
  KeeperCommands,
  PageCommands,
  Proof,
  ReplyOf,
  RequestOf,
  SealedName,
  StoredRecord,
  StoredRecords,
} from "../shared/messages";
import {
  DamagedDataError,
  type Encrypted,
  hasBackupKey,
  hasPassword,
  hasRecoveryKey,
  isOpen,
  passkeyPlace,
  type VaultHeader,
} from "../vault/encryption";
import { type Change, COUNTERS, HISTORY, type SafeStorage, UNDOABLE } from "../vault/safe-storage";
import type { DeviceSettings } from "./device-settings";

const HEADER = "header";

const FREE_ATTEMPTS = 3;
const FIRST_WAIT = 5_000;
const LONGEST_WAIT = 300_000;

/** After three wrong passwords: 5 seconds, then twice as long each time, up to 5 minutes. */
export function waitAfter(wrongAttempts: number): number {
  if (wrongAttempts < FREE_ATTEMPTS) return 0;
  return Math.min(FIRST_WAIT * 2 ** (wrongAttempts - FREE_ATTEMPTS), LONGEST_WAIT);
}

export type AskKeeper = <Name extends keyof KeeperCommands>(
  command: Name,
  request: RequestOf<KeeperCommands, Name>,
) => Promise<ReplyOf<KeeperCommands, Name>>;

interface Stored extends StoredRecords {
  header: unknown;
}

export interface ServiceOptions {
  storage: SafeStorage;
  askKeeper: AskKeeper;
  device: DeviceSettings;
}

/**
 * Moves encrypted data between storage and the keeper. It keeps nothing it cannot lose,
 * because Chrome stops the service worker whenever it has been quiet for a while.
 */
export class VaultService implements Handlers<PageCommands> {
  readonly #options: ServiceOptions;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: ServiceOptions) {
    this.#options = options;
  }

  state: Handlers<PageCommands>["state"] = async () => {
    const autoLockMinutes = await this.#options.device.autoLockMinutes();
    const lastSpace = await this.#options.device.lastSpace();
    const isPasswordDue = await this.#options.device.isPasswordDue();
    const reminderHiddenFor = await this.#options.device.reminderHiddenFor();
    const workbench = await this.#options.device.workbench();
    const clearsClipboard = await this.#options.device.clearsClipboard();
    const always = {
      ...{ autoLockMinutes, lastSpace, reminderHiddenFor },
      ...{ workbench, clearsClipboard },
    };
    const keys = { hasRecoveryKey: false, canKeyOpenBackups: false };
    const locks = { hasPassword: false, passkey: null, ...keys };
    const closed = { waitUntil: null, isPasswordDue: false, ...locks, ...always };
    let stored: Stored | undefined;
    try {
      stored = await this.#stored();
    } catch (error) {
      if (error instanceof DamagedDataError)
        return { vault: "damaged", ...closed, waitUntil: await this.#waitUntil() };
      throw error;
    }
    if (!stored) return { vault: "none", ...closed };
    const { header } = stored;
    let isUnlocked: boolean;
    try {
      isUnlocked = await this.#isUnlocked(stored);
    } catch (error) {
      if (error instanceof CommandError && error.code === "damaged") {
        return { vault: "damaged", ...closed, waitUntil: await this.#waitUntil() };
      }
      throw error;
    }
    return {
      vault: isUnlocked ? "unlocked" : "locked",
      waitUntil: await this.#waitUntil(),
      hasPassword: hasPassword(header),
      isPasswordDue: hasPassword(header) && isPasswordDue,
      hasRecoveryKey: hasRecoveryKey(header),
      canKeyOpenBackups: hasBackupKey(header),
      passkey: passkeyPlace(header),
      ...always,
    };
  };

  setup: Handlers<PageCommands>["setup"] = (request) =>
    this.#inTurn(async () => {
      if (await this.#stored()) throw new CommandError("already-exists");
      const { askKeeper, device } = this.#options;
      const header = await askKeeper("create", {
        ...request,
        autoLockMinutes: await device.autoLockMinutes(),
      });
      await this.#saveHeader(header, (change) => this.#save(["vault"], [change]));
      if (request.password !== undefined) await device.setPasswordUsed();
      return null;
    });

  unlock: Handlers<PageCommands>["unlock"] = ({ password }) =>
    this.#inTurn(async () => {
      const stored = await this.#stored();
      if (!stored) throw new CommandError("no-vault");
      const { askKeeper, device } = this.#options;
      const autoLockMinutes = await device.autoLockMinutes();
      await this.#tryPassword(() => askKeeper("unlock", { password, ...stored, autoLockMinutes }));
      return null;
    });

  /** The waits after wrong passwords don't apply, because nobody can guess a passkey. */
  unlockWithPasskey: Handlers<PageCommands>["unlockWithPasskey"] = ({ secret }) =>
    this.#inTurn(async () => {
      const stored = await this.#stored();
      if (!stored) throw new CommandError("no-vault");
      const { askKeeper, device } = this.#options;
      const isDue = hasPassword(stored.header) && (await device.isPasswordDue());
      if (isDue) throw new CommandError("password-needed");
      const autoLockMinutes = await device.autoLockMinutes();
      return askKeeper("unlockWithPasskey", { secret, ...stored, autoLockMinutes });
    });

  checkProof: Handlers<PageCommands>["checkProof"] = (proof) =>
    this.#inTurn(async () => {
      await this.#checkProof(proof);
      return null;
    });

  changeLocks: Handlers<PageCommands>["changeLocks"] = (request) =>
    this.#inTurn(async () => {
      const { askKeeper, device, storage } = this.#options;
      await this.#syncKeeper();
      const stored = await this.#openedVault();
      const { header, isNewKey } = await this.#tryProof(request, () =>
        askKeeper("changeLocks", { ...request, ...stored }),
      );
      // If this fails, the vault stays open, and the locks that were saved before still count.
      // Undo copies made without any lock would keep everything readable, so they go.
      if (isNewKey)
        await this.#save(["vault", "counters", "history"], [headerChange(header)], true);
      else await storage.save([headerChange(header)]);
      if (request.newPassword) await device.setPasswordUsed();
      const minutes = isOpen(header) ? null : await device.autoLockMinutes();
      await askKeeper("setAutoLock", { minutes }).catch((error) => {
        // Everything is saved. If the vault was locked just now, the time is set on unlocking.
        if (!(error instanceof CommandError && error.code === "locked")) throw error;
      });
      return null;
    });

  setAutoLock: Handlers<PageCommands>["setAutoLock"] = ({ minutes, ...proof }) =>
    this.#inTurn(async () => {
      if (!AUTO_LOCK_CHOICES.includes(minutes)) throw new CommandError("invalid");
      const { askKeeper, device } = this.#options;
      const { header } = await this.#openedVault();
      // Kept for the day when there is a lock again.
      if (isOpen(header)) throw new CommandError("invalid");
      // A shorter time only makes the vault safer, so it needs no proof.
      if (minutes > (await device.autoLockMinutes())) {
        if (Object.values(proof).every((each) => each === undefined)) {
          throw new CommandError("password-needed");
        }
        await this.#checkProof(proof);
      }
      await device.setAutoLockMinutes(minutes);
      await askKeeper("setAutoLock", { minutes });
      return null;
    });

  checkRecoveryKey: Handlers<PageCommands>["checkRecoveryKey"] = ({ recoveryKey }) =>
    this.#inTurn(async () => {
      const stored = await this.#stored();
      if (!stored) throw new CommandError("no-vault");
      const { header } = stored;
      return this.#options.askKeeper("checkRecoveryKey", { recoveryKey, header });
    });

  /** The waits after wrong passwords don't apply, because a recovery key cannot be guessed. */
  recover: Handlers<PageCommands>["recover"] = (request) =>
    this.#inTurn(async () => {
      const stored = await this.#stored();
      if (!stored) throw new CommandError("no-vault");
      const { askKeeper, device, storage } = this.#options;
      const autoLockMinutes = await device.autoLockMinutes();
      const header = await askKeeper("recover", { ...request, ...stored, autoLockMinutes });
      await this.#saveHeader(header, (change) => storage.save([change]));
      await device.setAttempts({ wrong: 0, at: 0 });
      await device.setPasswordUsed();
      return null;
    });

  rescueView: Handlers<PageCommands>["rescueView"] = () =>
    this.#inTurn(async () => {
      const { storage } = this.#options;
      try {
        const header = (await storage.read(HEADER))?.content;
        if (header === undefined) throw new DamagedDataError("The header is missing");
        const canGoBack = (await storage.undoVersions()).length > 0;
        return { canGoBack, hasPassword: hasPassword(header), passkey: passkeyPlace(header) };
      } catch (error) {
        if (!(error instanceof DamagedDataError)) throw error;
        return { canGoBack: false, hasPassword: false, passkey: null };
      }
    });

  rescue: Handlers<PageCommands>["rescue"] = ({ password, passkeySecret }) =>
    this.#inTurn(async () => {
      const { askKeeper, device, storage } = this.#options;
      const header = (await storage.read(HEADER))?.content;
      const current = await storage.read(UNDOABLE).catch(() => undefined);
      const [counters, history] = [await storage.read(COUNTERS), await storage.read(HISTORY)];
      const others = {
        header,
        counters: counters ? sealedRecord(counters) : null,
        history: history ? sealedRecord(history) : null,
        autoLockMinutes: await device.autoLockMinutes(),
      };
      const open = async (vault: StoredRecord) => {
        const stored = { ...others, vault };
        if (password !== undefined) {
          await this.#tryPassword(() => askKeeper("unlock", { ...stored, password }));
        } else if (passkeySecret !== undefined) {
          await askKeeper("unlockWithPasskey", { ...stored, secret: passkeySecret });
        } else await askKeeper("open", stored);
      };
      const versions = [current?.version, ...(await storage.undoVersions())];
      for (const version of versions) {
        if (version === undefined) continue;
        const isEarlier = version !== current?.version;
        const record = isEarlier ? await storage.readUndo(version).catch(() => null) : current;
        if (!record) continue;
        try {
          await open(sealedRecord(record));
        } catch (error) {
          // Anything else, such as a wrong password, ends the search.
          if (error instanceof CommandError && error.code === "damaged") continue;
          throw error;
        }
        try {
          if (isEarlier) await storage.goBackTo(version);
        } catch (error) {
          await this.lock({});
          throw error;
        }
        return { isEarlier };
      }
      throw new CommandError("damaged");
    });

  startAgain: Handlers<PageCommands>["startAgain"] = () =>
    this.#inTurn(async () => {
      const { askKeeper, device, storage } = this.#options;
      // Whoever can open the vault has better ways, and should not lose it by mistake.
      const isOpenNow = await this.#openedVault().then(
        () => true,
        (error) => {
          if (["locked", "damaged"].includes(errorCode(error))) return false;
          throw error;
        },
      );
      if (isOpenNow) throw new CommandError("invalid");
      await askKeeper("lock", {});
      await storage.clear();
      await device.clear();
      return null;
    });

  /** Does not wait for its turn: locking must work while something else is under way. */
  lock: Handlers<PageCommands>["lock"] = () => this.#options.askKeeper("lock", {});

  touch: Handlers<PageCommands>["touch"] = () => this.#options.askKeeper("touch", {});

  view: Handlers<PageCommands>["view"] = () =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      return this.#options.askKeeper("view", {});
    });

  addAccount: Handlers<PageCommands>["addAccount"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const reply = await this.#options.askKeeper("addAccount", request);
      // The first counter is saved in the same step, so an account never lacks one.
      const isCounted = request.account.type === "hotp";
      if ("added" in reply) await this.#save(isCounted ? ["vault", "counters"] : ["vault"]);
      return reply;
    });

  showSecret: Handlers<PageCommands>["showSecret"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { header } = await this.#openedVault();
      return this.#tryProof(request, () =>
        this.#options.askKeeper("showSecret", { ...request, header }),
      );
    });

  /** The new counter is saved first. An interruption skips a code, and never repeats one. */
  newCode: Handlers<PageCommands>["newCode"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      await this.#options.askKeeper("newCode", request);
      await this.#save(["counters"]);
      return null;
    });

  previewCode: Handlers<PageCommands>["previewCode"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      return this.#options.askKeeper("previewCode", request);
    });

  editAccount: Handlers<PageCommands>["editAccount"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { changed } = await this.#options.askKeeper("editAccount", request);
      if (changed) await this.#save(["vault"]);
      return null;
    });

  explainCodes: Handlers<PageCommands>["explainCodes"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      return this.#options.askKeeper("explainCodes", request);
    });

  fixAccount: Handlers<PageCommands>["fixAccount"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const reply = await this.#options.askKeeper("fixAccount", request);
      await this.#save(["vault"]);
      return reply;
    });

  deleteAccount: Handlers<PageCommands>["deleteAccount"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      await this.#options.askKeeper("deleteAccount", request);
      await this.#save(["vault"]);
      return null;
    });

  changeSpaces: Handlers<PageCommands>["changeSpaces"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { changed } = await this.#options.askKeeper("changeSpaces", request);
      if (changed) await this.#save(["vault"]);
      return null;
    });

  setLastSpace: Handlers<PageCommands>["setLastSpace"] = ({ id }) =>
    this.#inTurn(async () => {
      await this.#openedVault();
      if (id !== null && typeof id !== "string") throw new CommandError("invalid");
      await this.#options.device.setLastSpace(id);
      return null;
    });

  makeBackup: Handlers<PageCommands>["makeBackup"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { header } = await this.#openedVault();
      return this.#tryProof(request, () =>
        this.#options.askKeeper("makeBackup", { ...request, header }),
      );
    });

  /** The passphrase is the file's own, so wrong ones don't count against the vault. */
  checkBackup: Handlers<PageCommands>["checkBackup"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { askKeeper, device } = this.#options;
      const check = await askKeeper("checkBackup", request);
      if (check.matching === check.total) {
        await this.#save(["counters"]);
        await device.setReminderHiddenFor(0);
      }
      return check;
    });

  openBackup: Handlers<PageCommands>["openBackup"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      return this.#options.askKeeper("openBackup", request);
    });

  restore: Handlers<PageCommands>["restore"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { result, records } = await this.#options.askKeeper("restore", request);
      await this.#save(records);
      return result;
    });

  collect: Handlers<PageCommands>["collect"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      return this.#options.askKeeper("collect", request);
    });

  importView: Handlers<PageCommands>["importView"] = () =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      return this.#options.askKeeper("importView", {});
    });

  importAccounts: Handlers<PageCommands>["importAccounts"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const reply = await this.#options.askKeeper("importAccounts", request);
      await this.#save(["vault", "counters"]);
      return reply;
    });

  undoList: Handlers<PageCommands>["undoList"] = () =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { askKeeper, storage } = this.#options;
      const copies: StoredRecord[] = [];
      for (const version of await storage.undoVersions()) {
        // One that is missing can't be gone back to. The others still can.
        const copy = await storage.readUndo(version).catch(() => undefined);
        if (copy) copies.push(sealedRecord(copy));
      }
      return askKeeper("undoList", { copies });
    });

  undo: Handlers<PageCommands>["undo"] = ({ version, before }) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { askKeeper, storage } = this.#options;
      const { vault } = await this.#openedVault();
      const isThere = (await storage.undoVersions()).includes(before);
      if (vault.version !== version || !isThere) throw new CommandError("not-found");
      await askKeeper("undo", { copy: sealedRecord(await storage.readUndo(before)) });
      await this.#save(["vault"]);
      return null;
    });

  removeForGood: Handlers<PageCommands>["removeForGood"] = ({ id }) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { askKeeper, storage } = this.#options;
      await storage.rewriteUndo(
        async (copy, version) =>
          askKeeper("withoutAccount", { id, copy: sealedRecord(copy), version }).catch((error) => {
            // Nobody can read this copy, so it would only keep what the user wants to be gone.
            if (error instanceof CommandError && error.code === "damaged") return undefined;
            throw error;
          }),
        async (stored, version) => {
          await askKeeper("checkWithout", { id, copy: { version, sealed: stored as Encrypted } });
        },
      );
      return null;
    });

  recordUse: Handlers<PageCommands>["recordUse"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { changed } = await this.#options.askKeeper("recordUse", request);
      if (changed) await this.#save(["history"]);
      return null;
    });

  history: Handlers<PageCommands>["history"] = () =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      const { changed, ...view } = await this.#options.askKeeper("history", {});
      if (changed) await this.#save(["history"]);
      return view;
    });

  changeHistory: Handlers<PageCommands>["changeHistory"] = (request) =>
    this.#inTurn(async () => {
      await this.#syncKeeper();
      await this.#options.askKeeper("changeHistory", request);
      await this.#save(["history"]);
      return null;
    });

  codeTest: Handlers<PageCommands>["codeTest"] = (request) =>
    this.#inTurn(async () => {
      // Codes that are not of now are for testers only.
      if (!(await this.#options.device.workbench())) throw new CommandError("invalid");
      await this.#syncKeeper();
      return this.#options.askKeeper("codeTest", request);
    });

  hideBackupReminder: Handlers<PageCommands>["hideBackupReminder"] = ({ missing }) =>
    this.#inTurn(async () => {
      await this.#openedVault();
      if (!Number.isSafeInteger(missing)) throw new CommandError("invalid");
      await this.#options.device.setReminderHiddenFor(missing);
      return null;
    });

  setWorkbench: Handlers<PageCommands>["setWorkbench"] = ({ on }) =>
    this.#inTurn(async () => {
      await this.#openedVault();
      if (typeof on !== "boolean") throw new CommandError("invalid");
      await this.#options.device.setWorkbench(on);
      return null;
    });

  setClearsClipboard: Handlers<PageCommands>["setClearsClipboard"] = ({ on }) =>
    this.#inTurn(async () => {
      await this.#openedVault();
      if (typeof on !== "boolean") throw new CommandError("invalid");
      await this.#options.device.setClearsClipboard(on);
      return null;
    });

  // Not in turn, and also after a lock: the code is in the clipboard already.
  codeCopied: Handlers<PageCommands>["codeCopied"] = async () => {
    if (!(await this.#options.device.clearsClipboard())) return null;
    return this.#options.askKeeper("clearClipboard", {});
  };

  setFilter: Handlers<PageCommands>["setFilter"] = (filter) =>
    this.#inTurn(async () => {
      await this.#openedVault();
      await this.#options.askKeeper("setFilter", filter);
      return null;
    });

  /** Counts wrong passwords and makes the next attempt wait, wherever a password is asked for. */
  async #tryPassword<T>(attempt: () => Promise<T>): Promise<T> {
    if ((await this.#waitUntil()) !== null) throw new CommandError("wait");
    const { device } = this.#options;
    const before = await device.attempts();
    // Counted before trying, so that closing the browser in time does not avoid the wait.
    await device.setAttempts({ wrong: before.wrong + 1, at: Date.now() });
    let result: T;
    try {
      result = await attempt();
    } catch (error) {
      const isWrong = error instanceof CommandError && error.code === "wrong-password";
      if (!isWrong) await device.setAttempts(before);
      throw error;
    }
    await device.setAttempts({ wrong: 0, at: 0 });
    await device.setPasswordUsed();
    return result;
  }

  /** Only passwords can be guessed, so only they are counted. */
  #tryProof<T>({ password }: Proof, attempt: () => Promise<T>): Promise<T> {
    return password === undefined ? attempt() : this.#tryPassword(attempt);
  }

  async #checkProof(proof: Proof): Promise<void> {
    const { header } = await this.#openedVault();
    await this.#tryProof(proof, () => this.#options.askKeeper("checkProof", { ...proof, header }));
  }

  /** A vault without locks is opened here whenever it is not. */
  async #isUnlocked(stored: Stored): Promise<boolean> {
    const { askKeeper } = this.#options;
    const { versions } = await askKeeper("status", {});
    if (versions !== null) return true;
    if (!isOpen(stored.header)) return false;
    await askKeeper("open", { ...stored });
    return true;
  }

  /** What is stored, provided that the vault is unlocked. */
  async #openedVault(): Promise<Stored> {
    const stored = await this.#stored();
    if (!stored) throw new CommandError("no-vault");
    if (!(await this.#isUnlocked(stored))) throw new CommandError("locked");
    return stored;
  }

  async #waitUntil(): Promise<number | null> {
    const { wrong, at } = await this.#options.device.attempts();
    const wait = waitAfter(wrong);
    const now = Date.now();
    // If the clock was set back, the wait must not become longer than it was meant to be.
    const until = Math.min(at, now) + wait;
    return until > now ? until : null;
  }

  async #stored(): Promise<Stored | undefined> {
    const { storage } = this.#options;
    const header = await storage.read(HEADER);
    const vault = await storage.read(UNDOABLE);
    const counters = await storage.read(COUNTERS);
    const history = await storage.read(HISTORY);
    if (!header && !vault) return undefined;
    if (!header || !vault) throw new DamagedDataError("Part of the vault is missing");
    return {
      header: header.content,
      vault: sealedRecord(vault),
      counters: counters ? sealedRecord(counters) : null,
      history: history ? sealedRecord(history) : null,
    };
  }

  async #saveHeader(header: VaultHeader, save: (change: Change) => Promise<void>) {
    try {
      await save(headerChange(header));
    } catch (error) {
      // Nothing may look unlocked with a password that was never saved.
      await this.lock({});
      throw error;
    }
  }

  /** Saves the records that the keeper has prepared, together with any other changes given. */
  async #save(names: SealedName[], others: Change[] = [], dropsUndo = false): Promise<void> {
    const { askKeeper, storage } = this.#options;
    const prepared = names.map(
      (name): Change => ({
        name,
        make: (version) => askKeeper("seal", { name, version }),
        check: async (stored, version) => {
          await askKeeper("verify", { name, version, sealed: stored as Encrypted });
        },
      }),
    );
    await storage.save([...others, ...prepared], { dropsUndo });
    // The change is saved at this point. If the vault was locked just now, it is loaded
    // at the next unlock instead.
    await this.#syncKeeper().catch((error) => {
      if (!(error instanceof CommandError && error.code === "locked")) throw error;
    });
  }

  /** The service worker may have stopped between saving a change and telling the keeper. */
  async #syncKeeper(): Promise<void> {
    const { vault, counters, history } = await this.#openedVault();
    const { versions } = await this.#options.askKeeper("status", {});
    const isCurrent =
      vault.version === versions?.vault &&
      (counters?.version ?? 0) === versions.counters &&
      (history?.version ?? 0) === versions.history;
    if (!isCurrent) await this.#options.askKeeper("load", { vault, counters, history });
  }

  #inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(task);
    this.#queue = result.catch(() => {});
    return result;
  }
}

const sealedRecord = ({ version, content }: { version: number; content: unknown }) =>
  ({ version, sealed: content as Encrypted }) satisfies StoredRecord;

const headerChange = (header: VaultHeader): Change => ({
  name: HEADER,
  make: async () => header,
  check: async (stored) => {
    // The order of fields may differ after storage, so each one is compared.
    if (!sameContent(stored, header)) throw new CommandError("not-saved");
  },
});

function sameContent(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return a === b;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) =>
      sameContent((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}
