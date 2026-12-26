#!/usr/bin/env node
/**
 * Opens a backup of 2FA Chest without the extension, and shows its accounts.
 *
 *   node scripts/open-backup.mjs <file>           names and codes
 *   node scripts/open-backup.mjs <file> --links   setup links, which other apps can take
 *
 * It asks for the backup's passphrase or the recovery key. Nothing is saved or sent. It was
 * written from docs/backup-format.md and shares no code with the extension on purpose, so that a
 * mistake in one of them is noticed by the tests.
 */
import { createDecipheriv, createHash, createHmac, hkdfSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { argon2id } from "@noble/hashes/argon2.js";

const bytes = (base64) => Buffer.from(base64, "base64");
const hkdf = (key, salt, info) => Buffer.from(hkdfSync("sha256", key, salt, info, 32));

function decrypt(key, nonce, sealed, about) {
  const data = bytes(sealed);
  const decipher = createDecipheriv("aes-256-gcm", key, bytes(nonce), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(JSON.stringify(about)));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]);
}

/** The 20 bytes of a recovery key, or undefined if the text is not one. */
function readRecoveryKey(text) {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const typed = text
    .toUpperCase()
    .replace(/[\s\p{Dash}]/gu, "")
    .replaceAll("O", "0")
    .replace(/[IL]/g, "1");
  const values = [...typed].map((character) => alphabet.indexOf(character));
  if (values.length !== 36 || values.includes(-1)) return undefined;
  const bits = (numbers) => numbers.map((value) => value.toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(
    bits(values.slice(0, 32))
      .match(/.{8}/g)
      .map((byte) => parseInt(byte, 2)),
  );
  // The last four characters show typing mistakes.
  const hash = createHash("sha256").update("2fa-chest-recovery-key-check").update(key).digest();
  const expected = [...hash.subarray(0, 3)].map((byte) => byte.toString(2).padStart(8, "0"));
  return expected.join("").startsWith(bits(values.slice(32))) ? key : undefined;
}

function keyOf(lock, answer) {
  if (lock.type === "argon2id") {
    const { memoryKiB: m, passes: t, lanes: p, salt } = lock;
    const isUsual = m >= 19_456 && m <= 262_144 && t >= 2 && t <= 10 && p >= 1 && p <= 4;
    if (!isUsual) return undefined;
    const key = argon2id(answer.normalize("NFC"), bytes(salt), { m, t, p, dkLen: 32 });
    return { key, about: ["2fa-chest-backup-lock", 1, "argon2id", m, t, p, salt] };
  }
  const recoveryKey = lock.type === "recovery-key" ? readRecoveryKey(answer) : undefined;
  if (!recoveryKey) return undefined;
  const forBackups = hkdf(recoveryKey, "", "2fa-chest-backup-key-1");
  const key = hkdf(forBackups, bytes(lock.salt), "2fa-chest-backup-lock-1");
  return { key, about: ["2fa-chest-backup-lock", 1, "recovery-key", lock.salt] };
}

function openBackup(file, answer) {
  const {
    payload: { data, ...payload },
    ...rest
  } = file;
  // The recovery key comes first, because it is much faster to try.
  for (const lock of file.locks.toReversed()) {
    const found = keyOf(lock, answer);
    if (!found) continue;
    try {
      const fileKey = decrypt(found.key, lock.nonce, lock.lockedKey, found.about);
      return JSON.parse(decrypt(fileKey, payload.nonce, data, { ...rest, payload }).toString());
    } catch {
      // The wrong key for this lock.
    }
  }
  return undefined;
}

function codeOf({ secret, hash, digits }, counter) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const name = hash.replace("-", "").toLowerCase();
  const mac = createHmac(name, bytes(secret)).update(message).digest();
  const number = mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, "0");
}

function linkOf({ type, issuer, name, secret, hash, digits, periodSeconds }, counter) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...bytes(secret)].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  const base32 = (bits.match(/.{1,5}/g) ?? [])
    .map((five) => alphabet[parseInt(five.padEnd(5, "0"), 2)])
    .join("");
  const label = [issuer, name].filter(Boolean).map(encodeURIComponent).join(":");
  const settings = [
    `secret=${base32}`,
    ...(issuer ? [`issuer=${encodeURIComponent(issuer)}`] : []),
    `algorithm=${hash.replace("-", "")}`,
    `digits=${digits}`,
    type === "hotp" ? `counter=${counter}` : `period=${periodSeconds}`,
  ];
  return `otpauth://${type}/${label}?${settings.join("&")}`;
}

/** Asks without showing what is typed. */
function ask(question) {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const { stdin } = process;
  const lines = createInterface({ input: stdin, output: silent, terminal: stdin.isTTY === true });
  process.stderr.write(question);
  return new Promise((resolve) => {
    let answer = "";
    lines.once("line", (line) => {
      answer = line;
      lines.close();
    });
    lines.once("close", () => {
      process.stderr.write("\n");
      resolve(answer);
    });
  });
}

function stop(problem) {
  console.error(problem);
  process.exit(1);
}

const [path, option] = process.argv.slice(2);
if (!path || (option !== undefined && option !== "--links")) {
  stop("Use: node scripts/open-backup.mjs <file> [--links]");
}
let file;
try {
  file = JSON.parse(await readFile(path, "utf8"));
} catch {
  stop("This file can't be read, or is not a backup of 2FA Chest.");
}
if (file?.format !== "2fa-chest-backup") stop("This is not a backup of 2FA Chest.");
if (file.version !== 1) stop("This backup is of a later version than this script.");

const content = openBackup(file, await ask("Passphrase of the backup, or recovery key: "));
if (!content) stop("It did not open. The passphrase is wrong, or the file was changed.");

const { spaces, accounts, counters } = content;
console.error(`Backup of ${file.createdAt}, ${accounts.length} accounts`);
if (option) console.error("Anyone who sees these links can make your codes.");
for (const space of spaces) {
  console.log(`\n${space.name}`);
  for (const account of accounts.filter(({ spaceId }) => spaceId === space.id)) {
    const { id, type, periodSeconds } = account;
    const counter =
      type === "hotp" ? (counters[id] ?? 0) : Math.floor(Date.now() / 1000 / periodSeconds);
    const label = [account.issuer, account.name].filter(Boolean).join(", ");
    console.log(`  ${option ? linkOf(account, counter) : `${codeOf(account, counter)}  ${label}`}`);
  }
}
