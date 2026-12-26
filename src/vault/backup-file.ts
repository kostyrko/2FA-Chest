import type { BackupContent } from "../core/backup";
import { type Bytes, fromBase64, randomBytes, toBase64, utf8 } from "../core/bytes";
import {
  type Argon2id,
  DEFAULT_COST,
  decrypt,
  encrypt,
  importKey,
  isSafeCost,
  type PasswordCost,
  passwordKey,
  strongLockKey,
} from "./encryption";

/** Described for other programs in docs/backup-format.md. Keep the two in step. */
interface BackupFile {
  format: "2fa-chest-backup";
  version: 1;
  createdAt: string;
  /** Each one alone opens the file. A reader passes over kinds that it does not know. */
  locks: Lock[];
  payload: { cipher: "AES-256-GCM"; nonce: string; data: string };
}

type LockedKey = { salt: string; nonce: string; lockedKey: string };
type PassphraseLock = { type: "argon2id" } & PasswordCost & LockedKey;
type RecoveryKeyLock = { type: "recovery-key" } & LockedKey;
type Lock = PassphraseLock | RecoveryKeyLock;

/** What opens a file. `backupKey` is made from the recovery key by `backupKeyFrom`. */
export type FileOpener = { passphrase: string } | { backupKey: Bytes };

/** The file is something else, or so damaged that it no longer looks like a backup. */
export class NotABackupError extends Error {
  override name = "NotABackupError";
}

/** The file was made by a later version of 2FA Chest. */
export class NewerBackupError extends Error {
  override name = "NewerBackupError";
}

/** The passphrase or key is wrong, or the file is damaged. Nobody can tell which. */
export class BackupNotOpenedError extends Error {
  override name = "BackupNotOpenedError";
}

const KEY_BYTES = 32;
const SALT_BYTES = 16;
const MOST_LOCKS = 10;
/** Far more than ten thousand accounts need. */
export const LARGEST_FILE = 20 * 1024 * 1024;

const passphraseContext = ({ memoryKiB, passes, lanes }: PasswordCost, salt: string) =>
  utf8(JSON.stringify(["2fa-chest-backup-lock", 1, "argon2id", memoryKiB, passes, lanes, salt]));
const recoveryKeyContext = (salt: string) =>
  utf8(JSON.stringify(["2fa-chest-backup-lock", 1, "recovery-key", salt]));

/** The whole file except for the encrypted data, so that a change anywhere is noticed. */
function fileContext(file: BackupFile): Bytes {
  const { data: _, ...payload } = file.payload;
  return utf8(JSON.stringify({ ...file, payload }));
}

export interface NewBackup {
  content: BackupContent;
  createdAt: string;
  passphrase: string;
  /** Lets the recovery key open the file as well. */
  backupKey?: Bytes | undefined;
}

/** Encrypts with a new random key, which is in the file only in locked form. */
export async function makeBackupFile(
  { content, createdAt, passphrase, backupKey }: NewBackup,
  argon2id: Argon2id,
  cost: PasswordCost = DEFAULT_COST,
): Promise<string> {
  const fileKey = randomBytes(KEY_BYTES);
  try {
    const locks: Lock[] = [await lockWithPassphrase(fileKey, passphrase, argon2id, cost)];
    if (backupKey) locks.push(await lockWithBackupKey(fileKey, backupKey));
    const file: BackupFile = {
      format: "2fa-chest-backup",
      version: 1,
      createdAt,
      locks,
      payload: { cipher: "AES-256-GCM", nonce: "", data: "" },
    };
    const nonce = randomBytes(12);
    file.payload.nonce = toBase64(nonce);
    const plain = utf8(JSON.stringify(content));
    const sealed = await encrypt(await importKey(fileKey), plain, fileContext(file), nonce);
    file.payload.data = sealed.data;
    // On one line, so that no single changed character can go unnoticed as mere spacing.
    return JSON.stringify(file);
  } finally {
    fileKey.fill(0);
  }
}

async function lockWithPassphrase(
  fileKey: Bytes,
  passphrase: string,
  argon2id: Argon2id,
  { memoryKiB, passes, lanes }: PasswordCost,
): Promise<PassphraseLock> {
  const cost = { memoryKiB, passes, lanes };
  if (!isSafeCost(cost)) throw new RangeError("Unsafe Argon2id settings");
  const saltBytes = randomBytes(SALT_BYTES);
  const salt = toBase64(saltBytes);
  const key = await passwordKey(passphrase, saltBytes, cost, argon2id);
  const { nonce, data } = await encrypt(key, fileKey, passphraseContext(cost, salt));
  return { type: "argon2id", ...cost, salt, nonce, lockedKey: data };
}

async function lockWithBackupKey(fileKey: Bytes, backupKey: Bytes): Promise<RecoveryKeyLock> {
  const saltBytes = randomBytes(SALT_BYTES);
  const salt = toBase64(saltBytes);
  const key = await strongLockKey(backupKey, saltBytes, "2fa-chest-backup-lock-1");
  const { nonce, data } = await encrypt(key, fileKey, recoveryKeyContext(salt));
  return { type: "recovery-key", salt, nonce, lockedKey: data };
}

/** Opens a file that may come from anyone, so nothing in it is trusted before it is checked. */
export async function openBackupFile(
  text: string,
  opener: FileOpener,
  argon2id: Argon2id,
): Promise<{ createdAt: string; content: BackupContent }> {
  const file = readFile(text);
  let content: BackupContent;
  try {
    const fileKey = await openFileKey(file, opener, argon2id);
    const { nonce, data } = file.payload;
    const plain = await decrypt(await importKey(fileKey), { nonce, data }, fileContext(file));
    fileKey.fill(0);
    content = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new BackupNotOpenedError("The file could not be opened");
  }
  if (content?.format !== 1) throw new NewerBackupError("Unknown content");
  if (!Array.isArray(content.accounts) || !Array.isArray(content.spaces)) {
    throw new NotABackupError("The content is not a backup");
  }
  return { createdAt: file.createdAt, content };
}

function readFile(text: string): BackupFile {
  const refuse = (): never => {
    throw new NotABackupError("This is not a backup file");
  };
  if (text.length > LARGEST_FILE) return refuse();
  let file: BackupFile;
  try {
    file = JSON.parse(text);
  } catch {
    return refuse();
  }
  if (file?.format !== "2fa-chest-backup") return refuse();
  if (file.version !== 1) throw new NewerBackupError("Unknown version");
  const { createdAt, locks, payload } = file;
  if (typeof createdAt !== "string" || !Array.isArray(locks) || locks.length > MOST_LOCKS) {
    return refuse();
  }
  if (payload?.cipher !== "AES-256-GCM") return refuse();
  return file;
}

async function openFileKey(
  { locks }: BackupFile,
  opener: FileOpener,
  argon2id: Argon2id,
): Promise<Bytes> {
  if ("passphrase" in opener) {
    // Only the first one is tried, or a hostile file could keep the computer busy for long.
    const lock = locks.find((each) => each?.type === "argon2id");
    // Too much memory could bring the computer down.
    if (!lock || !isSafeCost(lock)) throw new Error("No usable lock for a passphrase");
    const key = await passwordKey(opener.passphrase, fromBase64(lock.salt), lock, argon2id);
    const sealed = { nonce: lock.nonce, data: lock.lockedKey };
    return decrypt(key, sealed, passphraseContext(lock, lock.salt));
  }
  const lock = locks.find((each) => each?.type === "recovery-key");
  if (!lock) throw new Error("No lock for a recovery key");
  const salt = fromBase64(lock.salt);
  const key = await strongLockKey(opener.backupKey, salt, "2fa-chest-backup-lock-1");
  const sealed = { nonce: lock.nonce, data: lock.lockedKey };
  return decrypt(key, sealed, recoveryKeyContext(lock.salt));
}
