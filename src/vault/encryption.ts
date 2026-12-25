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

export interface VaultHeader {
  format: "2fa-chest-vault";
  version: 1;
  lock: PasswordLock;
  /** Tells a damaged header from a wrong password. It protects nothing. */
  checksum: string;
}

/** The password is wrong. */
export class WrongPasswordError extends Error {
  override name = "WrongPasswordError";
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

async function encrypt(key: CryptoKey, plain: Bytes, context: Bytes): Promise<Encrypted> {
  const nonce = randomBytes(NONCE_BYTES);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: context },
    key,
    plain,
  );
  return { nonce: toBase64(nonce), data: toBase64(new Uint8Array(data)) };
}

async function decrypt(key: CryptoKey, sealed: Encrypted, context: Bytes): Promise<Bytes> {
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
const importKey = (bytes: Bytes) =>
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
const recordContext = (name: string, version: number) =>
  utf8(JSON.stringify(["2fa-chest-record", 1, name, version]));

async function passwordKey(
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

async function checksum(lock: PasswordLock): Promise<string> {
  const { type, memoryKiB, passes, lanes, salt, nonce, lockedKey } = lock;
  const text = JSON.stringify([type, memoryKiB, passes, lanes, salt, nonce, lockedKey]);
  return toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(text))));
}

async function lockWithPassword(
  vaultKey: Bytes,
  password: string,
  cost: PasswordCost,
  argon2id: Argon2id,
): Promise<VaultHeader> {
  if (!isSafeCost(cost)) throw new RangeError("Unsafe Argon2id settings");
  const saltBytes = randomBytes(SALT_BYTES);
  const salt = toBase64(saltBytes);
  const key = await passwordKey(password, saltBytes, cost, argon2id);
  const { nonce, data } = await encrypt(key, vaultKey, lockContext(cost, salt));
  const { memoryKiB, passes, lanes } = cost;
  const lock: PasswordLock = {
    type: "argon2id",
    memoryKiB,
    passes,
    lanes,
    salt,
    nonce,
    lockedKey: data,
  };
  return { format: "2fa-chest-vault", version: 1, lock, checksum: await checksum(lock) };
}

async function readHeader(value: unknown): Promise<VaultHeader> {
  const header = value as VaultHeader | undefined;
  const lock = header?.lock;
  if (
    header?.format !== "2fa-chest-vault" ||
    header.version !== 1 ||
    lock?.type !== "argon2id" ||
    header.checksum !== (await checksum(lock)) ||
    !isSafeCost(lock)
  ) {
    throw new DamagedDataError("The vault's header is damaged or of an unknown kind");
  }
  return header;
}

/** Callers must overwrite the returned bytes as soon as they have used them. */
async function openVaultKey(
  header: unknown,
  password: string,
  argon2id: Argon2id,
): Promise<{ bytes: Bytes; cost: PasswordCost }> {
  const { lock } = await readHeader(header);
  const key = await passwordKey(password, fromBase64(lock.salt), lock, argon2id);
  try {
    const sealed = { nonce: lock.nonce, data: lock.lockedKey };
    return { bytes: await decrypt(key, sealed, lockContext(lock, lock.salt)), cost: lock };
  } catch {
    throw new WrongPasswordError("The password does not open this vault");
  }
}

/** Makes a new random vault key and locks it with the password. */
export async function createVaultKey(
  password: string,
  argon2id: Argon2id,
  cost: PasswordCost = DEFAULT_COST,
): Promise<{ header: VaultHeader; key: CryptoKey }> {
  const bytes = randomBytes(KEY_BYTES);
  try {
    const header = await lockWithPassword(bytes, password, cost, argon2id);
    return { header, key: await importKey(bytes) };
  } finally {
    bytes.fill(0);
  }
}

export async function unlockVaultKey(
  header: unknown,
  password: string,
  argon2id: Argon2id,
): Promise<CryptoKey> {
  const { bytes } = await openVaultKey(header, password, argon2id);
  try {
    return await importKey(bytes);
  } finally {
    bytes.fill(0);
  }
}

/** Only the lock changes. Everything encrypted with the vault key stays as it is. */
export async function changePassword(
  header: unknown,
  oldPassword: string,
  newPassword: string,
  argon2id: Argon2id,
  cost?: PasswordCost,
): Promise<VaultHeader> {
  const opened = await openVaultKey(header, oldPassword, argon2id);
  try {
    return await lockWithPassword(opened.bytes, newPassword, cost ?? opened.cost, argon2id);
  } finally {
    opened.bytes.fill(0);
  }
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
