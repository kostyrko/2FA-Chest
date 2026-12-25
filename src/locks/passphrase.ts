import words from "./words.json";

/** Six words from a list of 7,776 give about 77 bits, or 2 × 10^23 equally likely passphrases. */
export function suggestPassphrase(count = 6): string {
  return Array.from({ length: count }, () => words[randomBelow(words.length)]).join("-");
}

/** Every number is equally likely. Taking a plain remainder would favour the low ones. */
function randomBelow(limit: number): number {
  const range = 2 ** 32;
  const usable = range - (range % limit);
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value);
  while ((value[0] as number) >= usable);
  return (value[0] as number) % limit;
}
