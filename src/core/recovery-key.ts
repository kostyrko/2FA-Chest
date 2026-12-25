import { type Bytes, randomBytes, utf8 } from "./bytes";

/** 160 random bits: far beyond guessing, also for a quantum computer, and still short to type. */
export const RECOVERY_KEY_BYTES = 20;
const KEY_CHARACTERS = (RECOVERY_KEY_BYTES * 8) / 5;
/** Four more characters show typing mistakes. They hold no part of the key. */
const CHECK_CHARACTERS = 4;

/** Without I, L, O and U, so that handwriting is not misread. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A new random key in groups of four, such as "7K2M-…". */
export const newRecoveryKey = (): Promise<string> =>
  writeRecoveryKey(randomBytes(RECOVERY_KEY_BYTES));

export async function writeRecoveryKey(key: Bytes): Promise<string> {
  const characters = encode(key) + (await check(key));
  return (characters.match(/.{4}/g) as string[]).join("-");
}

/** Reads a typed key. Returns undefined if it cannot be right, which means a typing mistake. */
export async function readRecoveryKey(text: string): Promise<Bytes | undefined> {
  const characters = text
    .toUpperCase()
    .replace(/[\s\p{Dash}]/gu, "")
    .replaceAll("O", "0")
    .replace(/[IL]/g, "1");
  if (characters.length !== KEY_CHARACTERS + CHECK_CHARACTERS) return undefined;
  const key = new Uint8Array(RECOVERY_KEY_BYTES);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const character of characters.slice(0, KEY_CHARACTERS)) {
    const value = ALPHABET.indexOf(character);
    if (value < 0) return undefined;
    buffer = ((buffer << 5) | value) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      key[index++] = buffer >> bits;
    }
  }
  return (await check(key)) === characters.slice(KEY_CHARACTERS) ? key : undefined;
}

function encode(bytes: Uint8Array): string {
  let text = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0x1fff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += ALPHABET[(buffer >> bits) & 31];
    }
  }
  return text;
}

async function check(key: Bytes): Promise<string> {
  const context = utf8("2fa-chest-recovery-key-check");
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array([...context, ...key]));
  return encode(new Uint8Array(hash)).slice(0, CHECK_CHARACTERS);
}
