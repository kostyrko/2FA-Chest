/**
 * Turns the coded parts of a host name back into letters, as `xn--gthub-n2e` into `gіthub`.
 * Browsers can do this but offer no way to ask for it. The steps are those of RFC 3492.
 * A part that makes no sense stays as it is.
 */
export const readableHost = (host: string) =>
  host
    .split(".")
    .map((part) => (part.startsWith("xn--") ? (decode(part.slice(4)) ?? part) : part))
    .join(".");

const BASE = 36;
const FIRST_THRESHOLD = 1;
const LAST_THRESHOLD = 26;

function decode(coded: string): string | undefined {
  const end = coded.lastIndexOf("-");
  const letters = [...coded.slice(0, Math.max(end, 0))].map((each) => each.codePointAt(0) ?? 0);
  let codePoint = 128;
  let place = 0;
  let bias = 72;
  let at = end + 1;
  let isFirst = true;
  while (at < coded.length) {
    const before = place;
    let weight = 1;
    for (let k = BASE; ; k += BASE) {
      const digit = Number.parseInt(coded[at++] ?? "", BASE);
      if (Number.isNaN(digit)) return undefined;
      // Letters stand for 0 to 25 here, and digits for 26 to 35.
      place += (digit < 10 ? digit + 26 : digit - 10) * weight;
      const threshold = Math.min(Math.max(k - bias, FIRST_THRESHOLD), LAST_THRESHOLD);
      if ((digit < 10 ? digit + 26 : digit - 10) < threshold) break;
      weight *= BASE - threshold;
    }
    const count = letters.length + 1;
    bias = adapt(place - before, count, isFirst);
    isFirst = false;
    codePoint += Math.floor(place / count);
    place %= count;
    if (codePoint > 0x10ffff) return undefined;
    letters.splice(place++, 0, codePoint);
  }
  return String.fromCodePoint(...letters);
}

function adapt(change: number, count: number, isFirst: boolean): number {
  let delta = Math.floor(change / (isFirst ? 700 : 2));
  delta += Math.floor(delta / count);
  let k = 0;
  while (delta > ((BASE - FIRST_THRESHOLD) * LAST_THRESHOLD) / 2) {
    delta = Math.floor(delta / (BASE - FIRST_THRESHOLD));
    k += BASE;
  }
  return k + Math.floor(((BASE - FIRST_THRESHOLD + 1) * delta) / (delta + 38));
}
