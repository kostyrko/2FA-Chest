import { readableHost } from "./punycode";
import { type RegisteredName, registeredName } from "./sites";

export interface LookAlike {
  /**
   * `imitates` is a warning. `related` only has the same name with another ending or an
   * addition, as many real sites do, so it is no more than a hint.
   */
  kind: "imitates" | "related";
  /** The allowed site that the page looks like. */
  saved: string;
}

/**
 * Letters of other alphabets that look like a Latin one, and the Latin ones that Unicode does
 * not take apart into a letter and a mark. The most common ones only: a full list has
 * thousands, and the names of most sites can't contain them.
 */
const LATIN: Record<string, string> = Object.fromEntries(
  Object.entries({
    a: "аɑα",
    b: "ЬьƄɓ",
    c: "сϲ",
    d: "ԁđɗ",
    e: "еєҽ",
    g: "ɡցǥ",
    h: "һհħ",
    i: "іıιɩ",
    j: "јϳ",
    k: "кκĸ",
    l: "ӏłǀ",
    m: "м",
    n: "пոηռ",
    o: "оοօσø",
    p: "рρ",
    q: "ԛզ",
    r: "гᴦ",
    s: "ѕ",
    t: "тτŧ",
    u: "υսц",
    v: "ѵν",
    w: "ԝωшա",
    x: "хχ",
    y: "уүγ",
    z: "ᴢ",
  }).flatMap(([latin, others]) => [...others].map((other) => [other, latin])),
);

const inLatin = (name: string) =>
  [...name.normalize("NFKD").replace(/\p{Mark}/gu, "")]
    .map((letter) => LATIN[letter] ?? letter)
    .join("");

/** What a quick look sees. The same for two names that are easily taken for each other. */
const looksLike = (name: string) =>
  inLatin(name)
    .replaceAll("0", "o")
    .replaceAll("1", "l")
    .replaceAll("rn", "m")
    .replaceAll("vv", "w");

/**
 * Compares the open page with every site that the user has allowed. It does not look at the
 * page itself, and an address that imitates nothing in the vault is not noticed.
 */
export function findLookAlike(page: string, allowed: string[]): LookAlike | null {
  const open = registeredName(page);
  // Localhost and numbers are everyday addresses for developers.
  if (!open) return null;
  const known = allowed.flatMap((saved) => {
    const registered = registeredName(saved);
    return registered ? [{ saved, ...registered }] : [];
  });
  // Whoever owns one address of a registered name owns the others too.
  if (known.some(({ whole }) => whole === open.whole)) return null;

  const { hostname } = new URL(page);
  const imitated = known.find(
    // As in github.com.example.net, where only the end says who owns it.
    (each) => `.${hostname}`.includes(`.${each.whole}.`) || isImitation(open, each),
  );
  if (imitated) return { kind: "imitates", saved: imitated.saved };
  const related = known.find(
    ({ name }) =>
      name === open.name || (name.length >= SHORTEST && open.name.split("-").includes(name)),
  );
  return related ? { kind: "related", saved: related.saved } : null;
}

/** In shorter names, one other letter usually makes just another name. */
const SHORTEST = 5;

function isImitation(open: RegisteredName, known: RegisteredName): boolean {
  const [a, b] = [readableHost(open.name), readableHost(known.name)];
  // The same name with another ending is common, as in shop.com and shop.de.
  if (a === b) return false;
  if (looksLike(a) === looksLike(b)) return true;
  if (isNumbering(open, known)) return false;
  const [c, d] = [inLatin(a), inLatin(b)];
  const length = Math.min(c.length, d.length);
  if (length < SHORTEST) return false;
  return distance(c, d) <= (length < 8 ? 1 : 2);
}

/** Test systems are often counted, as in staging-1 and staging-2. */
function isNumbering(open: RegisteredName, known: RegisteredName): boolean {
  if (open.name.replace(/\d+/g, "") !== known.name.replace(/\d+/g, "")) return false;
  const areBothCounted = /\d/.test(open.name) && /\d/.test(known.name);
  return areBothCounted || (open.service !== null && open.service === known.service);
}

/** How many letters to change, add, leave out or swap to get from one name to the other. */
function distance(a: string, b: string): number {
  const [from, to] = [[...a], [...b]];
  let beforeLast: number[] = [];
  let last = to.concat("").map((_, index) => index);
  for (let i = 1; i <= from.length; i++) {
    const row = [i];
    for (let j = 1; j <= to.length; j++) {
      const isSame = from[i - 1] === to[j - 1];
      const isSwapped = i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1];
      row[j] = Math.min(
        (last[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (last[j - 1] as number) + (isSame ? 0 : 1),
        isSwapped ? (beforeLast[j - 2] as number) + 1 : Number.POSITIVE_INFINITY,
      );
    }
    beforeLast = last;
    last = row;
  }
  return last[to.length] as number;
}

/** Splits a host where it starts and stops to differ from another one, to mark that part. */
export function differingPart(host: string, other: string): [string, string, string] {
  const [a, b] = [[...host], [...other]];
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a[start] === b[start]) start++;
  let end = 0;
  while (end < most - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const stop = a.length - end;
  return [a.slice(0, start).join(""), a.slice(start, stop).join(""), a.slice(stop).join("")];
}

const ALPHABETS = ["Cyrillic", "Greek", "Armenian"] as const;
export type Alphabet = (typeof ALPHABETS)[number];

/** The letters that can't be told apart by looking, and where they come from. */
export function foreignLetters(host: string): { letter: string; alphabet: Alphabet }[] {
  return [...new Set(readableHost(host))].flatMap((letter) => {
    if (LATIN[letter] === undefined) return [];
    const alphabet = ALPHABETS.find((each) => new RegExp(`\\p{Script=${each}}`, "u").test(letter));
    return alphabet ? [{ letter, alphabet }] : [];
  });
}
