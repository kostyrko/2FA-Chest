import {
  type Account,
  accountLabel,
  changeAccount,
  checkNewAccount,
  InvalidInputError,
  type VaultData,
} from "../core/account";
import { type Bytes, fromBase64 } from "../core/bytes";
import { nextCodeAt, totp } from "../core/otp";
import { readRecoveryKey } from "../core/recovery-key";
import { AUTO_LOCK_CHOICES } from "../shared/auto-lock";
import { CommandError } from "../shared/errors";
import type { AccountView, Handlers, KeeperCommands, StoredVault } from "../shared/messages";
import { MIN_PASSWORD_LENGTH } from "../shared/password-rules";
import {
  type Argon2id,
  changeLocks,
  createVaultKey,
  decryptRecord,
  encryptRecord,
  type PasswordCost,
  unlockVaultKey,
} from "../vault/encryption";
import { UNDOABLE } from "../vault/safe-storage";

/** What is encrypted as one version of the vault. The change is shown in the undo list. */
interface VaultVersion {
  format: 1;
  savedAt: string;
  change: {
    action: "create" | "add-account" | "edit-account" | "delete-account";
    subject: string;
  };
  data: VaultData;
}

interface Unlocked {
  key: CryptoKey;
  autoLockMilliseconds: number;
  usedAt: { clock: number; elapsed: number };
  version: number;
  current: VaultVersion;
  pending?: VaultVersion;
}

export interface KeeperOptions {
  argon2id: Argon2id;
  onLock: () => void;
  /** The computer's clock, in milliseconds since 1970. */
  clock?: () => number;
  /** A timer that does not follow changes of the clock. */
  elapsed?: () => number;
  cost?: PasswordCost;
}

/** Holds the vault key while unlocked. Neither the key nor a secret is ever in an answer. */
export class VaultKeeper implements Handlers<KeeperCommands> {
  readonly #options: Required<Omit<KeeperOptions, "cost">> & Pick<KeeperOptions, "cost">;
  #unlocked: Unlocked | undefined;
  /** Counts locks, so that an unlock still under way when the user locks cannot finish. */
  #locks = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: KeeperOptions) {
    this.#options = { clock: Date.now, elapsed: () => performance.now(), ...options };
  }

  status = async () => {
    this.#lockIfDue();
    return { version: this.#unlocked?.version ?? null };
  };

  create: Handlers<KeeperCommands>["create"] = async (request) => {
    const { password, recoveryKey, autoLockMinutes } = request;
    if (password.length < MIN_PASSWORD_LENGTH) throw new CommandError("weak-password");
    const locks = this.#locks;
    const { argon2id, cost } = this.#options;
    const { header, key } = await createVaultKey(
      password,
      argon2id,
      cost,
      recoveryKey === undefined ? undefined : await recoveryKeyFrom(recoveryKey),
    );
    const first = this.#version("create", "", {
      spaces: [{ id: crypto.randomUUID(), name: "Personal", color: "#2E8B62" }],
      accounts: [],
    });
    this.#open(locks, key, autoLockMinutes, 0, first);
    this.#required().pending = first;
    return header;
  };

  unlock: Handlers<KeeperCommands>["unlock"] = async (request) => {
    const { password, header, vault, autoLockMinutes } = request;
    const locks = this.#locks;
    const key = await unlockVaultKey(header, { password }, this.#options.argon2id);
    this.#open(locks, key, autoLockMinutes, vault.version, await this.#read(key, vault));
    return null;
  };

  checkRecoveryKey: Handlers<KeeperCommands>["checkRecoveryKey"] = async (request) => {
    const recoveryKey = await recoveryKeyFrom(request.recoveryKey);
    await unlockVaultKey(request.header, { recoveryKey }, this.#options.argon2id);
    return null;
  };

  recover: Handlers<KeeperCommands>["recover"] = async (request) => {
    const { header, vault, newPassword, autoLockMinutes } = request;
    if (newPassword.length < MIN_PASSWORD_LENGTH) throw new CommandError("weak-password");
    const locks = this.#locks;
    const changed = await changeLocks(
      header,
      { recoveryKey: await recoveryKeyFrom(request.recoveryKey) },
      { password: newPassword, recoveryKey: await recoveryKeyFrom(request.newRecoveryKey) },
      this.#options.argon2id,
    );
    const current = await this.#read(changed.key, vault);
    this.#open(locks, changed.key, autoLockMinutes, vault.version, current);
    return changed.header;
  };

  checkPassword: Handlers<KeeperCommands>["checkPassword"] = async ({ password, header }) => {
    this.#use();
    await unlockVaultKey(header, { password }, this.#options.argon2id);
    return null;
  };

  changeLocks: Handlers<KeeperCommands>["changeLocks"] = async (request) => {
    const { password, newPassword, newRecoveryKey, header, vault } = request;
    if (newPassword !== undefined && newPassword.length < MIN_PASSWORD_LENGTH) {
      throw new CommandError("weak-password");
    }
    this.#use();
    const locks = this.#locks;
    const changed = await changeLocks(
      header,
      { password },
      {
        ...(newPassword === undefined ? {} : { password: newPassword }),
        ...(newRecoveryKey === undefined
          ? {}
          : {
              recoveryKey: newRecoveryKey === null ? null : await recoveryKeyFrom(newRecoveryKey),
            }),
      },
      this.#options.argon2id,
    );
    // The new locks must open the accounts that are stored now.
    await this.#read(changed.key, vault);
    this.#required();
    if (locks !== this.#locks) throw new CommandError("locked");
    return changed.header;
  };

  setAutoLock: Handlers<KeeperCommands>["setAutoLock"] = async ({ minutes }) => {
    this.#use().autoLockMilliseconds = autoLockTime(minutes);
    this.#lockIfDue();
    return null;
  };

  lock = async () => {
    this.#lock();
    return null;
  };

  touch = async () => {
    this.#use();
    return null;
  };

  view = async () => {
    const { data } = this.#required().current;
    const now = this.#options.clock();
    const accounts = await Promise.all(
      inOrder(data.accounts).map((account) => viewOf(account, now)),
    );
    // Calculating takes a moment, and the vault may have been locked meanwhile.
    this.#required();
    return { spaces: data.spaces, accounts };
  };

  addAccount: Handlers<KeeperCommands>["addAccount"] = async (request) => {
    const unlocked = this.#use();
    const account = checkNewAccount(request.account);
    const { data } = unlocked.current;
    if (!data.spaces.some((space) => space.id === account.spaceId)) {
      throw new InvalidInputError("Unknown space");
    }
    const same = data.accounts.find(({ secret }) => secret === account.secret);
    if (same && request.evenIfDuplicate !== true) {
      const space = data.spaces.find(({ id }) => id === same.spaceId)?.name ?? "";
      return { duplicateOf: { issuer: same.issuer, name: same.name, space } };
    }
    const id = crypto.randomUUID();
    const added: Account = {
      ...account,
      id,
      sites: [],
      pinned: false,
      order: Math.max(0, ...data.accounts.map(({ order }) => order)) + 1,
      createdAt: new Date(this.#options.clock()).toISOString(),
    };
    unlocked.pending = this.#version("add-account", accountLabel(account), {
      ...data,
      accounts: [...data.accounts, added],
    });
    return { added: id };
  };

  editAccount: Handlers<KeeperCommands>["editAccount"] = async ({ id, changes }) => {
    const unlocked = this.#use();
    const { data } = unlocked.current;
    const before = find(data, id);
    const after = changeAccount(before, changes);
    if (JSON.stringify(after) === JSON.stringify(before)) return { changed: false };
    unlocked.pending = this.#version("edit-account", accountLabel(after), {
      ...data,
      accounts: data.accounts.map((account) => (account === before ? after : account)),
    });
    return { changed: true };
  };

  deleteAccount: Handlers<KeeperCommands>["deleteAccount"] = async ({ id }) => {
    const unlocked = this.#use();
    const { data } = unlocked.current;
    const deleted = find(data, id);
    unlocked.pending = this.#version("delete-account", accountLabel(deleted), {
      ...data,
      accounts: data.accounts.filter((account) => account !== deleted),
    });
    return null;
  };

  previewCode: Handlers<KeeperCommands>["previewCode"] = async ({ id, changes }) => {
    const account = changeAccount(find(this.#required().current.data, id), changes);
    const { code, codeEndsAt } = await viewOf(account, this.#options.clock());
    this.#required();
    return { code, codeEndsAt };
  };

  seal: Handlers<KeeperCommands>["seal"] = async ({ version }) => {
    const { key, pending } = this.#required();
    if (!pending) throw new CommandError("failed");
    return encryptRecord(key, UNDOABLE, version, pending);
  };

  verify: Handlers<KeeperCommands>["verify"] = async (stored) => {
    const { key, pending } = this.#required();
    const found = await this.#read(key, stored);
    if (!pending || JSON.stringify(found) !== JSON.stringify(pending)) {
      throw new CommandError("not-saved");
    }
    return null;
  };

  load: Handlers<KeeperCommands>["load"] = async (stored) => {
    const locks = this.#locks;
    const current = await this.#read(this.#required().key, stored);
    const unlocked = this.#required();
    if (locks !== this.#locks) throw new CommandError("locked");
    unlocked.version = stored.version;
    unlocked.current = current;
    delete unlocked.pending;
    return null;
  };

  #open(
    locks: number,
    key: CryptoKey,
    autoLockMinutes: number,
    version: number,
    current: VaultVersion,
  ): void {
    if (locks !== this.#locks) throw new CommandError("locked");
    this.#unlocked = {
      key,
      autoLockMilliseconds: autoLockTime(autoLockMinutes),
      usedAt: this.#now(),
      version,
      current,
    };
    this.#use();
  }

  #now() {
    return { clock: this.#options.clock(), elapsed: this.#options.elapsed() };
  }

  #lock(): void {
    this.#locks++;
    clearTimeout(this.#timer);
    if (!this.#unlocked) return;
    this.#unlocked = undefined;
    this.#options.onLock();
  }

  /**
   * Checked before every answer, because timers stand still while the computer sleeps.
   * The second timer catches a clock that was set back, which would otherwise add time.
   */
  #lockIfDue(): void {
    if (!this.#unlocked) return;
    const { usedAt, autoLockMilliseconds } = this.#unlocked;
    const now = this.#now();
    const idle = Math.max(now.clock - usedAt.clock, now.elapsed - usedAt.elapsed);
    if (idle >= autoLockMilliseconds) {
      this.#lock();
      return;
    }
    // Set again each time, because a timer can fire a little early.
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#lockIfDue(), autoLockMilliseconds - idle);
  }

  #required(): Unlocked {
    this.#lockIfDue();
    if (!this.#unlocked) throw new CommandError("locked");
    return this.#unlocked;
  }

  #use(): Unlocked {
    const unlocked = this.#required();
    unlocked.usedAt = this.#now();
    this.#lockIfDue();
    return unlocked;
  }

  #version(
    action: VaultVersion["change"]["action"],
    subject: string,
    data: VaultData,
  ): VaultVersion {
    const savedAt = new Date(this.#options.clock()).toISOString();
    return { format: 1, savedAt, change: { action, subject }, data };
  }

  async #read(key: CryptoKey, { version, sealed }: StoredVault): Promise<VaultVersion> {
    const content = (await decryptRecord(key, UNDOABLE, version, sealed)) as VaultVersion;
    // Only a newer 2FA Chest could have written this, since the content is authentic.
    if (content.format !== 1) throw new CommandError("failed");
    return content;
  }
}

/** The setting is stored unencrypted, so the longest time is enforced here as well. */
const autoLockTime = (minutes: number) =>
  (minutes > 0 ? Math.min(minutes, ...AUTO_LOCK_CHOICES.slice(-1)) : 1) * 60_000;

async function recoveryKeyFrom(text: string): Promise<Bytes> {
  const key = await readRecoveryKey(text);
  if (!key) throw new InvalidInputError("Invalid recovery key");
  return key;
}

function find(data: VaultData, id: string): Account {
  const account = data.accounts.find((each) => each.id === id);
  // It may have been deleted in another tab.
  if (!account) throw new CommandError("not-found");
  return account;
}

/** Pinned accounts first, and then the newest. */
const inOrder = (accounts: Account[]) =>
  accounts.toSorted((a, b) => Number(b.pinned) - Number(a.pinned) || b.order - a.order);

async function viewOf(account: Account, now: number): Promise<AccountView> {
  const { id, spaceId, issuer, name, pinned, hash, digits, periodSeconds } = account;
  const settings = { secret: fromBase64(account.secret), hash, digits, periodSeconds };
  const codeEndsAt = nextCodeAt(periodSeconds, now);
  const [code, nextCode] = await Promise.all([totp(settings, now), totp(settings, codeEndsAt)]);
  return {
    id,
    spaceId,
    issuer,
    name,
    pinned,
    code,
    nextCode,
    codeEndsAt,
    hash,
    digits,
    periodSeconds,
  };
}
