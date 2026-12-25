import {
  type Account,
  accountLabel,
  changeAccount,
  checkNewAccount,
  InvalidInputError,
  type VaultData,
} from "../core/account";
import { encodeBase32 } from "../core/base32";
import { type Bytes, fromBase64 } from "../core/bytes";
import { hotp, nextCodeAt, totp } from "../core/otp";
import { readRecoveryKey } from "../core/recovery-key";
import { makeSetupLink } from "../core/setup-link";
import { changeSpaces, SPACE_COLORS, type SpaceChange } from "../core/spaces";
import { AUTO_LOCK_CHOICES } from "../shared/auto-lock";
import { CommandError } from "../shared/errors";
import type {
  AccountView,
  ChangeLocksRequest,
  Handlers,
  KeeperCommands,
  SealedName,
  StoredRecord,
  StoredRecords,
} from "../shared/messages";
import { MIN_PASSWORD_LENGTH } from "../shared/password-rules";
import {
  type Argon2id,
  changeLocks,
  createVaultKey,
  DamagedDataError,
  decryptRecord,
  encryptRecord,
  type PasswordCost,
  unlockVaultKey,
} from "../vault/encryption";
import { COUNTERS, UNDOABLE } from "../vault/safe-storage";

type SpaceAction = "move-accounts" | `${Exclude<SpaceChange["kind"], "move-accounts">}-space`;

/** What is encrypted as one version of the vault. The change is shown in the undo list. */
interface VaultVersion {
  format: 1;
  savedAt: string;
  change: {
    action: "create" | "add-account" | "edit-account" | "delete-account" | SpaceAction;
    subject: string;
  };
  data: VaultData;
}

/** For each counter-based account, the counter of its next code. */
interface Counters {
  format: 1;
  next: Record<string, number>;
}

const NO_COUNTERS: Counters = { format: 1, next: {} };

/** What is decrypted from storage, with the version of each record. */
interface Contents {
  versions: Record<SealedName, number>;
  vault: VaultVersion;
  counters: Counters;
}

interface Unlocked extends Contents {
  key: CryptoKey;
  autoLockMilliseconds: number;
  usedAt: { clock: number; elapsed: number };
  /** Changes that were worked out, but not saved yet. */
  pending: { vault?: VaultVersion; counters?: Counters; codeFor?: string };
  /** Counter-based accounts whose last code the user has asked for since unlocking. */
  asked: Set<string>;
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

/**
 * Holds the vault key while unlocked. The key is never in an answer. A secret is in one only
 * for `showSecret`, which checks the password here again and gives out a single account.
 */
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
    return { versions: this.#unlocked?.versions ?? null };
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
      spaces: [{ id: crypto.randomUUID(), name: "Personal", color: SPACE_COLORS[0] ?? "" }],
      accounts: [],
    });
    const versions = { vault: 0, counters: 0 };
    const contents = { versions, vault: first, counters: NO_COUNTERS };
    this.#open(locks, key, autoLockMinutes, contents);
    this.#required().pending.vault = first;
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
    );
    this.#open(locks, changed.key, autoLockMinutes, await readAll(changed.key, request));
    return changed.header;
  };

  checkPassword: Handlers<KeeperCommands>["checkPassword"] = async ({ password, header }) => {
    this.#use();
    await unlockVaultKey(header, { password }, this.#options.argon2id);
    return null;
  };

  showSecret: Handlers<KeeperCommands>["showSecret"] = async ({ id, password, header }) => {
    this.#use();
    await unlockVaultKey(header, { password }, this.#options.argon2id);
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
    const { password, newPassword, newRecoveryKey, newPasskey, header } = request;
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
        ...(newPasskey === undefined ? {} : { passkey: passkeyFrom(newPasskey) }),
      },
      this.#options.argon2id,
    );
    // The new locks must open the accounts that are stored now.
    await readAll(changed.key, request);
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
    const { vault, counters, asked } = this.#required();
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
    return { spaces: data.spaces, accounts };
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
      sites: [],
      pinned: false,
      order: Math.max(0, ...data.accounts.map(({ order }) => order)) + 1,
      createdAt: new Date(this.#options.clock()).toISOString(),
    };
    if (counter !== undefined) unlocked.pending.counters = withCounter(unlocked, id, counter);
    unlocked.pending.vault = this.#version("add-account", accountLabel(account), {
      ...data,
      accounts: [...data.accounts, added],
    });
    return { added: id };
  };

  editAccount: Handlers<KeeperCommands>["editAccount"] = async ({ id, changes }) => {
    const unlocked = this.#use();
    const { data } = unlocked.vault;
    const before = find(data, id);
    const after = changeAccount(before, changes);
    checkSpace(data, after);
    if (JSON.stringify(after) === JSON.stringify(before)) return { changed: false };
    unlocked.pending.vault = this.#version("edit-account", accountLabel(after), {
      ...data,
      accounts: data.accounts.map((account) => (account === before ? after : account)),
    });
    return { changed: true };
  };

  deleteAccount: Handlers<KeeperCommands>["deleteAccount"] = async ({ id }) => {
    const unlocked = this.#use();
    const { data } = unlocked.vault;
    const deleted = find(data, id);
    unlocked.pending.vault = this.#version("delete-account", accountLabel(deleted), {
      ...data,
      accounts: data.accounts.filter((account) => account !== deleted),
    });
    return null;
  };

  changeSpaces: Handlers<KeeperCommands>["changeSpaces"] = async ({ change }) => {
    const unlocked = this.#use();
    const before = unlocked.vault.data;
    const { data, subject } = changeSpaces(before, change, () => crypto.randomUUID());
    if (JSON.stringify(data) === JSON.stringify(before)) return { changed: false };
    const { kind } = change;
    const action = kind === "move-accounts" ? kind : (`${kind}-space` as const);
    unlocked.pending.vault = this.#version(action, subject, data);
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
    unlocked.pending.counters = withCounter(unlocked, id, next + 1);
    unlocked.pending.codeFor = id;
    return null;
  };

  seal: Handlers<KeeperCommands>["seal"] = async ({ name, version }) => {
    const { key, pending } = this.#required();
    const content = pending[name];
    if (!content) throw new CommandError("failed");
    return encryptRecord(key, name, version, content);
  };

  verify: Handlers<KeeperCommands>["verify"] = async (stored) => {
    const { key, pending } = this.#required();
    const expected = pending[stored.name];
    const found = await readRecord(key, stored.name, stored);
    if (!expected || JSON.stringify(found) !== JSON.stringify(expected)) {
      throw new CommandError("not-saved");
    }
    return null;
  };

  load: Handlers<KeeperCommands>["load"] = async (stored) => {
    const locks = this.#locks;
    const contents = await readAll(this.#required().key, stored);
    const unlocked = this.#required();
    if (locks !== this.#locks) throw new CommandError("locked");
    Object.assign(unlocked, contents);
    // The code may be shown only if its counter was really saved.
    const { codeFor, counters } = unlocked.pending;
    if (codeFor !== undefined && contents.counters.next[codeFor] === counters?.next[codeFor]) {
      unlocked.asked.add(codeFor);
    }
    unlocked.pending = {};
    return null;
  };

  #open(locks: number, key: CryptoKey, autoLockMinutes: number, contents: Contents): void {
    if (locks !== this.#locks) throw new CommandError("locked");
    this.#unlocked = {
      key,
      autoLockMilliseconds: autoLockTime(autoLockMinutes),
      usedAt: this.#now(),
      ...contents,
      pending: {},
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

async function readAll(key: CryptoKey, { vault, counters }: StoredRecords): Promise<Contents> {
  return {
    versions: { vault: vault.version, counters: counters?.version ?? 0 },
    vault: (await readRecord(key, UNDOABLE, vault)) as VaultVersion,
    counters: counters ? ((await readRecord(key, COUNTERS, counters)) as Counters) : NO_COUNTERS,
  };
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

async function recoveryKeyFrom(text: string): Promise<Bytes> {
  const key = await readRecoveryKey(text);
  if (!key) throw new InvalidInputError("Invalid recovery key");
  return key;
}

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
async function viewOf(account: Account, now: number, counter?: number): Promise<AccountView> {
  const { id, spaceId, type, issuer, name, pinned, hash, digits, periodSeconds } = account;
  const settings = { secret: fromBase64(account.secret), hash, digits };
  const shown = { id, spaceId, type, issuer, name, pinned, hash, digits };
  if (periodSeconds === undefined) {
    const code = counter === undefined ? "" : await hotp(settings, counter);
    return { ...shown, code, nextCode: "", codeEndsAt: null };
  }
  const timed = { ...settings, periodSeconds };
  const codeEndsAt = nextCodeAt(periodSeconds, now);
  const [code, nextCode] = await Promise.all([totp(timed, now), totp(timed, codeEndsAt)]);
  return { ...shown, periodSeconds, code, nextCode, codeEndsAt };
}
