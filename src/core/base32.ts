import type { Bytes } from "./bytes";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/**
 * Reads a secret as sites show it: spaces, hyphens, lower case and missing padding are fine.
 * Returns undefined if it is not base32, or if its length shows that characters are missing.
 */
export function decodeBase32(text: string): Bytes | undefined {
  const characters = text.replace(/[\s-]/g, "").replace(/=+$/, "").toUpperCase();
  if (characters === "" || [1, 3, 6].includes(characters.length % 8)) return undefined;
  const bytes = new Uint8Array(Math.floor((characters.length * 5) / 8));
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const character of characters) {
    const value = ALPHABET.indexOf(character);
    if (value < 0) return undefined;
    buffer = ((buffer << 5) | value) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[index++] = buffer >> bits;
    }
  }
  return bytes;
}
