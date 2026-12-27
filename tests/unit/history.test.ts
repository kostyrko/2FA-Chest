import { expect, it } from "vitest";
import type { Account } from "../../src/core/account";
import {
  addUse,
  type History,
  MOST_USES,
  NO_HISTORY,
  setOutcome,
  toCsv,
  type Use,
  withoutOld,
} from "../../src/core/history";
import { newAccount } from "../support/vault";

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2026-12-26T12:00:00Z");
const account: Account = {
  ...{ ...newAccount("work"), type: "totp", id: "a" },
  ...{ sites: [], pinned: false, order: 1, createdAt: "2026-12-26T10:00:00Z", role: "Buyer" },
};
const site = "https://shop.example";
const filled = { action: "filled", site } as const;
const on: History = { ...NO_HISTORY, isOn: true };
let ids = 0;
const add = (history: History, use: { action: Use["action"]; site: string | null }, at = NOW) =>
  addUse(history, use, account, "Work", at, () => `use-${++ids}`);

it("records names and the site, and never the secret", () => {
  const { uses } = add(on, filled);
  expect(uses).toEqual([
    {
      ...{ id: `use-${ids}`, at: "2026-12-26T12:00:00.000Z", accountId: "a", space: "Work" },
      ...{ issuer: "Zebra Bank", name: "tester-one", role: "Buyer", action: "filled", site },
    },
  ]);
  expect(JSON.stringify(uses)).not.toContain(account.secret);
});

it("records nothing while it is off, and one use for a double click", () => {
  expect(add(NO_HISTORY, filled)).toBe(NO_HISTORY);
  const once = add(on, filled);
  expect(add(once, filled, NOW + 1000)).toBe(once);
  expect(add(once, { action: "copied", site }, NOW + 1000).uses).toHaveLength(2);
  expect(add(once, filled, NOW + 10_000).uses).toHaveLength(2);
  expect(() => add(on, { action: "copied", site: `${site}/path?token=1` })).toThrow("site");
  expect(() => add(on, { action: "logged-in" as never, site })).toThrow("action");
});

it("drops what is older than 90 days, and the oldest of too many", () => {
  const old = add(add(on, filled, NOW - 90 * DAY), filled, NOW - 89 * DAY);
  expect(withoutOld(old, NOW).uses).toHaveLength(1);
  expect(add(old, filled).uses).toHaveLength(2);
  const recent = add(on, filled);
  expect(withoutOld(recent, NOW)).toBe(recent);
  // Recorded while the clock was a year ahead.
  expect(withoutOld(add(on, filled, NOW + 365 * DAY), NOW).uses).toHaveLength(0);
  const [use] = recent.uses as [Use];
  const many = Array.from({ length: MOST_USES }, (_, index) => ({ ...use, id: String(index) }));
  const after = add({ ...on, uses: many }, filled, NOW + 60_000);
  expect(after.uses).toHaveLength(MOST_USES);
  expect(after.uses[0]?.id).toBe("1");
});

it("notes and forgets what happened", () => {
  const history = add(on, filled);
  const { id } = history.uses[0] as Use;
  const noted = setOutcome(history, id, "rejected");
  expect(noted.uses[0]?.outcome).toBe("rejected");
  expect(setOutcome(noted, id, null)).toEqual(history);
  expect(() => setOutcome(history, id, "hacked" as never)).toThrow();
});

it("makes a CSV file in which no cell is a formula", () => {
  const [use] = add(on, filled).uses as [Use];
  const names = ["=1+1", "+1", "-1", "@SUM(A1)", " =1", "\t=1", 'a "b", c\r\nd'];
  const lines = toCsv(names.map((name) => ({ ...use, name })));
  expect(lines).toContain('"Time","Site","Action","Test"');
  for (const name of names.slice(0, -1)) expect(lines).toContain(`,"'${name}",`);
  expect(lines).toContain('"a ""b"", c\r\nd"');
});
