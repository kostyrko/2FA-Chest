import type { Bytes } from "./bytes";

export type OtpHash = "SHA-1" | "SHA-256" | "SHA-512";
/** By time (RFC 6238) or by counter (RFC 4226), as named in setup links. */
export type OtpType = "totp" | "hotp";
export type OtpDigits = 6 | 7 | 8;

export interface CodeSettings {
  secret: Bytes;
  hash: OtpHash;
  digits: OtpDigits;
}

export interface TotpSettings extends CodeSettings {
  periodSeconds: number;
}

/** A counter-based code, as defined in RFC 4226. */
export async function hotp(settings: CodeSettings, counter: number): Promise<string> {
  const { secret, hash, digits } = settings;
  if (secret.length === 0) throw new RangeError("The secret is empty");
  if (![6, 7, 8].includes(digits)) throw new RangeError("A code has 6, 7 or 8 digits");
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new RangeError("The counter must be a whole number from 0");
  }

  const message = new DataView(new ArrayBuffer(8));
  message.setBigUint64(0, BigInt(counter));
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash }, false, ["sign"]);
  const mac = new DataView(await crypto.subtle.sign("HMAC", key, message));

  const offset = mac.getUint8(mac.byteLength - 1) & 0x0f;
  const number = mac.getUint32(offset) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, "0");
}

/** The number of whole periods since 1970, which is the counter of a time-based code. */
export function timeStep(periodSeconds: number, atMilliseconds: number): number {
  if (!Number.isSafeInteger(periodSeconds) || periodSeconds < 1) {
    throw new RangeError("The period must be a whole number of seconds");
  }
  return Math.floor(atMilliseconds / 1000 / periodSeconds);
}

/** A time-based code, as defined in RFC 6238. */
export function totp(settings: TotpSettings, atMilliseconds: number): Promise<string> {
  return hotp(settings, timeStep(settings.periodSeconds, atMilliseconds));
}

/** When the code shown at this moment is replaced by the next one. */
export function nextCodeAt(periodSeconds: number, atMilliseconds: number): number {
  return (timeStep(periodSeconds, atMilliseconds) + 1) * periodSeconds * 1000;
}
