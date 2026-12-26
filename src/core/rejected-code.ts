import type { Account } from "./account";
import { encodeBase32 } from "./base32";
import { type Bytes, fromBase64, toBase64, utf8 } from "./bytes";
import { InvalidInputError } from "./invalid-input";
import { hotp, nextCodeAt, type OtpDigits, type OtpHash, timeStep } from "./otp";

/** A code from another app that the site accepts, and when it was typed here. */
export interface TypedCode {
  code: string;
  /** Milliseconds since 1970, by this computer's clock. */
  at: number;
}

export interface CodeChanges {
  hash?: OtpHash;
  digits?: OtpDigits;
  periodSeconds?: number;
}

export type Explanation =
  /** This account shows the same code, so its settings are not the cause. */
  | { kind: "right" }
  /** No known setting gives this code. */
  | { kind: "nothing" }
  /** Each code can be explained, but not both in one way. One may have been mistyped. */
  | { kind: "disagree" }
  | {
      kind: "differs";
      /** False after one code, because it can fit by chance. */
      isSure: boolean;
      /** What this account would need. Empty if only the clock differs. */
      changes: CodeChanges;
      /** The site uses the letters of the secret as they are, instead of decoding them. */
      readsAsText: boolean;
      /** How far this computer's clock is behind the other one. Negative if it is ahead. */
      clockSeconds: number;
    };

const HASHES: OtpHash[] = ["SHA-1", "SHA-256", "SHA-512"];
const PERIODS = [15, 30, 60, 90];
/** How far the two clocks may be apart. */
const FURTHEST = 10 * 60;
/** One step more or less is no difference of the clocks, because typing takes time too. */
const USUAL = 1;

interface Way {
  hash: OtpHash;
  periodSeconds: number;
  readsAsText: boolean;
}
type Fit = Way & {
  /** Which time step the code belongs to, and how far that is from the one at typing. */
  step: number;
  offset: number;
};

const textSecret = (secret: string) => utf8(encodeBase32(fromBase64(secret)));

/** Tries other settings and clocks until the codes fit. Only for time-based accounts. */
export async function explainCodes(account: Account, typed: TypedCode[]): Promise<Explanation> {
  const { secret, hash, digits, periodSeconds } = account;
  const [first, second] = typed;
  if (periodSeconds === undefined || !first)
    throw new InvalidInputError("Only for time-based accounts");
  const secrets = { decoded: fromBase64(secret), text: textSecret(secret) };
  const periods = [...new Set([periodSeconds, ...PERIODS])];
  const all: Way[] = [false, true].flatMap((readsAsText) =>
    HASHES.flatMap((each) =>
      periods.map((period) => ({ hash: each, periodSeconds: period, readsAsText })),
    ),
  );
  const fitting = async (ways: Way[], code: TypedCode) =>
    (
      await Promise.all(
        ways.map((way) => fitsOf(way.readsAsText ? secrets.text : secrets.decoded, way, code)),
      )
    ).flat();

  const isOwn = (way: Way) =>
    way.hash === hash && way.periodSeconds === periodSeconds && !way.readsAsText;
  const own = all.filter(isOwn);
  const isRight = async (code: TypedCode) =>
    code.code.length === digits &&
    (await fitting(own, code)).some(({ offset }) => Math.abs(offset) <= USUAL);
  if ((await Promise.all(typed.map(isRight))).every(Boolean)) return { kind: "right" };

  const fits = await fitting(all, first);
  if (fits.length === 0) return { kind: "nothing" };
  let pairs: Fit[][] = fits.map((fit) => [fit]);
  if (second) {
    if (second.code.length !== first.code.length) return { kind: "disagree" };
    const later = await fitting(fits, second);
    pairs = fits.flatMap((fit) =>
      later
        .filter(
          (other) =>
            isSameWay(fit, other) &&
            other.step > fit.step &&
            Math.abs(other.offset - fit.offset) <= USUAL,
        )
        .map((other) => [fit, other]),
    );
    if (pairs.length === 0) return { kind: "disagree" };
  }

  // The simplest explanation: the fewest differences, then the smallest one of the clock.
  const changesOf = (way: Way): CodeChanges => ({
    ...(way.hash === hash ? {} : { hash: way.hash }),
    ...(first.code.length === digits ? {} : { digits: first.code.length as OtpDigits }),
    ...(way.periodSeconds === periodSeconds ? {} : { periodSeconds: way.periodSeconds }),
  });
  const cost = ([fit]: Fit[]) => {
    const { readsAsText, offset } = fit as Fit;
    const changes = Object.keys(changesOf(fit as Fit)).length + Number(readsAsText);
    return changes * 1000 + Math.abs(offset);
  };
  const best = pairs.toSorted((a, b) => cost(a) - cost(b))[0] as Fit[];
  const way = best[0] as Fit;
  return {
    kind: "differs",
    isSure: second !== undefined,
    changes: changesOf(way),
    readsAsText: way.readsAsText,
    clockSeconds: clockOf(best, typed),
  };
}

/** The account as the site has it. Undefined if there is nothing to change. */
export function asExplained(account: Account, explanation: Explanation): Account | undefined {
  if (explanation.kind !== "differs" || !explanation.isSure) return undefined;
  const { changes, readsAsText } = explanation;
  if (Object.keys(changes).length === 0 && !readsAsText) return undefined;
  const secret = readsAsText ? toBase64(textSecret(account.secret)) : account.secret;
  return { ...account, ...changes, secret };
}

const isSameWay = (a: Way, b: Way) =>
  a.hash === b.hash && a.periodSeconds === b.periodSeconds && a.readsAsText === b.readsAsText;

async function fitsOf(secret: Bytes, way: Way, { code, at }: TypedCode): Promise<Fit[]> {
  const { hash, periodSeconds, readsAsText } = way;
  const settings = { secret, hash, digits: code.length as OtpDigits };
  const now = timeStep(periodSeconds, at);
  const furthest = Math.max(USUAL, Math.floor(FURTHEST / periodSeconds));
  const offsets = Array.from({ length: 2 * furthest + 1 }, (_, index) => index - furthest);
  const found = await Promise.all(
    offsets
      .filter((offset) => now + offset >= 0)
      .map(async (offset) => ({ offset, code: await hotp(settings, now + offset) })),
  );
  return found
    .filter((each) => each.code === code)
    .map(({ offset }) => ({ hash, periodSeconds, readsAsText, offset, step: now + offset }));
}

/** Every code narrows down where the other clock stood. The middle is the best guess. */
function clockOf(fits: Fit[], typed: TypedCode[]): number {
  if (fits.some(({ offset }) => Math.abs(offset) <= USUAL)) return 0;
  const ranges = fits.map(({ periodSeconds, step }, index) => {
    const { at } = typed[index] as TypedCode;
    const end = nextCodeAt(periodSeconds, step * periodSeconds * 1000);
    return { from: end - periodSeconds * 1000 - at, to: end - at };
  });
  const from = Math.max(...ranges.map((range) => range.from));
  const to = Math.min(...ranges.map((range) => range.to));
  return Math.round((from + to) / 2000);
}
