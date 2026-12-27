import { type Account, checkLabels, type Labels } from "./account";
import { type CaseName, isCase } from "./code-tests";
import { InvalidInputError } from "./invalid-input";
import { originOf } from "./sites";

/** One use of a code. The code itself is never here, nor anything it could be made from. */
export interface Use extends Labels {
  id: string;
  at: string;
  accountId: string;
  /** As they were then, so that an entry still makes sense when the account is gone. */
  issuer: string;
  name: string;
  space: string;
  action: "filled" | "copied";
  /** The website that was open, or null if there was none. */
  site: string | null;
  /** Which code test it was part of. */
  test?: CaseName;
  /** What the user says happened. Nobody else can know. */
  outcome?: Outcome;
}

export type Outcome = "signed-in" | "rejected";

export interface History {
  format: 1;
  isOn: boolean;
  /** Oldest first. */
  uses: Use[];
}

export interface UseRequest {
  /** The account. */
  id: string;
  action: Use["action"];
  site: string | null;
  test?: CaseName;
}

/** Nothing is recorded until the user has asked for it. */
export const NO_HISTORY: History = { format: 1, isOn: false, uses: [] };

const DAY = 24 * 60 * 60_000;
export const KEPT_DAYS = 90;
/** Everything is encrypted again with each use, so the list can't grow for ever. */
export const MOST_USES = 2000;
/** A double click is one use. */
const SAME_USE = 5_000;

/** Leaves out what is too old, also if the clock was wrong when it was recorded. */
export function withoutOld(history: History, now: number): History {
  const isKept = ({ at }: Use) => Math.abs(now - Date.parse(at)) < KEPT_DAYS * DAY;
  const uses = history.uses.filter(isKept).slice(-MOST_USES);
  return uses.length === history.uses.length ? history : { ...history, uses };
}

/** Returns the history as it was if there is nothing to record. */
export function addUse(
  history: History,
  { action, site, test }: Omit<UseRequest, "id">,
  account: Account,
  space: string,
  now: number,
  newId: () => string,
): History {
  if (action !== "filled" && action !== "copied") throw new InvalidInputError("Unknown action");
  if (site !== null && originOf(site) !== site) throw new InvalidInputError("Invalid site");
  if (test !== undefined && !isCase(test)) throw new InvalidInputError("Unknown test");
  if (!history.isOn) return history;
  const last = history.uses.at(-1);
  const isSame =
    last?.accountId === account.id &&
    last.action === action &&
    last.test === test &&
    last.site === site &&
    Math.abs(now - Date.parse(last.at)) < SAME_USE;
  if (isSame) return history;
  const use: Use = {
    ...{ id: newId(), at: new Date(now).toISOString(), accountId: account.id },
    ...{ issuer: account.issuer, name: account.name, space, ...checkLabels(account) },
    ...{ action, site, ...(test ? { test } : {}) },
  };
  return withoutOld({ ...history, uses: [...history.uses, use] }, now);
}

export function setOutcome(history: History, id: string, outcome: Outcome | null): History {
  if (outcome !== null && outcome !== "signed-in" && outcome !== "rejected") {
    throw new InvalidInputError("Unknown outcome");
  }
  const uses = history.uses.map((use) => {
    if (use.id !== id) return use;
    const { outcome: _, ...others } = use;
    return outcome === null ? others : { ...others, outcome };
  });
  return { ...history, uses };
}

const COLUMNS = {
  Time: ({ at }) => at,
  Site: ({ site }) => site ?? "",
  Action: ({ action }) => action,
  Test: ({ test }) => test ?? "",
  Outcome: ({ outcome }) => outcome ?? "",
  "Site or company": ({ issuer }) => issuer,
  "Account name": ({ name }) => name,
  Space: ({ space }) => space,
  Environment: ({ environment }) => environment ?? "",
  Role: ({ role }) => role ?? "",
} satisfies Record<string, (use: Use) => string>;

/** For a spreadsheet. The names come from QR codes, so a cell must not become a formula. */
export function toCsv(uses: Use[]): string {
  const cell = (value: string) => {
    const safe = /^[\s]*[=+\-@]|^[\t\r\n]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const rows = uses.map((use) => Object.values(COLUMNS).map((read) => read(use)));
  return [Object.keys(COLUMNS), ...rows].map((row) => `${row.map(cell).join(",")}\r\n`).join("");
}
