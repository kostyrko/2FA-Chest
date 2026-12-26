import { type Bytes, fromBase64, randomBytes, toBase64, utf8 } from "../core/bytes";

const NONCE_BYTES = 12;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

export interface PasswordCost {
  memoryKiB: number;
  passes: number;
  lanes: number;
}

export const DEFAULT_COST: PasswordCost = { memoryKiB: 64 * 1024, passes: 3, lanes: 1 };

/** Runs Argon2id. The keeper does this in a worker, so that nothing freezes meanwhile. */
export type Argon2id = (
  password: Bytes,
  salt: Bytes,
  cost: PasswordCost,
  length: number,
) => Promise<Bytes>;

export interface Encrypted {
  nonce: string;
  data: string;
}

/** The vault key, locked by the password. */
export interface PasswordLock extends PasswordCost {
  type: "argon2id";
  salt: string;
  nonce: string;
  lockedKey: string;
}

/** The same vault key, locked by the recovery key. */
export interface RecoveryLock {
  type: "recovery-key";
  salt: string;
  nonce: string;
  lockedKey: string;
  /**
   * What lets the recovery key open backup files too, encrypted with the vault key. It cannot
   * open the vault. Missing in vaults from before there were backups.
   */
  forBackups?: Encrypted;
}

/** The same vault key again, locked by a secret that a passkey gives out after a fingerprint. */
export interface PasskeyLock extends PasskeyPlace {
  type: "passkey-prf";
  salt: string;
  nonce: string;
  lockedKey: string;
}

/** What a page needs to ask the passkey for its secret. Not secret itself. Both are base64. */
export interface PasskeyPlace {
  credentialId: string;
  /** Sent to the passkey, which answers it with the same secret every time. */
  question: string;
}

/** No lock at all: the vault key itself, for a user who chose to have no password. */
export interface OpenLock {
  type: "none";
  key: string;
}

export interface VaultHeader {
  format: "2fa-chest-vault";
  version: 1;
  /** Missing if the user chose to have no password. */
  lock?: PasswordLock;
  /** Present only if there is neither a password nor a passkey. Then it is alone. */
  open?: OpenLock;
  /** Missing if the user chose to have no recovery key. */
  recovery?: RecoveryLock;
  /** Missing unless the user turned it on. */
  passkey?: PasskeyLock;
  /** Tells a damaged header from a wrong password. It protects nothing. */
  checksum: string;
}

/** The password is wrong. */
export class WrongPasswordError extends Error {
  override name = "WrongPasswordError";
}

/** The recovery key is not the one for this vault. */
export class WrongRecoveryKeyError extends Error {
  override name = "WrongRecoveryKeyError";
}

/** The passkey is not the one for this vault. */
export class WrongPasskeyError extends Error {
  override name = "WrongPasskeyError";
}

/** Stored data was changed or cut short, so it must not be used or replaced. */
export class DamagedDataError extends Error {
  override name = "DamagedDataError";
}

/** Settings below these are too weak. Settings above them could exhaust the computer's memory. */
export function isSafeCost({ memoryKiB, passes, lanes }: PasswordCost): boolean {
  const within = (value: number, low: number, high: number) =>
    Number.isInteger(value) && value >= low && value <= high;
  return within(memoryKiB, 19 * 1024, 256 * 1024) && within(passes, 2, 10) && within(lanes, 1, 4);
}

/** The nonce is given only where the context has to name it. It must be new and random. */
export async function encrypt(
  key: CryptoKey,
  plain: Bytes,
  context: Bytes,
  nonce = randomBytes(NONCE_BYTES),
): Promise<Encrypted> {
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: context },
    key,
    plain,
  );
  return { nonce: toBase64(nonce), data: toBase64(new Uint8Array(data)) };
}

export async function decrypt(key: CryptoKey, sealed: Encrypted, context: Bytes): Promise<Bytes> {
  const iv = fromBase64(sealed.nonce);
  if (iv.length !== NONCE_BYTES) throw new Error("Unexpected nonce length");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: context },
    key,
    fromBase64(sealed.data),
  );
  return new Uint8Array(plain);
}

/** The key can encrypt and decrypt, but the browser will not give its bytes out again. */
export const importKey = (bytes: Bytes) =>
  crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);

// JSON arrays keep the parts apart, so no two different contexts give the same bytes.
const lockContext = (cost: PasswordCost, salt: string) =>
  utf8(
    JSON.stringify([
      "2fa-chest-lock",
      1,
      "argon2id",
      cost.memoryKiB,
      cost.passes,
      cost.lanes,
      salt,
    ]),
  );
const recoveryContext = (salt: string) =>
  utf8(JSON.stringify(["2fa-chest-recovery-lock", 1, salt]));
const backupKeyContext = (salt: string) => utf8(JSON.stringify(["2fa-chest-backup-key", 1, salt]));
const passkeyContext = (salt: string, { credentialId, question }: PasskeyPlace) =>
  utf8(JSON.stringify(["2fa-chest-passkey-lock", 1, salt, credentialId, question]));
const recordContext = (name: string, version: number) =>
  utf8(JSON.stringify(["2fa-chest-record", 1, name, version]));

export async function passwordKey(
  password: string,
  salt: Bytes,
  cost: PasswordCost,
  argon2id: Argon2id,
): Promise<CryptoKey> {
  // The same letters can be typed as different bytes, depending on the keyboard and system.
  const typed = utf8(password.normalize("NFC"));
  const bytes = await argon2id(typed, salt, cost, KEY_BYTES);
  try {
    return await importKey(bytes);
  } finally {
    typed.fill(0);
    bytes.fill(0);
  }
}

/** Needs no slow calculation, because nobody can try out 160 or more random bits. */
export async function strongLockKey(
  secret: Bytes,
  salt: Bytes,
  use: "2fa-chest-recovery-lock-1" | "2fa-chest-passkey-lock-1" | "2fa-chest-backup-lock-1",
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: utf8(use) },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** The part of the recovery key's power that opens backup files. It cannot be turned back. */
export async function backupKeyFrom(recoveryKey: Bytes): Promise<Bytes> {
  const material = await crypto.subtle.importKey("raw", recoveryKey, "HKDF", false, ["deriveBits"]);
  const info = utf8("2fa-chest-backup-key-1");
  const settings = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info };
  return new Uint8Array(await crypto.subtle.deriveBits(settings, material, KEY_BYTES * 8));
}

interface Locks {
  lock?: PasswordLock | undefined;
  open?: OpenLock | undefined;
  recovery?: RecoveryLock | undefined;
  passkey?: PasskeyLock | undefined;
}

async function checksum({ lock, open, recovery, passkey }: Locks): Promise<string> {
  const parts: unknown[] = [];
  if (lock) {
    const { type, memoryKiB, passes, lanes, salt, nonce, lockedKey } = lock;
    parts.push(type, memoryKiB, passes, lanes, salt, nonce, lockedKey);
  }
  if (open) parts.push([open.type, open.key]);
  if (recovery) {
    const { type, salt, nonce, lockedKey, forBackups } = recovery;
    const backups = forBackups ? [forBackups.nonce, forBackups.data] : [];
    parts.push([type, salt, nonce, lockedKey, ...backups]);
  }
  if (passkey) {
    const { credentialId, question } = passkey;
    parts.push([
      ...[passkey.type, credentialId, question],
      ...[passkey.salt, passkey.nonce, passkey.lockedKey],
    ]);
  }
  const text = JSON.stringify(parts);
  return toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(text))));
}

async function lockWithPassword(
  vaultKey: Bytes,
  password: string,
  cost: PasswordCost,
  argon2id: Argon2id,
): Promise<PasswordLock> {
  if (!isSafeCost(cost)) throw new RangeError("Unsafe Argon2id settings");
  const saltBytes = randomBytes(SALT_BYTES);
  const salt = toBase64(saltBytes);
  const key = await passwordKey(password, saltBytes, cost, argon2id);
  const { nonce, data } = await encrypt(key, vaultKey, lockContext(cost, salt));
  const { memoryKiB, passes, lanes } = cost;
  return { type: "argon2id", memoryKiB, passes, lanes, salt, nonce, lockedKey: data };
}

async function lockWithRecoveryKey(vaultKey: Bytes, recoveryKey: Bytes): Promise<RecoveryLock> {
  const saltBytes = randomBytes(SALT_BYTES);
  const salt = toBase64(saltBytes);
  const key = await strongLockKey(recoveryKey, saltBytes, "2fa-chest-recovery-lock-1");
  const { nonce, data } = await encrypt(key, vaultKey, recoveryContext(salt));
  const backupKey = await backupKeyFrom(recoveryKey);
  const forBackups = await encrypt(await importKey(vaultKey), backupKey, backupKeyContext(salt));
  backupKey.fill(0);
  return { type: "recovery-key", salt, nonce, lockedKey: data, forBackups };
}

async function lockWithPasskey(vaultKey: Bytes, passkey: NewPasskey): Promise<PasskeyLock> {
  const { credentialId, question, secret } = passkey;
  if (secret.length !== PASSKEY_SECRET_BYTES) throw new RangeError("Unexpected secret length");
  const saltBytes = randomBytes(SALT_BYTES);
  const salt = toBase64(saltBytes);
  const key = await strongLockKey(secret, saltBytes, "2fa-chest-passkey-lock-1");
  const { nonce, data } = await encrypt(key, vaultKey, passkeyContext(salt, passkey));
  return { type: "passkey-prf", credentialId, question, salt, nonce, lockedKey: data };
}

async function makeHeader(locks: Locks): Promise<VaultHeader> {
  const { lock, open, recovery, passkey } = locks;
  return {
    format: "2fa-chest-vault",
    version: 1,
    ...(lock ? { lock } : {}),
    ...(open ? { open } : {}),
    ...(recovery ? { recovery } : {}),
    ...(passkey ? { passkey } : {}),
    checksum: await checksum(locks),
  };
}

async function readHeader(value: unknown): Promise<VaultHeader> {
  const header = value as VaultHeader | undefined;
  const lock = header?.lock;
  if (
    header?.format !== "2fa-chest-vault" ||
    header.version !== 1 ||
    (lock && lock.type !== "argon2id") ||
    (header.open && header.open.type !== "none") ||
    (header.recovery && header.recovery.type !== "recovery-key") ||
    (header.passkey && header.passkey.type !== "passkey-prf") ||
    header.checksum !== (await checksum(header)) ||
    (lock && !isSafeCost(lock)) ||
    !hasSoundLocks(header)
  ) {
    throw new DamagedDataError("The vault's header is damaged or of an unknown kind");
  }
  return header;
}

/** Either everything is open, or something opens the vault that the user can't easily lose. */
function hasSoundLocks({ lock, open, recovery, passkey }: Locks): boolean {
  if (open) return !lock && !recovery && !passkey;
  return Boolean(lock ?? (passkey && recovery));
}

const PASSKEY_SECRET_BYTES = 32;

/** A passkey that was just made, with the secret that it gave for the question. */
export interface NewPasskey extends PasskeyPlace {
  secret: Bytes;
}

/** What opens the vault: the password, one of the others if they were set up, or nothing. */
export type Opener =
  { password: string } | { recoveryKey: Bytes } | { passkeySecret: Bytes } | { nothing: true };

/** Callers must overwrite the returned bytes as soon as they have used them. */
async function openVaultKey(
  header: VaultHeader,
  opener: Opener,
  argon2id: Argon2id,
): Promise<Bytes> {
  if ("nothing" in opener) {
    if (!header.open) throw new WrongPasswordError("This vault is locked");
    return fromBase64(header.open.key);
  }
  if ("password" in opener) {
    const { lock } = header;
    if (!lock) throw new WrongPasswordError("This vault has no password");
    const key = await passwordKey(opener.password, fromBase64(lock.salt), lock, argon2id);
    try {
      const sealed = { nonce: lock.nonce, data: lock.lockedKey };
      return await decrypt(key, sealed, lockContext(lock, lock.salt));
    } catch {
      throw new WrongPasswordError("The password does not open this vault");
    }
  }
  if ("passkeySecret" in opener) {
    const { passkey } = header;
    if (!passkey) throw new WrongPasskeyError("This vault has no passkey");
    const { salt, nonce, lockedKey } = passkey;
    const secret = opener.passkeySecret;
    const key = await strongLockKey(secret, fromBase64(salt), "2fa-chest-passkey-lock-1");
    try {
      return await decrypt(key, { nonce, data: lockedKey }, passkeyContext(salt, passkey));
    } catch {
      throw new WrongPasskeyError("The passkey does not open this vault");
    }
  }
  const { recovery } = header;
  if (!recovery) throw new WrongRecoveryKeyError("This vault has no recovery key");
  const key = await strongLockKey(
    opener.recoveryKey,
    fromBase64(recovery.salt),
    "2fa-chest-recovery-lock-1",
  );
  try {
    const sealed = { nonce: recovery.nonce, data: recovery.lockedKey };
    return await decrypt(key, sealed, recoveryContext(recovery.salt));
  } catch {
    throw new WrongRecoveryKeyError("The recovery key does not open this vault");
  }
}

export interface NewLocks {
  /** `null` leaves the vault without a password. */
  password?: string | null;
  /** `null` leaves the vault without a recovery key. */
  recoveryKey?: Bytes | null;
  /** `null` turns unlocking with a passkey off. */
  passkey?: NewPasskey | null;
  /** Must be said, so that no mistake elsewhere leaves a vault open. */
  noLocks?: true;
}

export class UnsoundLocksError extends Error {
  override name = "UnsoundLocksError";
}

/** Makes a new random vault key and locks it. */
export async function createVaultKey(
  locks: NewLocks,
  argon2id: Argon2id,
  cost: PasswordCost = DEFAULT_COST,
): Promise<{ header: VaultHeader; key: CryptoKey }> {
  const bytes = randomBytes(KEY_BYTES);
  try {
    return await lockKey(bytes, {}, locks, argon2id, cost);
  } finally {
    bytes.fill(0);
  }
}

/** Keeps the locks of `before` for which there is no new one. */
async function lockKey(
  bytes: Bytes,
  before: Locks,
  { password, recoveryKey, passkey, noLocks }: NewLocks,
  argon2id: Argon2id,
  cost: PasswordCost,
): Promise<{ header: VaultHeader; key: CryptoKey }> {
  const renew = async <New, Lock>(
    value: New | null | undefined,
    old: Lock | undefined,
    make: (value: New) => Promise<Lock>,
  ) => (value === undefined ? old : value === null ? undefined : make(value));
  const locks: Locks = noLocks
    ? { open: { type: "none", key: toBase64(bytes) } }
    : {
        lock: await renew(password, before.lock, (each) =>
          lockWithPassword(bytes, each, cost, argon2id),
        ),
        recovery: await renew(recoveryKey, before.recovery, (each) =>
          lockWithRecoveryKey(bytes, each),
        ),
        passkey: await renew(passkey, before.passkey, (each) => lockWithPasskey(bytes, each)),
      };
  if (!hasSoundLocks(locks)) throw new UnsoundLocksError("These locks are not enough");
  return { header: await makeHeader(locks), key: await importKey(bytes) };
}

export async function unlockVaultKey(
  header: unknown,
  opener: Opener,
  argon2id: Argon2id,
): Promise<CryptoKey> {
  const bytes = await openVaultKey(await readHeader(header), opener, argon2id);
  try {
    return await importKey(bytes);
  } finally {
    bytes.fill(0);
  }
}

/**
 * Replaces the locks that are given and keeps the others. The vault key stays the same, so
 * there is no moment with half converted accounts. An open vault is the exception: anyone may
 * have its key already, so it gets a new one, and everything must be encrypted again.
 */
export async function changeLocks(
  value: unknown,
  opener: Opener,
  locks: NewLocks,
  argon2id: Argon2id,
  cost: PasswordCost = DEFAULT_COST,
): Promise<{ header: VaultHeader; key: CryptoKey; isNewKey: boolean }> {
  const before = await readHeader(value);
  const isNewKey = before.open !== undefined;
  const opened = await openVaultKey(before, opener, argon2id);
  const bytes = isNewKey ? randomBytes(KEY_BYTES) : opened;
  try {
    const kept = isNewKey ? {} : before;
    return { ...(await lockKey(bytes, kept, locks, argon2id, before.lock ?? cost)), isNewKey };
  } finally {
    opened.fill(0);
    bytes.fill(0);
  }
}

export const hasPassword = (header: unknown): boolean =>
  (header as VaultHeader | null)?.lock !== undefined;

/** Whether nothing locks the vault. */
export const isOpen = (header: unknown): boolean =>
  (header as VaultHeader | null)?.open !== undefined;

/** Only says whether there is one. A damaged header is reported when it is opened. */
export const hasRecoveryKey = (header: unknown): boolean =>
  (header as VaultHeader | null)?.recovery !== undefined;

export const hasBackupKey = (header: unknown): boolean =>
  (header as VaultHeader | null)?.recovery?.forBackups !== undefined;

/** Lets a backup file be locked for the recovery key without asking the user for that key. */
export async function backupKeyOf(value: unknown, vaultKey: CryptoKey): Promise<Bytes> {
  const { recovery } = await readHeader(value);
  if (!recovery?.forBackups) throw new WrongRecoveryKeyError("No recovery key for backups");
  try {
    return await decrypt(vaultKey, recovery.forBackups, backupKeyContext(recovery.salt));
  } catch {
    throw new DamagedDataError("The key for backups is damaged");
  }
}

/** Where the passkey is, if one was set up. */
export function passkeyPlace(header: unknown): PasskeyPlace | null {
  const passkey = (header as VaultHeader | null)?.passkey;
  if (!passkey) return null;
  return { credentialId: passkey.credentialId, question: passkey.question };
}

/** The name and version are bound to the data, so one record cannot stand in for another. */
export function encryptRecord(
  key: CryptoKey,
  name: string,
  version: number,
  content: unknown,
): Promise<Encrypted> {
  return encrypt(key, utf8(JSON.stringify(content)), recordContext(name, version));
}

export async function decryptRecord(
  key: CryptoKey,
  name: string,
  version: number,
  sealed: Encrypted,
): Promise<unknown> {
  try {
    const plain = await decrypt(key, sealed, recordContext(name, version));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new DamagedDataError(`The record "${name}" is damaged`);
  }
}
