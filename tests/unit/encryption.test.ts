import { argon2id as nobleArgon2id } from "@noble/hashes/argon2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { expect, test } from "vitest";
import { randomBytes, toBase64 } from "../../src/core/bytes";
import { RECOVERY_KEY_BYTES } from "../../src/core/recovery-key";
import {
  changeLocks,
  createVaultKey,
  DamagedDataError,
  decryptRecord,
  encryptRecord,
  hasRecoveryKey,
  isSafeCost,
  type PasswordLock,
  passkeyPlace,
  UnsoundLocksError,
  unlockVaultKey,
  WrongPasskeyError,
  WrongPasswordError,
  WrongRecoveryKeyError,
} from "../../src/vault/encryption";
import { argon2id, QUICK_COST as cost, PASSWORD as password } from "../support/vault";
import format1 from "./vault-format-1.json";

const content = { accounts: [{ issuer: "Example", name: "zażółć" }] };

/** Changes one character of base64 without making it invalid. */
const altered = (base64: string) => (base64.startsWith("A") ? "B" : "A") + base64.slice(1);

test("the Argon2id library gives the value published in RFC 9106", () => {
  const tag = nobleArgon2id(new Uint8Array(32).fill(1), new Uint8Array(16).fill(2), {
    m: 32,
    t: 3,
    p: 4,
    dkLen: 32,
    key: new Uint8Array(8).fill(3),
    personalization: new Uint8Array(12).fill(4),
  });
  expect(bytesToHex(tag)).toBe("0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659");
});

test("the password opens the vault, and a wrong one does not", async () => {
  const { header, key } = await createVaultKey({ password }, argon2id, cost);
  const sealed = await encryptRecord(key, "vault", 7, content);

  const reopened = await unlockVaultKey(header, { password }, argon2id);
  expect(await decryptRecord(reopened, "vault", 7, sealed)).toEqual(content);
  await expect(unlockVaultKey(header, { password: `${password} ` }, argon2id)).rejects.toThrow(
    WrongPasswordError,
  );
});

test("a password typed with separate accents opens the same vault", async () => {
  const { header } = await createVaultKey(
    { password: "zażółć gęślą jaźń".normalize("NFC") },
    argon2id,
    cost,
  );
  await unlockVaultKey(header, { password: "zażółć gęślą jaźń".normalize("NFD") }, argon2id);
});

test("the browser does not give out the vault key", async () => {
  const { header, key } = await createVaultKey({ password }, argon2id, cost);
  for (const each of [key, await unlockVaultKey(header, { password }, argon2id)]) {
    expect(each.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", each)).rejects.toThrow();
  }
});

test("changed data is refused", async () => {
  const { key } = await createVaultKey({ password }, argon2id, cost);
  const sealed = await encryptRecord(key, "vault", 7, content);
  const cases: [string, number, typeof sealed][] = [
    ["vault", 7, { ...sealed, data: altered(sealed.data) }],
    ["vault", 7, { ...sealed, data: sealed.data.slice(0, -4) }],
    ["vault", 7, { ...sealed, nonce: altered(sealed.nonce) }],
    ["vault", 6, sealed],
    ["history", 7, sealed],
  ];
  for (const [name, version, data] of cases) {
    await expect(decryptRecord(key, name, version, data)).rejects.toThrow(DamagedDataError);
  }
});

test("the same content is never encrypted the same way twice", async () => {
  const { key } = await createVaultKey({ password }, argon2id, cost);
  const first = await encryptRecord(key, "vault", 1, content);
  const second = await encryptRecord(key, "vault", 1, content);
  expect(first.nonce).not.toBe(second.nonce);
  expect(first.data).not.toBe(second.data);
});

test("a damaged header is not mistaken for a wrong password", async () => {
  const { header } = await createVaultKey({ password }, argon2id, cost);
  const lock = header.lock as PasswordLock;
  const damaged = [
    undefined,
    null,
    {},
    { ...header, version: 2 },
    { ...header, lock: { ...lock, lockedKey: altered(lock.lockedKey) } },
    { ...header, lock: { ...lock, salt: altered(lock.salt) } },
    { ...header, lock: { ...lock, passes: 3 } },
  ];
  for (const each of damaged) {
    await expect(unlockVaultKey(each, { password }, argon2id)).rejects.toThrow(DamagedDataError);
  }
});

test("a new password opens the same data, and the old one stops working", async () => {
  const { header, key } = await createVaultKey({ password }, argon2id, cost);
  const sealed = await encryptRecord(key, "vault", 1, content);
  await expect(
    changeLocks(header, { password: "wrong" }, { password: "new password" }, argon2id),
  ).rejects.toThrow(WrongPasswordError);

  const next = { password: "new password" };
  const { header: changed } = await changeLocks(header, { password }, next, argon2id);
  const reopened = await unlockVaultKey(changed, { password: "new password" }, argon2id);
  expect(await decryptRecord(reopened, "vault", 1, sealed)).toEqual(content);
  await expect(unlockVaultKey(changed, { password }, argon2id)).rejects.toThrow(WrongPasswordError);
});

test("settings that are too weak or too heavy are refused", async () => {
  expect(isSafeCost(cost)).toBe(true);
  for (const change of [
    { memoryKiB: 19 * 1024 - 1 },
    { memoryKiB: 2 ** 22 },
    { passes: 1 },
    { passes: 1000 },
    { lanes: 0 },
    { passes: 2.5 },
  ]) {
    expect(isSafeCost({ ...cost, ...change })).toBe(false);
    await expect(createVaultKey({ password }, argon2id, { ...cost, ...change })).rejects.toThrow(
      RangeError,
    );
  }
});

test("a vault written earlier in format 1 still opens", async () => {
  const key = await unlockVaultKey(format1.header, { password }, argon2id);
  expect(await decryptRecord(key, "vault", 7, format1.record)).toEqual({
    note: "Written by the first version of the format",
  });
});

test("the recovery key opens the same vault, and changing the password keeps it", async () => {
  const recoveryKey = randomBytes(RECOVERY_KEY_BYTES);
  const { header, key } = await createVaultKey({ password, recoveryKey }, argon2id, cost);
  const sealed = await encryptRecord(key, "vault", 1, content);
  const next = { password: "new password" };
  const { header: changed } = await changeLocks(header, { password }, next, argon2id);
  for (const each of [header, changed]) {
    const reopened = await unlockVaultKey(each, { recoveryKey }, argon2id);
    expect(reopened.extractable).toBe(false);
    expect(await decryptRecord(reopened, "vault", 1, sealed)).toEqual(content);
  }
  const other = { recoveryKey: randomBytes(RECOVERY_KEY_BYTES) };
  await expect(unlockVaultKey(header, other, argon2id)).rejects.toThrow(WrongRecoveryKeyError);

  const off = await changeLocks(header, { password }, { recoveryKey: null }, argon2id);
  expect(hasRecoveryKey(off.header)).toBe(false);
  await expect(unlockVaultKey(off.header, { recoveryKey }, argon2id)).rejects.toThrow(
    WrongRecoveryKeyError,
  );
  await unlockVaultKey(off.header, { password }, argon2id);
});

test("a damaged or removed recovery lock is noticed", async () => {
  const recoveryKey = randomBytes(RECOVERY_KEY_BYTES);
  const { header } = await createVaultKey({ password, recoveryKey }, argon2id, cost);
  const { recovery, ...without } = header;
  const lockedKey = altered(recovery?.lockedKey ?? "");
  for (const each of [without, { ...header, recovery: { ...recovery, lockedKey } }]) {
    await expect(unlockVaultKey(each, { recoveryKey }, argon2id)).rejects.toThrow(DamagedDataError);
    await expect(unlockVaultKey(each, { password }, argon2id)).rejects.toThrow(DamagedDataError);
  }
});

const newPasskey = () => ({
  credentialId: toBase64(randomBytes(20)),
  question: toBase64(randomBytes(32)),
  secret: randomBytes(32),
});

test("a passkey opens the same vault, beside the password and the recovery key", async () => {
  const recoveryKey = randomBytes(RECOVERY_KEY_BYTES);
  const { header, key } = await createVaultKey({ password, recoveryKey }, argon2id, cost);
  const sealed = await encryptRecord(key, "vault", 1, content);
  expect(passkeyPlace(header)).toBeNull();
  const passkey = newPasskey();
  const { credentialId, question, secret } = passkey;
  const on = await changeLocks(header, { password }, { passkey }, argon2id);
  expect(passkeyPlace(on.header)).toEqual({ credentialId, question });
  expect(JSON.stringify(on.header)).not.toContain(toBase64(secret));

  const next = "another password";
  const changed = await changeLocks(on.header, { recoveryKey }, { password: next }, argon2id);
  for (const opener of [{ passkeySecret: secret }, { password: next }, { recoveryKey }]) {
    const reopened = await unlockVaultKey(changed.header, opener, argon2id);
    expect(await decryptRecord(reopened, "vault", 1, sealed)).toEqual(content);
  }
  const wrong = { passkeySecret: randomBytes(32) };
  await expect(unlockVaultKey(on.header, wrong, argon2id)).rejects.toThrow(WrongPasskeyError);

  const off = await changeLocks(on.header, { password }, { passkey: null }, argon2id);
  expect(passkeyPlace(off.header)).toBeNull();
  await expect(unlockVaultKey(off.header, { passkeySecret: secret }, argon2id)).rejects.toThrow(
    WrongPasskeyError,
  );
});

test("a damaged or removed passkey lock is noticed", async () => {
  const { header } = await createVaultKey({ password }, argon2id, cost);
  const added = await changeLocks(header, { password }, { passkey: newPasskey() }, argon2id);
  const { passkey, ...without } = added.header;
  const question = altered(passkey?.question ?? "");
  for (const each of [without, { ...added.header, passkey: { ...passkey, question } }]) {
    await expect(unlockVaultKey(each, { password }, argon2id)).rejects.toThrow(DamagedDataError);
  }
});

test("a vault without locks opens with nothing, and gets a new key with its first lock", async () => {
  const { header, key } = await createVaultKey({ noLocks: true }, argon2id, cost);
  const sealed = await encryptRecord(key, "vault", 1, content);
  const opened = await unlockVaultKey(header, { nothing: true }, argon2id);
  expect(await decryptRecord(opened, "vault", 1, sealed)).toEqual(content);
  await expect(unlockVaultKey(header, { password }, argon2id)).rejects.toThrow(WrongPasswordError);

  const locked = await changeLocks(header, { nothing: true }, { password }, argon2id, cost);
  expect(locked.isNewKey).toBe(true);
  expect(locked.header.open).toBeUndefined();
  await expect(decryptRecord(locked.key, "vault", 1, sealed)).rejects.toThrow(DamagedDataError);
  await expect(unlockVaultKey(locked.header, { nothing: true }, argon2id)).rejects.toThrow(
    WrongPasswordError,
  );
});

test("locks that could shut the user out, or leave the vault open by mistake, are refused", async () => {
  const passkey = newPasskey();
  const recoveryKey = randomBytes(RECOVERY_KEY_BYTES);
  for (const locks of [{}, { recoveryKey }, { passkey }]) {
    await expect(createVaultKey(locks, argon2id, cost)).rejects.toThrow(UnsoundLocksError);
  }
  const { header } = await createVaultKey({ passkey, recoveryKey }, argon2id, cost);
  const opener = { passkeySecret: passkey.secret };
  for (const locks of [{ passkey: null }, { recoveryKey: null }]) {
    await expect(changeLocks(header, opener, locks, argon2id)).rejects.toThrow(UnsoundLocksError);
  }
  await expect(changeLocks(header, { nothing: true }, { password }, argon2id)).rejects.toThrow(
    WrongPasswordError,
  );
});
