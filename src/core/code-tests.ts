/**
 * Tests of how a login handles codes. The tester sends the form and says what the server did.
 * This is also the best order: many servers refuse every earlier code once they have accepted
 * one, so the expired ones come first.
 */
export const CASES = [
  "just-expired",
  "expired",
  "early",
  "far-future",
  "current",
  "reused",
  "leading-zero",
  "last-second",
] as const;
export type CaseName = (typeof CASES)[number];

export const isCase = (value: unknown): value is CaseName => CASES.includes(value as CaseName);

/** What the tester says. */
export type Answer = "accepted" | "rejected" | "skipped";

export interface Outcome {
  observed: Answer | "inconclusive";
  /** `policy` means that servers may differ here, and `look` that a closer look is worth it. */
  verdict: "expected" | "look" | "policy" | "none";
  /** Why it is inconclusive: sent too late, or after the server had accepted a later code. */
  because?: "late" | "later-code";
}

export interface Attempt {
  /** Which period the code belongs to. */
  step: number;
  code: string;
  /** When it was filled or copied last. Milliseconds since 1970. */
  usedAt?: number;
  outcome?: Outcome & { at: number };
  note?: string;
}

export interface TestRun {
  /** The case on screen, or null for the list of cases. */
  active: CaseName | null;
  attempts: Partial<Record<CaseName, Attempt>>;
  /** The latest period from which the server accepted a code. */
  accepted: { step: number; code: string } | null;
}

export const newRun = (): TestRun => ({ active: null, attempts: {}, accepted: null });

export const LONGEST_NOTE = 200;

/** How many periods before or after the present one a code is from. */
const OFFSET: Record<Exclude<CaseName, "reused">, number> = {
  "just-expired": -1,
  expired: -2,
  early: 1,
  "far-future": 10,
  current: 0,
  "leading-zero": 0,
  "last-second": 0,
};

/** Enough to fill the code and to send the form. */
const TIME_TO_SEND = 8_000;

/**
 * The period whose code suits this case. It may be one that is still to come: if too little
 * time is left, or if the server accepted a later code already and might refuse this one only
 * for that reason.
 */
export function stepFor(
  name: Exclude<CaseName, "reused">,
  { accepted }: TestRun,
  periodSeconds: number,
  now: number,
): number {
  const period = periodSeconds * 1000;
  const present = Math.floor(now / period);
  const left = (present + 1) * period - now;
  // Those stay what they are for longer than one period.
  const canWait = name !== "expired" && name !== "far-future";
  const start = canWait && left < Math.min(TIME_TO_SEND, period / 2) ? present + 1 : present;
  const step = start + OFFSET[name];
  return accepted ? Math.max(step, accepted.step + 1) : step;
}

/** The time in which a code from this period stands for the case. */
export function windowOf(
  name: CaseName,
  step: number,
  periodSeconds: number,
): { from: number; until: number | null } {
  const period = periodSeconds * 1000;
  const start = step * period;
  const end = start + period;
  switch (name) {
    case "just-expired":
      return { from: end, until: end + period };
    case "expired":
      return { from: end + period, until: null };
    case "early":
      return { from: start - period, until: start };
    case "far-future":
      return { from: 0, until: start - period };
    default:
      return { from: start, until: end };
  }
}

/** Whether the answer would mean something else if the form was sent after the window. */
export function mattersWhenSent(name: CaseName, answer: Answer): boolean {
  if (answer === "skipped" || name === "expired" || name === "last-second") return false;
  // An early code that was sent late is an ordinary one, and anything else sent late is old.
  const isAhead = name === "early" || name === "far-future";
  return answer === (isAhead ? "accepted" : "rejected");
}

const EXPECTED: Record<CaseName, Answer | null> = {
  "just-expired": null,
  expired: "rejected",
  early: null,
  "far-future": "rejected",
  current: "accepted",
  reused: "rejected",
  "leading-zero": "accepted",
  "last-second": "accepted",
};

/** `wasInTime` says whether the form was sent while the code still stood for the case. */
export function judge(
  name: CaseName,
  answer: Answer,
  { wasInTime, isAfterLater }: { wasInTime: boolean; isAfterLater: boolean },
): Outcome {
  if (answer === "skipped") return { observed: "skipped", verdict: "none" };
  if (!wasInTime && mattersWhenSent(name, answer)) {
    return { observed: "inconclusive", verdict: "none", because: "late" };
  }
  if (isAfterLater && answer === "rejected" && name !== "reused") {
    return { observed: "inconclusive", verdict: "none", because: "later-code" };
  }
  const expected = EXPECTED[name];
  if (expected === null) return { observed: answer, verdict: "policy" };
  return { observed: answer, verdict: answer === expected ? "expected" : "look" };
}

/** Records an answer, and remembers an accepted code for the test of using it again. */
export function answered(
  run: TestRun,
  name: CaseName,
  answer: Answer,
  wasInTime: boolean,
  now: number,
): TestRun {
  const attempt = run.attempts[name];
  if (!attempt) return run;
  const { step, code } = attempt;
  const isAfterLater = run.accepted !== null && run.accepted.step >= step;
  const outcome = { ...judge(name, answer, { wasInTime, isAfterLater }), at: now };
  const isLatest = answer === "accepted" && !(run.accepted && run.accepted.step > step);
  return {
    ...run,
    attempts: { ...run.attempts, [name]: { ...attempt, outcome } },
    accepted: isLatest ? { step, code } : run.accepted,
  };
}
