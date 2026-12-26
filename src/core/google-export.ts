import type { NewAccount } from "./account";
import { type Bytes, toBase64 } from "./bytes";
import type { OtpDigits, OtpHash, OtpType } from "./otp";
import { LinkError, type LinkProblem, readSetupLink, splitLabel } from "./setup-link";

type Draft = Omit<NewAccount, "spaceId">;

/** One QR code of an export from Google Authenticator. Many accounts need several of them. */
export interface ExportPart {
  /** The same for all parts of one export. */
  batch: string;
  /** Counted from 0. */
  index: number;
  size: number;
  accounts: Draft[];
  /** Accounts with a setting that we don't support. */
  refused: { issuer: string; name: string; problem: LinkProblem; value: string }[];
}

export const isExport = (text: string) => /^otpauth-migration:/i.test(text.trim());

const HASHES: Record<number, OtpHash | string> = {
  // Left out if the app that made the export did not say it, as in a setup link.
  0: "SHA-1",
  1: "SHA-1",
  2: "SHA-256",
  3: "SHA-512",
  4: "MD5",
};
const DIGITS: Record<number, OtpDigits> = { 0: 6, 1: 6, 2: 8 };
const TYPES: Record<number, OtpType> = { 1: "hotp", 2: "totp" };
/** An export has no field for it, because Google Authenticator knows only this one. */
const PERIOD = 30;
const MOST_PARTS = 100;

/** The content of a setup QR code or an export QR code, whichever it is. */
export const readCode = (text: string): { account: Draft } | { part: ExportPart } =>
  isExport(text) ? { part: readExport(text) } : { account: readSetupLink(text) };

export function readExport(link: string): ExportPart {
  const fields = readFields(dataOf(link));
  const number = (id: number) => Number(numberIn(fields, id));
  const size = Math.max(1, number(3));
  const index = number(4);
  const entries = fields.filter(({ id }) => id === 1);
  if (size > MOST_PARTS || index >= size || entries.length === 0) throw new LinkError("export");
  const part: ExportPart = {
    ...{ batch: String(numberIn(fields, 5)), index, size },
    ...{ accounts: [], refused: [] },
  };
  for (const { value } of entries) {
    if (!(value instanceof Uint8Array)) throw new LinkError("export");
    const { issuer, name, read } = readAccount(value);
    try {
      part.accounts.push({ issuer, name, ...read() });
    } catch (error) {
      if (!(error instanceof LinkError)) throw error;
      part.refused.push({ issuer, name, problem: error.problem, value: error.value });
    }
  }
  return part;
}

function readAccount(bytes: Bytes) {
  const fields = readFields(bytes);
  const bytesIn = (id: number) => {
    const value = last(fields, id);
    return value instanceof Uint8Array ? value : new Uint8Array();
  };
  const textIn = (id: number) => new TextDecoder().decode(bytesIn(id)).trim();
  const label = textIn(2);
  const [labelIssuer, labelName] = splitLabel(label);
  const issuer = textIn(3) || labelIssuer;
  // The name often repeats the issuer in front, as in "Example:me".
  const name = issuer === labelIssuer ? labelName : label;
  const read = (): Omit<Draft, "issuer" | "name"> => {
    const [algorithm, digitCount, kind] = [4, 5, 6].map((id) => Number(numberIn(fields, id)));
    const type = TYPES[kind as number];
    if (!type) throw new LinkError("type", String(kind));
    const hash = HASHES[algorithm as number] ?? String(algorithm);
    if (!isHash(hash)) throw new LinkError("hash", hash);
    const digits = DIGITS[digitCount as number];
    if (!digits) throw new LinkError("digits", `code ${digitCount}`);
    const secret = bytesIn(1);
    if (secret.length === 0) throw new LinkError("secret");
    const settings = { type, secret: toBase64(secret), hash, digits };
    if (type === "totp") return { ...settings, periodSeconds: PERIOD };
    const counter = Number(numberIn(fields, 7));
    if (!Number.isSafeInteger(counter)) throw new LinkError("counter", String(counter));
    return { ...settings, counter };
  };
  return { issuer, name, read };
}

const isHash = (hash: string): hash is OtpHash => /^SHA-(1|256|512)$/.test(hash);

function dataOf(link: string): Bytes {
  try {
    const url = new URL(link.trim());
    // A "+" that was not escaped arrives as a space.
    const data = url.searchParams.get("data")?.replaceAll(" ", "+") ?? "";
    const standard = data.replaceAll("-", "+").replaceAll("_", "/");
    return Uint8Array.from(atob(standard), (character) => character.charCodeAt(0));
  } catch {
    throw new LinkError("export");
  }
}

interface Field {
  id: number;
  value: bigint | Bytes;
}

const last = (fields: Field[], id: number) => fields.findLast((field) => field.id === id)?.value;

function numberIn(fields: Field[], id: number): bigint {
  const value = last(fields, id) ?? 0n;
  if (typeof value !== "bigint") throw new LinkError("export");
  return value;
}

/** Reads one message of the Protocol Buffers format, which has numbered fields. */
function readFields(bytes: Bytes): Field[] {
  const fields: Field[] = [];
  let at = 0;
  const varint = (): bigint => {
    let value = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      const byte = bytes[at++];
      if (byte === undefined) throw new LinkError("export");
      value |= BigInt(byte & 0x7f) << shift;
      if (byte < 0x80) return value;
    }
    throw new LinkError("export");
  };
  while (at < bytes.length) {
    const tag = Number(varint());
    const id = Math.floor(tag / 8);
    const kind = tag % 8;
    if (kind === 0) fields.push({ id, value: varint() });
    else if (kind === 1 || kind === 5) at += kind === 1 ? 8 : 4;
    else if (kind === 2) {
      const length = Number(varint());
      fields.push({ id, value: bytes.slice(at, at + length) });
      at += length;
    } else throw new LinkError("export");
    if (at > bytes.length) throw new LinkError("export");
  }
  return fields;
}
