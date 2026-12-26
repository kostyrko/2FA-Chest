import type { NewAccount } from "./account";
import { decodeBase32, encodeBase32 } from "./base32";
import { fromBase64, toBase64 } from "./bytes";
import type { OtpDigits, OtpHash } from "./otp";

export type LinkProblem =
  | "web-address"
  | "export"
  | "unknown"
  | "type"
  | "secret"
  | "hash"
  | "digits"
  | "period"
  | "counter"
  | "other";

/** `value` is what the link asked for, so that the message can name it. */
export class LinkError extends Error {
  override name = "LinkError";
  readonly problem: LinkProblem;
  readonly value: string;
  constructor(problem: LinkProblem, value = "") {
    super(problem);
    this.problem = problem;
    this.value = value;
  }
}

const HASHES: Record<string, OtpHash> = {
  SHA1: "SHA-1",
  SHA256: "SHA-256",
  SHA512: "SHA-512",
};

/**
 * Tells what the user pasted: a setup link, or a secret alone, which still needs a name.
 * Anything else gets a message that says what it is, as far as that can be told.
 */
export function readPasted(
  pasted: string,
): { account: Omit<NewAccount, "spaceId"> } | { secret: string } {
  const text = pasted.trim();
  if (/^otpauth:/i.test(text)) return { account: readSetupLink(text) };
  if (/^otpauth-migration:/i.test(text)) throw new LinkError("export");
  if (/^https?:|^www\.|^[^\s:]+\.[a-z]{2,}([/:]|$)/i.test(text)) throw new LinkError("web-address");
  // Copying from a page easily takes the label along, as in "Secret: ABCD EFGH".
  const secret = text.replace(/^[a-z ]+:\s*/i, "");
  if (!decodeBase32(secret)) throw new LinkError("unknown");
  return { secret };
}

/**
 * Reads an `otpauth://` link. Missing settings get the usual values. A setting that is
 * given but unknown stops the import, because a guess would produce wrong codes.
 */
export function readSetupLink(link: string): Omit<NewAccount, "spaceId"> {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new LinkError("unknown");
  }
  if (url.protocol !== "otpauth:") throw new LinkError("unknown");
  const type = url.host.toLowerCase();
  if (type !== "totp" && type !== "hotp") throw new LinkError("type", type);

  const settings = new Map<string, string>();
  for (const [name, value] of url.searchParams) {
    const key = name.toLowerCase();
    if (settings.has(key) && settings.get(key) !== value) throw new LinkError("other", key);
    settings.set(key, value);
  }
  // Steam's codes are letters, although its links look like ordinary ones.
  if (settings.has("encoder")) throw new LinkError("other", "encoder");

  const secret = decodeBase32(settings.get("secret") ?? "");
  if (!secret) throw new LinkError("secret");

  const algorithm = settings.get("algorithm");
  const hash =
    algorithm === undefined ? "SHA-1" : HASHES[algorithm.toUpperCase().replaceAll("-", "")];
  if (!hash) throw new LinkError("hash", algorithm);

  const digits = wholeNumber(settings.get("digits"), 6);
  if (digits !== 6 && digits !== 7 && digits !== 8) {
    throw new LinkError("digits", settings.get("digits"));
  }
  const pace = type === "hotp" ? readCounter(settings) : readPeriod(settings);

  const [labelIssuer, name] = readLabel(url.pathname);
  return {
    type,
    issuer: settings.get("issuer")?.trim() || labelIssuer,
    name,
    secret: toBase64(secret),
    hash,
    digits: digits as OtpDigits,
    ...pace,
  };
}

/** The link that `readSetupLink` reads. All settings are spelled out, even the usual ones. */
export function makeSetupLink(account: Omit<NewAccount, "spaceId">): string {
  const { type, issuer, name, secret, hash, digits, periodSeconds, counter } = account;
  const label = (issuer ? [issuer, name] : [name]).map(encodeURIComponent).join(":");
  const settings = [
    ["secret", encodeBase32(fromBase64(secret))],
    ...(issuer ? [["issuer", issuer]] : []),
    ["algorithm", hash.replace("-", "")],
    ["digits", digits],
    type === "hotp" ? ["counter", counter] : ["period", periodSeconds],
  ];
  // Not `URLSearchParams`, because it writes a space as "+", which some apps show as it is.
  const query = settings.map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`);
  return `otpauth://${type}/${label}?${query.join("&")}`;
}

function readPeriod(settings: Map<string, string>): { periodSeconds: number } {
  const periodSeconds = wholeNumber(settings.get("period"), 30);
  if (!periodSeconds) throw new LinkError("period", settings.get("period"));
  return { periodSeconds };
}

function readCounter(settings: Map<string, string>): { counter: number } {
  const counter = wholeNumber(settings.get("counter"), 0);
  if (counter === undefined) throw new LinkError("counter", settings.get("counter"));
  return { counter };
}

function wholeNumber(text: string | undefined, usual: number): number | undefined {
  if (text === undefined) return usual;
  return /^\d{1,9}$/.test(text) ? Number(text) : undefined;
}

function readLabel(path: string): [issuer: string, name: string] {
  let label = path.replace(/^\//, "");
  try {
    label = decodeURIComponent(label);
  } catch {
    // Not percent-encoded correctly. It is only a name, so it is kept as it is.
  }
  return splitLabel(label);
}

/** A label is "Issuer:name" or only "name". */
export function splitLabel(label: string): [issuer: string, name: string] {
  const colon = label.indexOf(":");
  if (colon < 0) return ["", label.trim()];
  return [label.slice(0, colon).trim(), label.slice(colon + 1).trim()];
}
