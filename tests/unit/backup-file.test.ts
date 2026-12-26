import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import type { Account } from "../../src/core/account";
import {
  type BackupContent,
  backupContent,
  checkBackupContent,
  compareBackup,
} from "../../src/core/backup";
import { randomBytes, utf8 } from "../../src/core/bytes";
import {
  BackupNotOpenedError,
  makeBackupFile,
  NewerBackupError,
  NotABackupError,
  openBackupFile,
} from "../../src/vault/backup-file";
import { type Argon2id, backupKeyFrom } from "../../src/vault/encryption";
import { argon2id, newAccount, QUICK_COST } from "../support/vault";

const PASSPHRASE = "invented backup passphrase";
const createdAt = "2026-12-26T19:00:00.000Z";

const account = (id: string, spaceId = "a", changes: Partial<Account> = {}): Account => ({
  ...newAccount(spaceId),
  ...{ id, sites: [], pinned: false, order: 1, createdAt },
  ...changes,
});
const spaces = [
  { id: "a", name: "Personal", color: "#2E8B62" },
  { id: "b", name: "Work", color: "#3B82D6" },
];
const { periodSeconds: _, ...counted } = account("3", "b", { type: "hotp" });
const vault = { spaces, accounts: [account("1"), account("2", "b"), counted] };
const next = { "3": 7 };
const content: BackupContent = backupContent(vault, next, null);

const make = (backupKey?: Uint8Array<ArrayBuffer>) =>
  makeBackupFile({ content, createdAt, passphrase: PASSPHRASE, backupKey }, argon2id, QUICK_COST);

const never: Argon2id = () => {
  throw new Error("Argon2id must not run");
};

describe("backup file", () => {
  test("opens with the passphrase and with the recovery key's part, and is unreadable", async () => {
    const backupKey = await backupKeyFrom(randomBytes(20));
    const file = await make(backupKey);
    for (const opener of [{ passphrase: PASSPHRASE }, { backupKey }]) {
      expect(await openBackupFile(file, opener, argon2id)).toEqual({ createdAt, content });
    }
    for (const text of ["Zebra Bank", "tester-one", "Personal", newAccount("").secret]) {
      expect(file).not.toContain(text);
    }
  });

  test("refuses a wrong passphrase, a wrong key, and a key for a file without that lock", async () => {
    const backupKey = await backupKeyFrom(randomBytes(20));
    const other = await backupKeyFrom(randomBytes(20));
    const file = await make(backupKey);
    const refused = [
      [file, { passphrase: `${PASSPHRASE}.` }],
      [file, { backupKey: other }],
      [await make(), { backupKey }],
    ] as const;
    for (const [text, opener] of refused) {
      await expect(openBackupFile(text, opener, argon2id)).rejects.toThrow(BackupNotOpenedError);
    }
  });

  test("one changed character anywhere is refused", async () => {
    const backupKey = await backupKeyFrom(randomBytes(20));
    const file = await make(backupKey);
    for (let index = 0; index < file.length; index++) {
      const code = file.charCodeAt(index);
      for (const changed of [String.fromCharCode(code ^ 1), " "]) {
        const damaged = file.slice(0, index) + changed + file.slice(index + 1);
        if (damaged === file) continue;
        const opened = await openBackupFile(damaged, { backupKey }, never).then(
          () => true,
          () => false,
        );
        expect(opened, `character ${index}`).toBe(false);
      }
    }
  });

  test("a cut file is refused, and spaces around it do no harm", async () => {
    const file = await make();
    const opener = { passphrase: PASSPHRASE };
    await expect(openBackupFile(file.slice(0, -5), opener, never)).rejects.toThrow(NotABackupError);
    expect((await openBackupFile(`${file}\r\n`, opener, argon2id)).content).toEqual(content);
  });

  test("hostile settings never reach Argon2id", async () => {
    const file = JSON.parse(await make());
    for (const change of [{ memoryKiB: 4 * 1024 * 1024 }, { passes: 1e6 }, { memoryKiB: 8 }]) {
      const locks = [{ ...file.locks[0], ...change }];
      const opening = openBackupFile(
        JSON.stringify({ ...file, locks }),
        { passphrase: PASSPHRASE },
        never,
      );
      await expect(opening).rejects.toThrow(BackupNotOpenedError);
    }
    const many = JSON.stringify({ ...file, locks: Array(1000).fill(file.locks[0]) });
    const opening = openBackupFile(many, { passphrase: PASSPHRASE }, never);
    await expect(opening).rejects.toThrow(NotABackupError);
  });

  test("other files and later versions are told apart", async () => {
    const opener = { passphrase: PASSPHRASE };
    for (const text of ["", "null", "[]", "{}", '{"format":"2fa-chest-vault"}', "PNG"]) {
      await expect(openBackupFile(text, opener, never), text).rejects.toThrow(NotABackupError);
    }
    const later = JSON.stringify({ ...JSON.parse(await make()), version: 2 });
    await expect(openBackupFile(later, opener, never)).rejects.toThrow(NewerBackupError);
  });

  test("a file from when version 1 was new still opens", async () => {
    const file = await readFile(resolve(import.meta.dirname, "backup-format-1.txt"), "utf8");
    const passphrase = "invented sample passphrase";
    // The 20 bytes that a recovery key stands for.
    const backupKey = await backupKeyFrom(utf8("invented sample key!"));
    const opened = await openBackupFile(file, { passphrase }, argon2id);
    expect(opened).toEqual({ createdAt, content });
    expect((await openBackupFile(file, { backupKey }, never)).content).toEqual(content);
  });
});

describe("what a backup holds", () => {
  test("one space brings only its own accounts and counters", () => {
    const only = backupContent(vault, { ...next, other: 1 }, "b");
    expect(only).toMatchObject({ space: "b", spaces: [{ name: "Work" }], counters: next });
    expect(only.accounts.map(({ id }) => id)).toEqual(["2", "3"]);
    expect(backupContent(vault, next, "a").counters).toEqual({});
    expect(() => backupContent({ spaces, accounts: [] }, {}, null)).toThrow();
  });

  test("the comparison finds every difference that could cost a code", () => {
    const compare = (accounts: Account[], counters: Record<string, number> = next) => {
      const { matching, total } = compareBackup(content, { spaces, accounts }, counters);
      return [matching.length, total];
    };
    const [first, second, third] = vault.accounts as [Account, Account, Account];
    expect(compare(vault.accounts)).toEqual([3, 3]);
    // The place in the lists and a counter that moved on don't matter.
    expect(compare([{ ...first, pinned: true, spaceId: "b" }, second, third])).toEqual([3, 3]);
    expect(compare(vault.accounts, { "3": 9 })).toEqual([3, 3]);
    expect(compare(vault.accounts, { "3": 6 })).toEqual([2, 3]);
    expect(compare([first, second])).toEqual([2, 3]);
    expect(compare([...vault.accounts, account("4")])).toEqual([3, 4]);
    for (const change of [{ secret: "MTIz" }, { digits: 6 }, { hash: "SHA-256" }, { name: "x" }]) {
      expect(compare([{ ...first, ...change } as Account, second, third])).toEqual([2, 3]);
    }
  });

  test("a one-space file is compared with that space alone", () => {
    const file = backupContent(vault, next, "b");
    expect(compareBackup(file, vault, next)).toMatchObject({ total: 2 });
    const more = { spaces, accounts: [...vault.accounts, account("4"), account("5", "b")] };
    const { matching, total } = compareBackup(file, more, next);
    expect([matching.length, total]).toEqual([2, 3]);
  });
});

test("labels are part of a backup, and a file without them still opens", () => {
  const labelled = account("1", "a", { environment: "staging", role: "buyer" });
  const saved = backupContent({ spaces, accounts: [labelled] }, {}, null);
  expect(checkBackupContent(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  expect(compareBackup(saved, { spaces, accounts: [account("1")] }, {}).matching).toEqual([]);
  expect(checkBackupContent(content).accounts[0]).not.toHaveProperty("role");
  const invalid = { ...saved, accounts: [{ ...labelled, role: 5 }] };
  expect(() => checkBackupContent(invalid)).toThrow();
});
