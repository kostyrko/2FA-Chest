import { describe, expect, test } from "vitest";
import type { Account, VaultData } from "../../src/core/account";
import {
  type BackupContent,
  backupContent,
  checkBackupContent,
  isSameAccount,
} from "../../src/core/backup";
import { toBase64 } from "../../src/core/bytes";
import { lostAccounts, restore } from "../../src/core/restore";
import { SPACE_COLORS } from "../../src/core/spaces";
import { newAccount } from "../support/vault";

const createdAt = "2026-12-26T19:00:00.000Z";
const newId = () => crypto.randomUUID();

/** Random, but the same in every run, so that a failure can be repeated. */
function randomFrom(seed: number) {
  let state = seed;
  return (limit: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >>> 8) % limit;
  };
}

function randomVault(seed: number) {
  const random = randomFrom(seed);
  const pick = <T>(values: T[]) => values[random(values.length)] as T;
  const spaces = Array.from({ length: 1 + random(4) }, (_, index) => ({
    ...{ id: newId(), name: `Space ${index}`, color: pick(SPACE_COLORS) },
  }));
  const next: Record<string, number> = {};
  const accounts = Array.from({ length: 1 + random(30) }, (_, index): Account => {
    const id = newId();
    const isCounted = random(4) === 0;
    if (isCounted) next[id] = random(1000);
    return {
      ...{ id, spaceId: pick(spaces).id, type: isCounted ? "hotp" : "totp" },
      ...{ issuer: `Site ${random(9)}`, name: `Zoë ${index} 日本` },
      secret: toBase64(crypto.getRandomValues(new Uint8Array(10 + random(30)))),
      ...{ hash: pick(["SHA-1", "SHA-256", "SHA-512"]), digits: pick([6, 7, 8]) },
      ...(isCounted ? {} : { periodSeconds: pick([30, 60]) }),
      sites: random(3) ? [] : [{ origin: "https://example.com", includeSubdomains: true }],
      ...{ pinned: random(5) === 0, order: index + 1, createdAt },
    };
  });
  return { data: { spaces, accounts } satisfies VaultData, next };
}

/** As a file brings it back. */
const throughFile = (content: BackupContent) =>
  checkBackupContent(JSON.parse(JSON.stringify(content)));

const seeds = Array.from({ length: 200 }, (_, index) => index + 1);
const empty = (): VaultData => ({
  spaces: [{ id: newId(), name: "Personal", color: SPACE_COLORS[0] as string }],
  accounts: [],
});

/** What must agree between two vaults whose ids may differ. */
const shown = ({ spaces, accounts }: VaultData, next: Record<string, number>) =>
  accounts
    .toSorted((a, b) => a.order - b.order)
    .map(({ id, spaceId, order: _, ...account }) => ({
      ...account,
      space: spaces.find((space) => space.id === spaceId)?.name,
      counter: next[id],
    }));

describe("random vaults", () => {
  test("replacing brings back exactly what was backed up", () => {
    for (const seed of seeds) {
      const { data, next } = randomVault(seed);
      const file = throughFile(backupContent(data, next, null));
      for (const before of [empty(), randomVault(seed + 1000).data]) {
        const after = restore(before, {}, file, { mode: "replace" }, newId);
        expect(after.data, `seed ${seed}`).toEqual(data);
        expect(after.next).toEqual(next);
        expect(Object.keys(after.asInFile)).toHaveLength(data.accounts.length);
      }
    }
  });

  test("merging into an empty vault loses nothing, not even the order", () => {
    for (const seed of seeds) {
      const { data, next } = randomVault(seed);
      const file = throughFile(backupContent(data, next, null));
      const after = restore(empty(), {}, file, { mode: "merge", takeFromFile: [] }, newId);
      expect(shown(after.data, after.next), `seed ${seed}`).toEqual(shown(data, next));
    }
  });

  test("merging into another vault leaves its accounts alone, and again changes nothing", () => {
    for (const seed of seeds) {
      const mine = randomVault(seed);
      const other = randomVault(seed + 1000);
      const file = throughFile(backupContent(other.data, other.next, null));
      const choice = { mode: "merge", takeFromFile: [] } as const;
      const after = restore(mine.data, mine.next, file, choice, newId);
      const { accounts } = after.data;
      expect(accounts.slice(0, mine.data.accounts.length)).toEqual(mine.data.accounts);
      expect(accounts).toHaveLength(mine.data.accounts.length + other.data.accounts.length);
      const again = restore(after.data, after.next, file, choice, newId);
      expect(again).toMatchObject({ data: after.data, next: after.next });
    }
  });

  test("a one-space backup never touches the other spaces", () => {
    for (const seed of seeds) {
      const { data, next } = randomVault(seed);
      const space = data.accounts[0]?.spaceId ?? "";
      const file = throughFile(backupContent(data, next, space));
      // Since the backup, everything was renamed and moved around.
      const random = randomFrom(seed + 5000);
      const before: VaultData = {
        spaces: data.spaces,
        accounts: data.accounts.map((account) => ({
          ...account,
          ...(random(2) ? { name: `renamed ${account.name}` } : {}),
          spaceId: data.spaces[random(data.spaces.length)]?.id ?? "",
        })),
      };
      const others = ({ accounts }: VaultData) =>
        accounts.filter(({ spaceId }) => spaceId !== space);
      const takeFromFile = file.accounts.map(({ id }) => id);
      for (const choice of [
        { mode: "replace" } as const,
        { mode: "merge", takeFromFile } as const,
      ]) {
        const after = restore(before, next, file, choice, newId);
        expect(others(after.data), `seed ${seed}`).toEqual(others(before));
        expect(after.data.spaces).toEqual(before.spaces);
        const ids = after.data.accounts.map(({ id }) => id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const saved of file.accounts) {
          expect(after.data.accounts.some((each) => isSameAccount(each, saved))).toBe(true);
        }
      }
    }
  });
});

const account = (id: string, changes: Partial<Account> = {}): Account => ({
  ...newAccount("a"),
  ...{ id, sites: [], pinned: false, order: 1, createdAt },
  ...changes,
});
const spaces = [{ id: "a", name: "Personal", color: SPACE_COLORS[0] as string }];
const { periodSeconds: _, ...counted } = account("c", { type: "hotp" });
const merge = (...takeFromFile: string[]) => ({ mode: "merge", takeFromFile }) as const;

describe("merging", () => {
  test("a changed account stays, unless the file's version is chosen", () => {
    const file = backupContent({ spaces, accounts: [account("1", { name: "old" })] }, {}, null);
    const before = { spaces, accounts: [account("1", { name: "new", pinned: true, order: 7 })] };
    expect(restore(before, {}, file, merge(), newId).data).toEqual(before);
    const [after] = restore(before, {}, file, merge("1"), newId).data.accounts;
    expect(after).toMatchObject({ id: "1", name: "old", pinned: true, order: 7 });
  });

  test("an account that was added again by hand is not doubled", () => {
    const file = backupContent({ spaces, accounts: [account("1")] }, {}, null);
    const before = { spaces, accounts: [account("2")] };
    const { data, asInFile } = restore(before, {}, file, merge(), newId);
    expect(data).toEqual(before);
    expect(Object.keys(asInFile)).toEqual(["2"]);
  });

  test("another secret never takes over an id, so undoing can't mix up counters", () => {
    const file = backupContent({ spaces, accounts: [counted] }, { c: 5 }, null);
    const before = { spaces, accounts: [{ ...counted, secret: "MTIz" }] };
    for (const choice of [merge("c"), { mode: "replace" } as const]) {
      const { data, next } = restore(before, { c: 900 }, file, choice, () => "fresh");
      expect(data.accounts).toMatchObject([{ id: "fresh", secret: counted.secret }]);
      expect(next).toEqual({ c: 900, fresh: 5 });
      expect(lostAccounts(before, data)).toHaveLength(1);
    }
  });

  test("the higher counter counts, also for a deleted account", () => {
    const file = backupContent({ spaces, accounts: [counted] }, { c: 5 }, null);
    const present = { spaces, accounts: [counted] };
    const deleted = { spaces, accounts: [] };
    for (const before of [present, deleted]) {
      expect(restore(before, { c: 9 }, file, merge(), newId).next).toEqual({ c: 9 });
      expect(restore(before, { c: 2 }, file, merge(), newId).next).toEqual({ c: 5 });
    }
    const byHand = { spaces, accounts: [{ ...counted, id: "other" }] };
    const replaced = restore(byHand, { other: 12 }, file, { mode: "replace" }, newId);
    expect(replaced.next).toMatchObject({ c: 12 });
  });
});

test("the content of a hostile file is refused", () => {
  const good = JSON.parse(
    JSON.stringify(backupContent({ spaces, accounts: [account("1"), counted] }, { c: 5 }, null)),
  );
  expect(checkBackupContent(good)).toEqual(good);
  const [first, second] = good.accounts;
  const [space] = good.spaces;
  const site = { origin: "https://example.com", includeSubdomains: false };
  for (const change of [
    { accounts: null },
    { accounts: [null] },
    { accounts: [first, first] },
    { accounts: [{ ...first, id: "__proto__" }] },
    { accounts: [{ ...first, id: 5 }] },
    { accounts: [{ ...first, id: "constructor" }] },
    { accounts: [{ ...first, spaceId: "b" }] },
    { accounts: [{ ...first, digits: 5 }] },
    { accounts: [{ ...first, secret: "not base64" }] },
    { accounts: [{ ...first, name: "x".repeat(1000) }] },
    { accounts: [{ ...first, order: "1" }] },
    { accounts: [{ ...first, createdAt: "someday" }] },
    { accounts: [{ ...first, sites: [{ ...site, origin: "javascript:alert(1)" }] }] },
    { accounts: [{ ...first, sites: [{ ...site, origin: "https://example.com/path" }] }] },
    { accounts: [second], counters: {} },
    { accounts: [second], counters: { c: -1 } },
    { spaces: [] },
    { spaces: [space, space] },
    { spaces: [space, { ...space, id: "b" }] },
    { spaces: [{ ...space, color: "url(https://example.com)" }] },
    { spaces: [{ ...space, name: " " }] },
    { space: "b" },
  ]) {
    expect(() => checkBackupContent({ ...good, ...change }), JSON.stringify(change)).toThrow();
  }
  // Fields that nobody knows are left out.
  const extra = checkBackupContent({ ...good, accounts: [{ ...first, extra: 1 }] });
  expect(extra.accounts[0]).not.toHaveProperty("extra");
});
