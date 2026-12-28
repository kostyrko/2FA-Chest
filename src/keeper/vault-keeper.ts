import {
  type Account,
  accountLabel,
  changeAccount,
  checkLabels,
  checkNewAccount,
  type Labels,
  type VaultData,
} from "../core/account";
import { type BackupContent, backupContent, codeSettings, compareBackup } from "../core/backup";
import { encodeBase32 } from "../core/base32";
import { type Bytes, fromBase64 } from "../core/bytes";
import {
  type Attempt,
  answered,
  type CaseName,
  isCase,
  LONGEST_NOTE,
  newRun,
  stepFor,
  type TestRun,
  windowOf,
} from "../core/code-tests";
import { type ExportPart, readCode } from "../core/google-export";
import { addUse, type History, NO_HISTORY, setOutcome, withoutOld } from "../core/history";
import { InvalidInputError } from "../core/invalid-input";
import { hotp, nextCodeAt, timeStep, totp } from "../core/otp";
import { readRecoveryKey } from "../core/recovery-key";
import { asExplained, explainCodes, type TypedCode } from "../core/rejected-code";
import { lostAccounts, matchAccounts, restore } from "../core/restore";
import { makeSetupLink } from "../core/setup-link";
import { checkSites } from "../core/sites";
import { changeSpaces, SPACE_COLORS } from "../core/spaces";
import { AUTO_LOCK_CHOICES } from "../shared/auto-lock";
import { CommandError } from "../shared/errors";
import type {
  AccountSummary,
  AccountView,
  ChangeLocksRequest,
  Handlers,
  ImportView,
  KeeperCommands,
  LabelFilter,
  Proof,
  RunView,
  SealedName,
  StoredRecord,
  StoredRecords,
  TestRequest,
  VaultAction,
} from "../shared/messages";
import { MIN_PASSWORD_LENGTH } from "../shared/password-rules";
import { makeBackupFile, openBackupFile } from "../vault/backup-file";
import {
  type Argon2id,
  backupKeyFrom,
  backupKeyOf,
  changeLocks,
  createVaultKey,
  DamagedDataError,
  decryptRecord,
  encryptRecord,
  hasPassword,
  isOpen,
  type NewLocks,
  type Opener,
  type PasswordCost,
  unlockVaultKey,
} from "../vault/encryption";
import { COUNTERS, HISTORY, UNDOABLE } from "../vault/safe-storage";

/** What is encrypted as one version of the vault. The change is shown in the undo list. */
interface VaultVersion {
  format: 1;
  savedAt: string;
  change: {
    action: VaultAction;
    subject: string;
  };
  data: VaultData;
}

/** What must never go back to an earlier state when the user undoes a change. */
interface Counters {
  format: 1;
  /** For each counter-based account, the counter of its next code. */
  next: Record<string, number>;
  /** Missing until a backup file was checked. */
  backup?: {
    checkedAt: string;
    /** For each account in a checked file, the code settings that it has there. */
    accounts: Record<string, string>;
  };
}

const NO_COUNTERS: Counters = { format: 1, next: {} };

/** What is decrypted from storage, with the version of each record. */
interface Contents {
  versions: Record<SealedName, number>;
  vault: VaultVersion;
  counters: Counters;
  history: History;
}

/** What was read from QR codes and links, before the user chooses what to save. */
interface Collected {
  /** By their links, so that reading a picture twice changes nothing. */
  single: Map<string, Draft>;
  /** The parts of the latest export. */
  parts: Map<number, ExportPart>;
}
type Draft = ExportPart["accounts"][number];

const nothingCollected = (): Collected => ({ single: new Map(), parts: new Map() });

interface Pending {
  vault?: VaultVersion;
  counters?: Counters;
  history?: History;
  codeFor?: string;
  /** The collected accounts are saved, so they can go. */
  endsImport?: boolean;
  /** Replaces the vault key, together with everything that is encrypted with it. */
  key?: CryptoKey;
}

interface Unlocked extends Contents {
  key: CryptoKey;
  /** Null for a vault without locks. */
  autoLockMilliseconds: number | null;
  usedAt: { clock: number; elapsed: number };
  /** Changes that were worked out, but not saved yet. */
  pending: Pending;
  /** Counter-based accounts whose last code the user has asked for since unlocking. */
  asked: Set<string>;
  /** The backup that the user is looking at, before restoring from it. */
  opened?: { token: string; content: BackupContent };
  collected: Collected;
  filter: LabelFilter;
  /** Code tests, by account. They are gone with the next lock. */
  tests: Map<string, TestRun>;
  testing: string | null;
}

export interface KeeperOptions {
  argon2id: Argon2id;
  onLock: () => void;
  emptyClipboard?: () => void;
  /** The computer's clock, in milliseconds since 1970. */
  clock?: () => number;
  /** A timer that does not follow changes of the clock. */
  elapsed?: () => number;
  cost?: PasswordCost;
}

/**
 * Holds the vault key while unlocked. The key is never in an answer. A secret is in one only
 * for `showSecret`, which checks the proof here again and gives out a single account.
 */
export class VaultKeeper implements Handlers<KeeperCommands> {
  readonly #options: Required<Omit<KeeperOptions, "cost">> & Pick<KeeperOptions, "cost">;
  #unlocked: Unlocked | undefined;
  /** Counts locks, so that an unlock still under way when the user locks cannot finish. */
  #locks = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Runs from a copy until the clipboard is cleared. A lock does not stop it. */
  #clipboard: ReturnType<typeof setTimeout> | undefined;

  constructor(options: KeeperOptions) {
    this.#options = {
      ...{ clock: Date.now, elapsed: () => performance.now(), emptyClipboard: () => {} },
      ...options,
    };
  }

  status = async () => {
    this.#lockIfDue();
    return { versions: this.#unlocked?.versions ?? null };
  };

  create: Handlers<KeeperCommands>["create"] = async (request) => {
    const { password, recoveryKey, passkey, noLocks, autoLockMinutes } = request;
    const locks = this.#locks;
    const { argon2id, cost } = this.#options;
    const { header, key } = await createVaultKey(
      await locksFrom({
        newPassword: password,
        newRecoveryKey: recoveryKey,
        newPasskey: passkey,
        noLocks,
      }),
      argon2id,
      cost,
    );
    const first = this.#version("create", "", {
      spaces: [{ id: crypto.randomUUID(), name: "Personal", color: SPACE_COLORS[0] ?? "" }],
      accounts: [],
    });
    const versions = { vault: 0, counters: 0, history: 0 };
    const contents = { versions, vault: first, counters: NO_COUNTERS, history: NO_HISTORY };
    this.#open(locks, key, isOpen(header) ? null : autoLockMinutes, contents);
    this.#required().pending = { vault: first };
    return header;
  };

  unlock: Handlers<KeeperCommands>["unlock"] = async (request) => {
    const { password, header, autoLockMinutes } = request;
    const locks = this.#locks;
    const key = await unlockVaultKey(header, { password }, this.#options.argon2id);
    this.#open(locks, key, autoLockMinutes, await readAll(key, request));
    return null;
  };

  unlockWithPasskey: Handlers<KeeperCommands>["unlockWithPasskey"] = async (request) => {
    const { header, autoLockMinutes } = request;
    const locks = this.#locks;
    const opener = { passkeySecret: secretFrom(request.secret) };
    const key = await unlockVaultKey(header, opener, this.#options.argon2id);
    this.#open(locks, key, autoLockMinutes, await readAll(key, request));
    return null;
  };

  open: Handlers<KeeperCommands>["open"] = async (request) => {
    const locks = this.#locks;
    const key = await unlockVaultKey(request.header, { nothing: true }, this.#options.argon2id);
    const contents = await readAll(key, request);
    // Another page may have been quicker, and may be saving a change already.
    if (!this.#unlocked) this.#open(locks, key, null, contents);
    return null;
  };

  checkRecoveryKey: Handlers<KeeperCommands>["checkRecoveryKey"] = async (request) => {
    const recoveryKey = await recoveryKeyFrom(request.recoveryKey);
    await unlockVaultKey(request.header, { recoveryKey }, this.#options.argon2id);
    return null;
  };

  recover: Handlers<KeeperCommands>["recover"] = async (request) => {
    const { header, newPassword, autoLockMinutes } = request;
    if (newPassword.length < MIN_PASSWORD_LENGTH) throw new CommandError("weak-password");
    const locks = this.#locks;
    const changed = await changeLocks(
      header,
      { recoveryKey: await recoveryKeyFrom(request.recoveryKey) },
      { password: newPassword, recoveryKey: await recoveryKeyFrom(request.newRecoveryKey) },
      this.#options.argon2id,
      this.#options.cost,
    );
    this.#open(locks, changed.key, autoLockMinutes, await readAll(changed.key, request));
    return changed.header;
  };

  checkProof: Handlers<KeeperCommands>["checkProof"] = async (request) => {
    this.#use();
    await unlockVaultKey(request.header, openerFrom(request), this.#options.argon2id);
    return null;
  };

  showSecret: Handlers<KeeperCommands>["showSecret"] = async (request) => {
    this.#use();
    await unlockVaultKey(request.header, openerFrom(request), this.#options.argon2id);
    const { id } = request;
    const { vault, counters } = this.#required();
    const account = find(vault.data, id);
    const counter = counters.next[id];
    if (account.type === "hotp" && counter === undefined) {
      throw new DamagedDataError("The counter is missing");
    }
    return {
      secret: encodeBase32(fromBase64(account.secret)),
      link: makeSetupLink({ ...account, ...(counter === undefined ? {} : { counter }) }),
    };
  };

  changeLocks: Handlers<KeeperCommands>["changeLocks"] = async (request) => {
    this.#use();
    const locks = this.#locks;
    const { argon2id, cost } = this.#options;
    const changed = await changeLocks(
      request.header,
      openerFrom(request),
      await locksFrom(request as LockRequest),
      argon2id,
      cost,
    );
    // The new locks must open the accounts that are stored now.
    if (!changed.isNewKey) await readAll(changed.key, request);
    const unlocked = this.#required();
    if (locks !== this.#locks) throw new CommandError("locked");
    const { header, key, isNewKey } = changed;
    if (isNewKey) {
      const { vault, counters, history } = unlocked;
      unlocked.pending = { key, vault, counters, history };
    }
    return { header, isNewKey };
  };

  setAutoLock: Handlers<KeeperCommands>["setAutoLock"] = async ({ minutes }) => {
    this.#use().autoLockMilliseconds = minutes === null ? null : autoLockTime(minutes);
    this.#lockIfDue();
    return null;
  };

  /** Without a lock there is nothing to keep out, and open pages would lose their work. */
  lock = async () => {
    if (this.#unlocked?.autoLockMilliseconds !== null) this.#lock();
    return null;
  };

  touch = async () => {
    this.#use();
    return null;
  };

  view = async () => {
    const { vault, counters, asked, filter, testing } = this.#required();
    const { data } = vault;
    const now = this.#options.clock();
    const accounts = await Promise.all(
      inOrder(data.accounts).map((account) => {
        const next = asked.has(account.id) ? counters.next[account.id] : undefined;
        return viewOf(account, now, next === undefined ? undefined : next - 1);
      }),
    );
    // Calculating takes a moment, and the vault may have been locked meanwhile.
    this.#required();
    const { checkedAt = null, accounts: saved = {} } = counters.backup ?? {};
    const missing = data.accounts.filter((each) => saved[each.id] !== codeSettings(each)).length;
    return {
      ...{ spaces: data.spaces, accounts, filter },
      // The account may have been deleted meanwhile.
      testing: data.accounts.some(({ id }) => id === testing) ? testing : null,
      backup: { missing, checkedAt },
    };
  };

  setFilter: Handlers<KeeperCommands>["setFilter"] = async (filter) => {
    const labels = {
      ...(filter.environment === null ? {} : { environment: filter.environment }),
      ...(filter.role === null ? {} : { role: filter.role }),
    };
    const { environment = null, role = null } = checkLabels(labels);
    this.#use().filter = { environment, role };
    return null;
  };

  addAccount: Handlers<KeeperCommands>["addAccount"] = async (request) => {
    const unlocked = this.#use();
    const { counter, ...account } = checkNewAccount(request.account);
    const { data } = unlocked.vault;
    checkSpace(data, account);
    const same = data.accounts.find(({ secret }) => secret === account.secret);
    if (same && request.evenIfDuplicate !== true) {
      const space = data.spaces.find(({ id }) => id === same.spaceId)?.name ?? "";
      return { duplicateOf: { issuer: same.issuer, name: same.name, space } };
    }
    const id = crypto.randomUUID();
    const added: Account = {
      ...account,
      id,
      sites: checkSites(request.account.sites ?? []),
      pinned: false,
      order: Math.max(0, ...data.accounts.map(({ order }) => order)) + 1,
      createdAt: new Date(this.#options.clock()).toISOString(),
    };
    const vault = this.#version("add-account", accountLabel(account), {
      ...data,
      accounts: [...data.accounts, added],
    });
    const isCounted = counter !== undefined;
    const counters = isCounted ? { counters: withCounter(unlocked, id, counter) } : {};
    unlocked.pending = { vault, ...counters };
    return { added: id };
  };

  editAccount: Handlers<KeeperCommands>["editAccount"] = async ({ id, changes }) => {
    const unlocked = this.#use();
    const { data } = unlocked.vault;
    const before = find(data, id);
    const after = changeAccount(before, changes);
    checkSpace(data, after);
    if (JSON.stringify(after) === JSON.stringify(before)) return { changed: false };
    unlocked.pending = {
      vault: this.#version("edit-account", accountLabel(after), {
        ...data,
        accounts: data.accounts.map((account) => (account === before ? after : account)),
      }),
    };
    return { changed: true };
  };

  explainCodes: Handlers<KeeperCommands>["explainCodes"] = async ({ id, codes }) => {
    const { vault } = this.#use();
    const typed = checkTyped(codes, this.#options.clock());
    const explanation = await explainCodes(find(vault.data, id), typed);
    this.#required();
    return explanation;
  };

  fixAccount: Handlers<KeeperCommands>["fixAccount"] = async ({ id, codes }) => {
    const before = find(this.#use().vault.data, id);
    // Worked out again, so that nothing but the codes decides what is changed.
    const typed = checkTyped(codes, this.#options.clock());
    const fixed = asExplained(before, await explainCodes(before, typed));
    if (!fixed) throw new CommandError("not-found");
    // An id always stays with one secret, which backups and the undo list count on.
    const after = fixed.secret === before.secret ? fixed : { ...fixed, id: crypto.randomUUID() };
    const unlocked = this.#required();
    const { data } = unlocked.vault;
    unlocked.pending = {
      vault: this.#version("edit-account", accountLabel(after), {
        ...data,
        accounts: data.accounts.map((account) => (account.id === id ? after : account)),
      }),
    };
    return { id: after.id };
  };

  deleteAccount: Handlers<KeeperCommands>["deleteAccount"] = async ({ id }) => {
    const unlocked = this.#use();
    const { data } = unlocked.vault;
    const deleted = find(data, id);
    unlocked.pending = {
      vault: this.#version("delete-account", accountLabel(deleted), {
        ...data,
        accounts: data.accounts.filter((account) => account !== deleted),
      }),
    };
    return null;
  };

  changeSpaces: Handlers<KeeperCommands>["changeSpaces"] = async ({ change }) => {
    const unlocked = this.#use();
    const before = unlocked.vault.data;
    const { data, subject } = changeSpaces(before, change, () => crypto.randomUUID());
    if (JSON.stringify(data) === JSON.stringify(before)) return { changed: false };
    const { kind } = change;
    const action = kind === "move-accounts" ? kind : (`${kind}-space` as const);
    unlocked.pending = { vault: this.#version(action, subject, data) };
    return { changed: true };
  };

  previewCode: Handlers<KeeperCommands>["previewCode"] = async ({ id, changes }) => {
    const account = changeAccount(find(this.#required().vault.data, id), changes);
    const { code, codeEndsAt } = await viewOf(account, this.#options.clock());
    this.#required();
    // A counter-based code cannot be tried out, because each one works only once.
    if (codeEndsAt === null) throw new InvalidInputError("No preview for this type");
    return { code, codeEndsAt };
  };

  newCode: Handlers<KeeperCommands>["newCode"] = async ({ id }) => {
    const unlocked = this.#use();
    if (find(unlocked.vault.data, id).type !== "hotp") {
      throw new InvalidInputError("Only for counter-based accounts");
    }
    const next = unlocked.counters.next[id];
    // Starting again from 0 would repeat codes, so a lost counter is reported instead.
    if (next === undefined) throw new DamagedDataError("The counter is missing");
    unlocked.pending = { counters: withCounter(unlocked, id, next + 1), codeFor: id };
    return null;
  };

  recordUse: Handlers<KeeperCommands>["recordUse"] = async ({ id, ...use }) => {
    const unlocked = this.#use();
    const { history, vault } = unlocked;
    const account = find(vault.data, id);
    const space = vault.data.spaces.find((each) => each.id === account.spaceId)?.name ?? "";
    const newId = () => crypto.randomUUID();
    const after = addUse(history, use, account, space, this.#options.clock(), newId);
    if (after === history) return { changed: false };
    unlocked.pending = { history: after };
    return { changed: true };
  };

  history: Handlers<KeeperCommands>["history"] = async () => {
    const unlocked = this.#use();
    const { history } = unlocked;
    const kept = withoutOld(history, this.#options.clock());
    const changed = kept !== history;
    if (changed) unlocked.pending = { history: kept };
    return { isOn: kept.isOn, uses: kept.uses.toReversed(), changed };
  };

  changeHistory: Handlers<KeeperCommands>["changeHistory"] = async (change) => {
    const unlocked = this.#use();
    const { history } = unlocked;
    if (change.kind === "switch") {
      if (typeof change.isOn !== "boolean") throw new InvalidInputError("On or off is needed");
      unlocked.pending = { history: { ...history, isOn: change.isOn } };
    } else if (change.kind === "clear") {
      unlocked.pending = { history: { ...history, uses: [] } };
    } else {
      unlocked.pending = { history: setOutcome(history, change.id, change.outcome) };
    }
    return null;
  };

  codeTest: Handlers<KeeperCommands>["codeTest"] = async (request) => {
    const { id } = request;
    // Looking is not working: the screen asks by itself when a code is due.
    const { tests, vault } = request.kind === "view" ? this.#required() : this.#use();
    const account = find(vault.data, id);
    const { periodSeconds } = account;
    if (periodSeconds === undefined) throw new InvalidInputError("Only for time-based accounts");
    const now = this.#options.clock();
    const before = tests.get(id) ?? newRun();
    const run = await changedRun(before, request, { ...account, periodSeconds }, now);
    const unlocked = this.#required();
    // The vault was locked and unlocked meanwhile, and a lock ends every test.
    if (unlocked.tests !== tests) throw new CommandError("locked");
    tests.set(id, run);
    unlocked.testing = request.kind === "leave" ? null : id;
    return runView(run, periodSeconds, now);
  };

  // Here, because the popup is often closed by then and Chrome may stop the service worker.
  clearClipboard: Handlers<KeeperCommands>["clearClipboard"] = async () => {
    clearTimeout(this.#clipboard);
    this.#clipboard = setTimeout(() => this.#options.emptyClipboard(), CLIPBOARD_TIME);
    return null;
  };

  makeBackup: Handlers<KeeperCommands>["makeBackup"] = async (request) => {
    const { header, space, passphrase, withRecoveryKey } = request;
    this.#use();
    const { argon2id, cost } = this.#options;
    await unlockVaultKey(header, openerFrom(request), argon2id);
    if (typeof passphrase !== "string" || passphrase.length < MIN_PASSWORD_LENGTH) {
      throw new CommandError("weak-password");
    }
    const { key, vault, counters } = this.#required();
    const content = backupContent(vault.data, counters.next, space);
    if (Object.values(content.counters).includes(undefined as never)) {
      throw new DamagedDataError("A counter is missing");
    }
    const createdAt = new Date(this.#options.clock()).toISOString();
    const backupKey = withRecoveryKey ? await backupKeyOf(header, key) : undefined;
    const backup = { content, createdAt, passphrase, backupKey };
    const file = await makeBackupFile(backup, argon2id, cost);
    this.#required();
    return { file };
  };

  checkBackup: Handlers<KeeperCommands>["checkBackup"] = async ({ file, passphrase }) => {
    this.#use();
    const { content } = await openBackupFile(file, { passphrase }, this.#options.argon2id);
    if (content.accounts.length === 0) throw new InvalidInputError("The file has no accounts");
    const unlocked = this.#required();
    const { vault, counters } = unlocked;
    const { matching, total } = compareBackup(content, vault.data, counters.next);
    if (matching.length === total) {
      const saved = matching.map((account) => [account.id, codeSettings(account)]);
      const accounts = { ...counters.backup?.accounts, ...Object.fromEntries(saved) };
      const checkedAt = new Date(this.#options.clock()).toISOString();
      unlocked.pending = { counters: { ...counters, backup: { checkedAt, accounts } } };
    }
    return { matching: matching.length, total };
  };

  openBackup: Handlers<KeeperCommands>["openBackup"] = async (request) => {
    this.#use();
    const locks = this.#locks;
    const opener =
      "passphrase" in request
        ? { passphrase: request.passphrase }
        : { backupKey: await backupKeyFrom(await recoveryKeyFrom(request.recoveryKey)) };
    const { argon2id } = this.#options;
    const { content, createdAt } = await openBackupFile(request.file, opener, argon2id);
    if (content.accounts.length === 0) throw new InvalidInputError("The file has no accounts");
    const unlocked = this.#required();
    if (locks !== this.#locks) throw new CommandError("locked");
    const { data } = unlocked.vault;
    const token = crypto.randomUUID();
    unlocked.opened = { token, content };
    const matches = matchAccounts(data, content);
    const { next } = unlocked.counters;
    const replaced = restore(data, next, content, { mode: "replace" }, () => crypto.randomUUID());
    return {
      token,
      createdAt,
      space: content.space === null ? null : (content.spaces[0]?.name ?? ""),
      added: matches.filter(({ kind }) => kind === "new").map(({ saved }) => summaryOf(saved)),
      changed: matches.flatMap((match) => {
        if (match.kind !== "changed") return [];
        const { saved, mine } = match;
        const hasOtherSecret = saved.secret !== mine.secret;
        return [{ id: saved.id, mine: summaryOf(mine), saved: summaryOf(saved), hasOtherSecret }];
      }),
      same: matches.filter(({ kind }) => kind === "same").length,
      lost: lostAccounts(data, replaced.data).map(summaryOf),
    };
  };

  restore: Handlers<KeeperCommands>["restore"] = async ({ token, ...choice }) => {
    const unlocked = this.#use();
    const { opened, vault, counters } = unlocked;
    if (opened?.token !== token) throw new CommandError("not-found");
    const { content } = opened;
    const before = vault.data;
    const newId = () => crypto.randomUUID();
    const { data, next, asInFile } = restore(before, counters.next, content, choice, newId);
    const matches = matchAccounts(before, content);
    const isTaken = (id: string) => choice.mode === "replace" || choice.takeFromFile.includes(id);
    const result = {
      added: matches.filter(({ kind }) => kind === "new").length,
      changed: matches.filter(({ kind, saved }) => kind === "changed" && isTaken(saved.id)).length,
    };
    // The file was just opened and read in full, so what is in it counts as backed up.
    const backup = {
      checkedAt: new Date(this.#options.clock()).toISOString(),
      accounts: { ...counters.backup?.accounts, ...asInFile },
    };
    const isChanged = JSON.stringify(data) !== JSON.stringify(before);
    unlocked.pending = {
      counters: { ...counters, next, backup },
      ...(isChanged ? { vault: this.#version("restore", "", data) } : {}),
    };
    return { result, records: isChanged ? ["vault", "counters"] : ["counters"] };
  };

  collect: Handlers<KeeperCommands>["collect"] = async ({ code }) => {
    const { collected } = this.#use();
    const read = readCode(code);
    if ("account" in read) collected.single.set(code.trim(), read.account);
    else {
      const [first] = collected.parts.values();
      const { batch, size, index } = read.part;
      // A new export takes the place of an older one.
      if (first && (first.batch !== batch || first.size !== size)) collected.parts.clear();
      collected.parts.set(index, read.part);
    }
    return this.#importView();
  };

  importView: Handlers<KeeperCommands>["importView"] = async () => this.#importView();

  #importView(): ImportView {
    const { collected, vault } = this.#required();
    const accounts = draftsIn(collected).map(({ id, draft }) => {
      const same = vault.data.accounts.find(({ secret }) => secret === draft.secret);
      const duplicateOf = same ? { issuer: same.issuer, name: same.name } : null;
      return { ...summaryOf(draft), id, duplicateOf };
    });
    const parts = [...collected.parts.values()];
    const size = parts[0]?.size ?? 0;
    const all = Array.from({ length: size }, (_, index) => index);
    const missing = all.filter((index) => !collected.parts.has(index)).map((index) => index + 1);
    const refused = parts.flatMap((part) => part.refused);
    return { accounts, refused, parts: size > 0 ? { size, missing } : null };
  }

  importAccounts: Handlers<KeeperCommands>["importAccounts"] = async ({ space, ids }) => {
    const unlocked = this.#use();
    const { data } = unlocked.vault;
    const chosen = draftsIn(unlocked.collected).filter(({ id }) => ids.includes(id));
    if (chosen.length === 0) throw new InvalidInputError("Nothing was chosen");
    const next = { ...unlocked.counters.next };
    const highest = Math.max(0, ...data.accounts.map(({ order }) => order));
    const createdAt = new Date(this.#options.clock()).toISOString();
    const added = chosen.map(({ draft }, index): Account => {
      const { counter, ...account } = checkNewAccount({ ...draft, spaceId: space });
      checkSpace(data, account);
      const id = crypto.randomUUID();
      if (counter !== undefined) next[id] = counter;
      // The newest account stands first, so the first of these gets the highest number.
      const order = highest + chosen.length - index;
      return { ...account, id, sites: [], pinned: false, order, createdAt };
    });
    unlocked.pending = {
      vault: this.#version("import", String(added.length), {
        ...data,
        accounts: [...data.accounts, ...added],
      }),
      counters: { ...unlocked.counters, next },
      endsImport: true,
    };
    return { added: added.length };
  };

  undoList: Handlers<KeeperCommands>["undoList"] = async ({ copies }) => {
    const { key, vault, versions } = this.#required();
    const read = async (copy: StoredRecord) => {
      const content = (await readRecord(key, UNDOABLE, copy)) as VaultVersion;
      return { version: copy.version, ...content };
    };
    // A damaged copy can't be gone back to. The others still can.
    const settled = await Promise.allSettled(copies.map(read));
    const earlier = settled.flatMap((each) => (each.status === "fulfilled" ? [each.value] : []));
    this.#required();
    const all = [{ version: versions.vault, ...vault }, ...earlier];
    const changes = earlier.map(({ version }, index) => {
      const { change, savedAt } = all[index] as VaultVersion;
      return { ...change, changedAt: savedAt, before: version };
    });
    const present = new Set(vault.data.accounts.map(({ id }) => id));
    // The newest name of each one comes last, and that is the one that stays.
    const deleted = new Map(
      earlier
        .toReversed()
        .flatMap(({ data }) => data.accounts)
        .filter(({ id }) => !present.has(id))
        .map(({ id, issuer, name }) => [id, { id, issuer, name }]),
    );
    return { version: versions.vault, changes, deleted: [...deleted.values()] };
  };

  /** Counters are not part of a version, so they stay as they are and repeat no code. */
  undo: Handlers<KeeperCommands>["undo"] = async ({ copy }) => {
    const { key } = this.#use();
    const { savedAt, data } = (await readRecord(key, UNDOABLE, copy)) as VaultVersion;
    this.#required().pending = { vault: this.#version("undo", savedAt, data) };
    return null;
  };

  withoutAccount: Handlers<KeeperCommands>["withoutAccount"] = async (request) => {
    const { id, copy, version } = request;
    const { key, vault } = this.#use();
    if (vault.data.accounts.some((account) => account.id === id)) {
      throw new InvalidInputError("This account was not deleted");
    }
    const content = (await readRecord(key, UNDOABLE, copy)) as VaultVersion;
    const accounts = content.data.accounts.filter((account) => account.id !== id);
    const data = { ...content.data, accounts };
    return encryptRecord(key, UNDOABLE, version, { ...content, data });
  };

  checkWithout: Handlers<KeeperCommands>["checkWithout"] = async ({ id, copy }) => {
    const { key } = this.#required();
    const { data } = (await readRecord(key, UNDOABLE, copy)) as VaultVersion;
    if (data.accounts.some((account) => account.id === id)) throw new CommandError("not-saved");
    return null;
  };

  seal: Handlers<KeeperCommands>["seal"] = async ({ name, version }) => {
    const { key, pending } = this.#required();
    const content = pending[name];
    if (!content) throw new CommandError("failed");
    return encryptRecord(pending.key ?? key, name, version, content);
  };

  verify: Handlers<KeeperCommands>["verify"] = async (stored) => {
    const { key, pending } = this.#required();
    const expected = pending[stored.name];
    const found = await readRecord(pending.key ?? key, stored.name, stored);
    if (!expected || JSON.stringify(found) !== JSON.stringify(expected)) {
      throw new CommandError("not-saved");
    }
    return null;
  };

  load: Handlers<KeeperCommands>["load"] = async (stored) => {
    const locks = this.#locks;
    const before = this.#required();
    const key = before.pending.key ?? before.key;
    const contents = await readAll(key, stored);
    const unlocked = this.#required();
    if (locks !== this.#locks) throw new CommandError("locked");
    if (key !== unlocked.key) {
      unlocked.key = key;
      // There is something to lock from now on. The user's own time follows.
      unlocked.autoLockMilliseconds = autoLockTime(1);
    }
    Object.assign(unlocked, contents);
    // The code may be shown only if its counter was really saved.
    const { codeFor, counters } = unlocked.pending;
    if (codeFor !== undefined && contents.counters.next[codeFor] === counters?.next[codeFor]) {
      unlocked.asked.add(codeFor);
    }
    if (unlocked.pending.endsImport) unlocked.collected = nothingCollected();
    unlocked.pending = {};
    // What the page says about an opened backup may no longer be true.
    delete unlocked.opened;
    return null;
  };

  #open(locks: number, key: CryptoKey, autoLockMinutes: number | null, contents: Contents): void {
    if (locks !== this.#locks) throw new CommandError("locked");
    this.#unlocked = {
      key,
      autoLockMilliseconds: autoLockMinutes === null ? null : autoLockTime(autoLockMinutes),
      usedAt: this.#now(),
      ...contents,
      pending: {},
      collected: nothingCollected(),
      filter: { environment: null, role: null },
      tests: new Map(),
      testing: null,
      asked: new Set(),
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
    if (autoLockMilliseconds === null) {
      clearTimeout(this.#timer);
      return;
    }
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
}

async function readRecord(
  key: CryptoKey,
  name: SealedName,
  { version, sealed }: StoredRecord,
): Promise<unknown> {
  const content = (await decryptRecord(key, name, version, sealed)) as { format: number };
  // Only a newer 2FA Chest could have written this, since the content is authentic.
  if (content.format !== 1) throw new CommandError("failed");
  return content;
}

async function readAll(key: CryptoKey, stored: StoredRecords): Promise<Contents> {
  const { vault, counters, history } = stored;
  return {
    versions: {
      vault: vault.version,
      counters: counters?.version ?? 0,
      history: history?.version ?? 0,
    },
    vault: (await readRecord(key, UNDOABLE, vault)) as VaultVersion,
    counters: counters ? ((await readRecord(key, COUNTERS, counters)) as Counters) : NO_COUNTERS,
    history: history ? await readHistory(key, history) : NO_HISTORY,
  };
}

/** A damaged history must never keep anyone away from the codes, so it starts again. */
async function readHistory(key: CryptoKey, stored: StoredRecord): Promise<History> {
  try {
    return (await readRecord(key, HISTORY, stored)) as History;
  } catch (error) {
    if (error instanceof DamagedDataError) return NO_HISTORY;
    throw error;
  }
}

function withCounter({ counters }: Contents, id: string, next: number): Counters {
  if (!Number.isSafeInteger(next)) throw new InvalidInputError("The counter is too large");
  return { ...counters, next: { ...counters.next, [id]: next } };
}

/** The setting is stored unencrypted, so the longest time is enforced here as well. */
const autoLockTime = (minutes: number) =>
  (minutes > 0 ? Math.min(minutes, ...AUTO_LOCK_CHOICES.slice(-1)) : 1) * 60_000;

/** 32 bytes, as every passkey with this ability gives. */
function secretFrom(base64: string): Bytes {
  const secret = bytesFrom(base64);
  if (secret.length !== 32) throw new InvalidInputError("Invalid passkey secret");
  return secret;
}

function passkeyFrom(value: NonNullable<ChangeLocksRequest["newPasskey"]> | null) {
  if (value === null) return null;
  const { credentialId, question } = value;
  if (bytesFrom(question).length !== 32) throw new InvalidInputError("Invalid question");
  const { length } = bytesFrom(credentialId);
  if (length === 0 || length > 1023) throw new InvalidInputError("Invalid passkey");
  return { credentialId, question, secret: secretFrom(value.secret) };
}

function bytesFrom(base64: string): Bytes {
  try {
    return fromBase64(base64);
  } catch {
    throw new InvalidInputError("Not base64");
  }
}

/** A fingerprint is enough only if there is no password. */
function openerFrom({ password, passkeySecret, header }: Proof & { header: unknown }): Opener {
  if (password !== undefined) return { password };
  if (hasPassword(header)) throw new CommandError("password-needed");
  if (passkeySecret === undefined) return { nothing: true };
  return { passkeySecret: secretFrom(passkeySecret) };
}

type LockRequest = {
  [Name in "newPassword" | "newRecoveryKey" | "newPasskey" | "noLocks"]:
    | ChangeLocksRequest[Name]
    | undefined;
};

async function locksFrom(request: LockRequest): Promise<NewLocks> {
  const { newPassword, newRecoveryKey, newPasskey, noLocks } = request;
  if (typeof newPassword === "string" && newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new CommandError("weak-password");
  }
  return {
    ...(newPassword === undefined ? {} : { password: newPassword }),
    ...(newRecoveryKey === undefined
      ? {}
      : { recoveryKey: newRecoveryKey === null ? null : await recoveryKeyFrom(newRecoveryKey) }),
    ...(newPasskey === undefined ? {} : { passkey: passkeyFrom(newPasskey) }),
    ...(noLocks === true ? { noLocks } : {}),
  };
}

async function recoveryKeyFrom(text: string): Promise<Bytes> {
  const key = await readRecoveryKey(text);
  if (!key) throw new InvalidInputError("Invalid recovery key");
  return key;
}

/** The parts of an export in their right order, also if they were read in another one. */
function draftsIn({ single, parts }: Collected): { id: string; draft: Draft }[] {
  const inOrder = [...parts.values()].toSorted((a, b) => a.index - b.index);
  // The ids stay the same when more is added, and say nothing about the accounts.
  const drafts = [
    ...inOrder.flatMap(({ batch, index, accounts }) =>
      accounts.map((draft, place) => ({ id: `${batch}/${index}/${place}`, draft })),
    ),
    ...[...single.values()].map((draft, place) => ({ id: `single/${place}`, draft })),
  ];
  // An export may have accounts without any name, and those would be impossible to find.
  return drafts.map(({ id, draft }, index) =>
    accountLabel(draft) === ""
      ? { id, draft: { ...draft, name: `Imported ${index + 1}` } }
      : { id, draft },
  );
}

const summaryOf = (account: Account | Draft): AccountSummary => {
  const { issuer, name, hash, digits, periodSeconds } = account;
  const { sites = [] } = account as Partial<Account>;
  return {
    ...{ issuer, name, hash, digits, sites },
    ...checkLabels(account as Labels),
    ...(periodSeconds === undefined ? {} : { periodSeconds }),
  };
};

function checkSpace({ spaces }: VaultData, { spaceId }: { spaceId: string }): void {
  if (!spaces.some(({ id }) => id === spaceId)) throw new InvalidInputError("Unknown space");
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

/** `counter` belongs to the last code of a counter-based account, if it may be shown. */
/** How long a copied code stays in the clipboard, if the user wants it cleared. */
const CLIPBOARD_TIME = 30_000;

/** How long a typed code can be used, in milliseconds. */
const TYPED_FOR = 15 * 60_000;

function checkTyped(codes: TypedCode[], now: number): TypedCode[] {
  if (!Array.isArray(codes) || codes.length === 0 || codes.length > 2) {
    throw new InvalidInputError("One or two codes are needed");
  }
  return codes.map(({ code, at }) => {
    if (typeof code !== "string" || !/^[0-9]{6,8}$/.test(code)) {
      throw new InvalidInputError("Not a code");
    }
    if (!Number.isFinite(at) || Math.abs(now - at) > TYPED_FOR) {
      throw new InvalidInputError("Typed too long ago");
    }
    return { code, at };
  });
}

type TimedAccount = Account & { periodSeconds: number };

async function changedRun(
  run: TestRun,
  request: TestRequest,
  account: TimedAccount,
  now: number,
): Promise<TestRun> {
  const { kind } = request;
  if (kind === "view" || kind === "leave") return run;
  // The server still remembers which code it accepted.
  if (kind === "restart") return { ...newRun(), accepted: run.accepted };
  const { name } = request;
  if (name === null) return { ...run, active: null };
  if (!isCase(name)) throw new InvalidInputError("Unknown test");
  if (kind === "open") {
    const { note } = run.attempts[name] ?? {};
    const attempt = await newAttempt(run, name, account, now);
    const attempts = { ...run.attempts, [name]: { ...attempt, ...(note ? { note } : {}) } };
    return { ...run, active: name, attempts };
  }
  const attempt = run.attempts[name];
  if (!attempt) throw new InvalidInputError("This test was not started");
  const withAttempt = (changes: Partial<Attempt>): TestRun => ({
    ...run,
    attempts: { ...run.attempts, [name]: { ...attempt, ...changes } },
  });
  if (kind === "used") return withAttempt({ usedAt: now });
  if (kind === "note") {
    if (typeof request.note !== "string" || request.note.length > LONGEST_NOTE) {
      throw new InvalidInputError("Invalid note");
    }
    return withAttempt({ note: request.note.trim() });
  }
  const { answer, wasInTime } = request;
  if (!["accepted", "rejected", "skipped"].includes(answer) || typeof wasInTime !== "boolean") {
    throw new InvalidInputError("Unknown answer");
  }
  return answered(run, name, answer, wasInTime, now);
}

async function newAttempt(
  run: TestRun,
  name: CaseName,
  account: TimedAccount,
  now: number,
): Promise<Attempt> {
  const { periodSeconds, hash, digits } = account;
  const settings = { secret: fromBase64(account.secret), hash, digits };
  if (name === "reused") {
    const { accepted } = run;
    // A code that has expired as well would prove nothing.
    if (!accepted || accepted.step !== timeStep(periodSeconds, now)) {
      throw new CommandError("not-found");
    }
    return accepted;
  }
  let step = stepFor(name, run, periodSeconds, now);
  let code = await hotp(settings, step);
  // A lost zero must not be taken for the result of another test, so only its own test has one.
  const hasZero = name === "leading-zero";
  while (name !== "far-future" && code.startsWith("0") !== hasZero)
    code = await hotp(settings, ++step);
  return { step, code };
}

function runView(run: TestRun, periodSeconds: number, now: number): RunView {
  const period = periodSeconds * 1000;
  const cases = Object.entries(run.attempts).map(([name, attempt]) => {
    const { step, code, usedAt = null, outcome = null, note = "" } = attempt;
    const { from, until } = windowOf(name as CaseName, step, periodSeconds);
    const times = { from, until, startsAt: step * period, endsAt: (step + 1) * period };
    return [name, { code: from <= now ? code : "", ...times, usedAt, outcome, note }];
  });
  const { active, accepted } = run;
  const endsAt = accepted ? (accepted.step + 1) * period : 0;
  const isCurrent = accepted?.step === timeStep(periodSeconds, now);
  return {
    active,
    cases: Object.fromEntries(cases),
    reusableUntil: isCurrent ? endsAt : null,
  };
}

async function viewOf(account: Account, now: number, counter?: number): Promise<AccountView> {
  const { id, spaceId, type, issuer, name, pinned, hash, digits, periodSeconds, sites } = account;
  const settings = { secret: fromBase64(account.secret), hash, digits };
  const about = { id, spaceId, type, issuer, name, pinned, hash, digits, sites };
  const shown = { ...about, ...checkLabels(account) };
  if (periodSeconds === undefined) {
    const code = counter === undefined ? "" : await hotp(settings, counter);
    return { ...shown, code, nextCode: "", codeEndsAt: null };
  }
  const timed = { ...settings, periodSeconds };
  const codeEndsAt = nextCodeAt(periodSeconds, now);
  const [code, nextCode] = await Promise.all([totp(timed, now), totp(timed, codeEndsAt)]);
  return { ...shown, periodSeconds, code, nextCode, codeEndsAt };
}
