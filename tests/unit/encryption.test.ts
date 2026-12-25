import { argon2id as nobleArgon2id } from "@noble/hashes/argon2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { expect, test } from "vitest";
import {
  type Argon2id,
  changePassword,
  createVaultKey,
  DamagedDataError,
  decryptRecord,
  encryptRecord,
  isSafeCost,
  unlockVaultKey,
  WrongPasswordError,
} from "../../src/vault/encryption";
import format1 from "./vault-format-1.json";

const argon2id: Argon2id = async (password, salt, { memoryKiB, passes, lanes }, length) =>
  new Uint8Array(
    nobleArgon2id(password, salt, { m: memoryKiB, t: passes, p: lanes, dkLen: length }),
  );
/** The weakest allowed settings, to keep the tests quick. */
const cost = { memoryKiB: 19 * 1024, passes: 2, lanes: 1 };
const password = "invented test password";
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
  const { header, key } = await createVaultKey(password, argon2id, cost);
  const sealed = await encryptRecord(key, "vault", 7, content);

  const reopened = await unlockVaultKey(header, password, argon2id);
  expect(await decryptRecord(reopened, "vault", 7, sealed)).toEqual(content);
  await expect(unlockVaultKey(header, `${password} `, argon2id)).rejects.toThrow(
    WrongPasswordError,
  );
});

test("a password typed with separate accents opens the same vault", async () => {
  const { header } = await createVaultKey("zażółć gęślą jaźń".normalize("NFC"), argon2id, cost);
  await unlockVaultKey(header, "zażółć gęślą jaźń".normalize("NFD"), argon2id);
});

test("the browser does not give out the vault key", async () => {
  const { header, key } = await createVaultKey(password, argon2id, cost);
  for (const each of [key, await unlockVaultKey(header, password, argon2id)]) {
    expect(each.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", each)).rejects.toThrow();
  }
});

test("changed data is refused", async () => {
  const { key } = await createVaultKey(password, argon2id, cost);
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
  const { key } = await createVaultKey(password, argon2id, cost);
  const first = await encryptRecord(key, "vault", 1, content);
  const second = await encryptRecord(key, "vault", 1, content);
  expect(first.nonce).not.toBe(second.nonce);
  expect(first.data).not.toBe(second.data);
});

test("a damaged header is not mistaken for a wrong password", async () => {
  const { header } = await createVaultKey(password, argon2id, cost);
  const { lock } = header;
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
    await expect(unlockVaultKey(each, password, argon2id)).rejects.toThrow(DamagedDataError);
  }
});

test("a new password opens the same data, and the old one stops working", async () => {
  const { header, key } = await createVaultKey(password, argon2id, cost);
  const sealed = await encryptRecord(key, "vault", 1, content);
  await expect(changePassword(header, "wrong", "new password", argon2id)).rejects.toThrow(
    WrongPasswordError,
  );

  const changed = await changePassword(header, password, "new password", argon2id);
  const reopened = await unlockVaultKey(changed, "new password", argon2id);
  expect(await decryptRecord(reopened, "vault", 1, sealed)).toEqual(content);
  await expect(unlockVaultKey(changed, password, argon2id)).rejects.toThrow(WrongPasswordError);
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
    await expect(createVaultKey(password, argon2id, { ...cost, ...change })).rejects.toThrow(
      RangeError,
    );
  }
});

test("a vault written earlier in format 1 still opens", async () => {
  const key = await unlockVaultKey(format1.header, password, argon2id);
  expect(await decryptRecord(key, "vault", 7, format1.record)).toEqual({
    note: "Written by the first version of the format",
  });
});
