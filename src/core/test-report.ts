import { type Answer, CASES, type CaseName, type Outcome } from "./code-tests";
import type { OtpDigits, OtpHash } from "./otp";

export interface ReportRow {
  test: string;
  /** When the code was used, or answered for if it was typed by hand. ISO 8601 in UTC. */
  time: string;
  expected: string;
  observed: Answer | "inconclusive" | "not tested";
  verdict: string;
  note?: string;
}

export interface Report {
  tool: "2FA Chest";
  about: string;
  settings: { algorithm: OtpHash; digits: OtpDigits; periodSeconds: number };
  results: ReportRow[];
}

interface Result {
  usedAt: number | null;
  outcome: (Outcome & { at: number }) | null;
  note: string;
}

/**
 * Everything that may leave 2FA Chest in a report. It takes over single values instead of leaving
 * some out, so that a code, a name or an address added to the vault later can't slip in.
 */
export function newReport(
  account: { hash: OtpHash; digits: OtpDigits; periodSeconds: number },
  cases: Partial<Record<CaseName, Result>>,
  words: {
    about: string;
    cases: Record<CaseName, { title: string; expected: string }>;
    explained: (outcome: Outcome) => string;
  },
  withNotes: boolean,
): Report {
  const { hash, digits, periodSeconds } = account;
  return {
    tool: "2FA Chest",
    about: words.about,
    settings: { algorithm: hash, digits, periodSeconds },
    results: CASES.map((name) => {
      const { title, expected } = words.cases[name];
      const { usedAt = null, outcome = null, note = "" } = cases[name] ?? {};
      return {
        test: title,
        time: outcome ? new Date(usedAt ?? outcome.at).toISOString() : "",
        expected,
        observed: outcome?.observed ?? "not tested",
        verdict: outcome ? words.explained(outcome) : "",
        ...(withNotes && note !== "" ? { note } : {}),
      };
    }),
  };
}

const secondsOnly = (time: string) => time.replace("T", " ").replace(/\.\d+Z$/, " UTC");

export function reportText({ about, settings, results }: Report): string {
  const { algorithm, digits, periodSeconds } = settings;
  const parts = results.map(({ test, time, expected, observed, verdict, note }) =>
    [
      `${test}: ${observed}`,
      ...(time === "" ? [] : [`  Time: ${secondsOnly(time)}`]),
      `  Expected: ${expected}`,
      ...(verdict === "" ? [] : [`  Result: ${verdict}`]),
      ...(note === undefined ? [] : [`  Note: ${note}`]),
    ].join("\n"),
  );
  const codes = `Codes: ${algorithm}, ${digits} digits, ${periodSeconds} seconds`;
  return `${["2FA Chest: code tests", `${about}\n${codes}`, ...parts].join("\n\n")}\n`;
}
