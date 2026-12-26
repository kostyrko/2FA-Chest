import { spawn } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeAll, describe, expect, onTestFinished, test } from "vitest";
import type { Account, NewAccount } from "../../src/core/account";
import { type BackupContent, backupContent } from "../../src/core/backup";
import { randomBytes, toBase64, utf8 } from "../../src/core/bytes";
import { readRecoveryKey, writeRecoveryKey } from "../../src/core/recovery-key";
import { makeSetupLink } from "../../src/core/setup-link";
import { makeBackupFile, openBackupFile } from "../../src/vault/backup-file";
import { backupKeyFrom } from "../../src/vault/encryption";
import { argon2id } from "../support/vault";

const root = resolve(import.meta.dirname, "../..");
const sample = join(import.meta.dirname, "backup-format-1.txt");
const PASSPHRASE = "invented sample passphrase";

/** Runs the script as a person would, with the answer typed in. */
function open(answer: string, ...options: string[]) {
  const child = spawn(process.execPath, ["scripts/open-backup.mjs", ...options], { cwd: root });
  const output = { out: "", err: "", code: 0 };
  child.stdout.on("data", (data) => {
    output.out += data;
  });
  child.stderr.on("data", (data) => {
    output.err += data;
  });
  child.stdin.on("error", () => {});
  child.stdin.end(`${answer}\n`);
  return new Promise<typeof output>((done) => {
    child.on("close", (code) => done({ ...output, code: code ?? -1 }));
  });
}

const linksIn = (text: string) =>
  text.split("\n").flatMap((line) => line.match(/otpauth:.*/g) ?? []);

describe("the script that opens a backup without the extension", () => {
  let content: BackupContent;
  beforeAll(async () => {
    const file = await readFile(sample, "utf8");
    content = (await openBackupFile(file, { passphrase: PASSPHRASE }, argon2id)).content;
  });
  const linkTo = (account: Account, counters: Record<string, number>) => {
    const counter = counters[account.id];
    return makeSetupLink({
      ...account,
      ...(counter === undefined ? {} : { counter }),
    } as NewAccount);
  };

  test("opens the sample with its passphrase and with its recovery key", async () => {
    const recoveryKey = await writeRecoveryKey(utf8("invented sample key!"));
    for (const answer of [PASSPHRASE, recoveryKey, recoveryKey.toLowerCase()]) {
      const { out, code } = await open(answer, sample, "--links");
      expect(code).toBe(0);
      expect(linksIn(out).toSorted()).toEqual(
        content.accounts.map((account) => linkTo(account, content.counters)).toSorted(),
      );
    }
    const { out } = await open(PASSPHRASE, sample);
    expect(out).toContain("Zebra Bank, tester-one");
    expect(out).not.toContain("otpauth:");
  });

  test("agrees with the extension about names, lengths and hashes of every kind", async () => {
    const key = await writeRecoveryKey(randomBytes(20));
    const backupKey = await backupKeyFrom((await readRecoveryKey(key)) ?? randomBytes(20));
    const first = content.accounts[0] as Account;
    const accounts = (["SHA-1", "SHA-256", "SHA-512"] as const).flatMap((hash, at) =>
      ([6, 7, 8] as const).map((digits, index) => ({
        ...{ ...first, id: `${hash}${digits}`, hash, digits, periodSeconds: 30 + index },
        ...{ issuer: index === 0 ? "" : "Zoë & Söhne: 日本", name: at === 0 ? "a+b@c d" : "x/y?" },
        secret: toBase64(randomBytes(10 + at + index)),
      })),
    );
    const made = backupContent({ spaces: content.spaces, accounts }, {}, null);
    const text = await makeBackupFile(
      { content: made, createdAt: "2026-12-26T19:00:00.000Z", passphrase: "Zażółć 1", backupKey },
      argon2id,
      { memoryKiB: 19_456, passes: 2, lanes: 1 },
    );
    const path = join(tmpdir(), `open-backup-${process.pid}.json`);
    await writeFile(path, text);
    onTestFinished(() => rm(path));
    // Written the way a Mac may write it, with the accents as characters of their own.
    for (const answer of [key, "Zażółć 1".normalize("NFD")]) {
      const { out } = await open(answer, path, "--links");
      expect(linksIn(out)).toEqual(accounts.map((account) => linkTo(account, {})));
    }
  });

  test("says so when it can't open a file", async () => {
    expect(await open("wrong", sample)).toMatchObject({ code: 1, out: "" });
    expect((await open("", sample)).err).toContain("did not open");
    expect((await open("", "package.json")).err).toContain("not a backup");
    expect((await open("", "README.md")).err).toContain("not a backup");
    expect((await open("")).err).toContain("Use:");
  });
});
