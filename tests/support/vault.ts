import { argon2id as nobleArgon2id } from "@noble/hashes/argon2.js";
import type { NewAccount } from "../../src/core/account";
import type { Argon2id } from "../../src/vault/encryption";
import type { StorageArea } from "../../src/vault/safe-storage";

/** Invented, like every password and secret in these tests. */
export const PASSWORD = "invented test password";

export const argon2id: Argon2id = async (password, salt, { memoryKiB, passes, lanes }, length) =>
  new Uint8Array(
    nobleArgon2id(password, salt, { m: memoryKiB, t: passes, p: lanes, dkLen: length }),
  );

/** The weakest allowed settings, to keep the tests quick. */
export const QUICK_COST = { memoryKiB: 19 * 1024, passes: 2, lanes: 1 };

/** The secret "12345678901234567890" of RFC 6238, whose codes are published. */
export const newAccount = (spaceId: string): NewAccount => ({
  spaceId,
  type: "totp",
  issuer: "Zebra Bank",
  name: "tester-one",
  secret: "MTIzNDU2Nzg5MDEyMzQ1Njc4OTA=",
  hash: "SHA-1",
  digits: 8,
  periodSeconds: 30,
});

/** Storage in memory that can stop, like a closed browser, or fail, like a full disk. */
export class TestArea implements StorageArea {
  data: Record<string, unknown> = {};
  writes = 0;
  /** Runs at each write or removal. `apply` carries out the operation. */
  onWrite: (count: number, apply: () => void) => void = (_, apply) => apply();

  async get(keys: string[] | null) {
    const wanted = keys ?? Object.keys(this.data);
    const found = wanted.filter((key) => key in this.data).map((key) => [key, this.data[key]]);
    return structuredClone(Object.fromEntries(found));
  }
  async set(items: Record<string, unknown>) {
    this.onWrite(++this.writes, () => Object.assign(this.data, structuredClone(items)));
  }
  async remove(keys: string[]) {
    this.onWrite(++this.writes, () => {
      for (const key of keys) delete this.data[key];
    });
  }
}
