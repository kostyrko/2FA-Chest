import type { Account, Space, VaultData } from "./account";
import { type BackupContent, codeSettings, isSameAccount } from "./backup";
import { comparableName } from "./spaces";

/** What the vault has for an account in the file. */
type Match =
  { kind: "new"; saved: Account } | { kind: "same" | "changed"; saved: Account; mine: Account };

export type RestoreChoice =
  | { mode: "replace" }
  /** For the changed accounts with these ids in the file, the file's version is taken. */
  | { mode: "merge"; takeFromFile: readonly string[] };

export interface Restored {
  data: VaultData;
  /** For each counter-based account, the counter of its next code. */
  next: Record<string, number>;
  /** The ids and code settings of the accounts that are now just as in the file. */
  asInFile: Record<string, string>;
}

/** The vault's own space for one in the file. On a new computer only the names can agree. */
const ownSpace = (spaces: Space[], saved: Space): Space | undefined =>
  spaces.find(({ id }) => id === saved.id) ??
  spaces.find(({ name }) => comparableName(name) === comparableName(saved.name));

/** Finds each account of the file in the vault: by its id, or else by its secret. */
export function matchAccounts({ spaces, accounts }: VaultData, backup: BackupContent): Match[] {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const found = new Map<Account, Account>();
  for (const saved of backup.accounts) {
    const mine = byId.get(saved.id);
    if (mine) found.set(saved, mine);
  }
  const free = new Set(accounts);
  for (const mine of found.values()) free.delete(mine);
  for (const saved of backup.accounts) {
    if (found.has(saved)) continue;
    const mine = [...free].find((each) => isSameSecret(each, saved));
    if (!mine) continue;
    found.set(saved, mine);
    free.delete(mine);
  }
  const only = backup.spaces.find(({ id }) => id === backup.space);
  const home = only && ownSpace(spaces, only)?.id;
  return backup.accounts.map((saved): Match => {
    const mine = found.get(saved);
    if (!mine) return { kind: "new", saved };
    if (isSameAccount(mine, saved)) return { kind: "same", saved, mine };
    // A backup of one space never changes an account in another one.
    if (only && mine.spaceId !== home) return { kind: "new", saved };
    return { kind: "changed", saved, mine };
  });
}

const isSameSecret = (a: Account, b: Account) => a.type === b.type && a.secret === b.secret;

/** Works out the vault after restoring. Nothing outside a one-space backup's space changes. */
export function restore(
  before: VaultData,
  next: Record<string, number>,
  backup: BackupContent,
  choice: RestoreChoice,
  newId: () => string,
): Restored {
  const matches = matchAccounts(before, backup);
  const isReplacing = choice.mode === "replace";
  const taken = new Set(choice.mode === "merge" ? choice.takeFromFile : []);
  const spaces = isReplacing && backup.space === null ? backup.spaces : [...before.spaces];
  /** Adds the space if the vault has none like it. */
  const spaceFor = (savedId: string): string => {
    const saved = backup.spaces.find(({ id }) => id === savedId) as Space;
    const own = ownSpace(spaces, saved);
    if (own) return own.id;
    spaces.push(saved);
    return saved.id;
  };

  const isKept = ({ spaceId }: Account) =>
    !isReplacing || (backup.space !== null && spaceId !== spaceFor(backup.space));
  const accounts = before.accounts.filter(isKept);
  const present = new Map(before.accounts.map((account) => [account.id, account]));
  /**
   * An id never goes to another secret, because undoing would then bring back the old secret
   * with a counter that belongs to the new one.
   */
  const idFor = (saved: Account) => {
    const other = present.get(saved.id);
    const isFree = !accounts.some(({ id }) => id === saved.id);
    return isFree && (!other || isSameSecret(other, saved)) ? saved.id : newId();
  };

  const counters = { ...next };
  const asInFile: Record<string, string> = {};
  const finish = (saved: Account, after: Account, mine?: Account) => {
    if (isSameAccount(after, saved)) asInFile[after.id] = codeSettings(after);
    if (saved.type !== "hotp" || !isSameSecret(after, saved)) return;
    // The higher counter counts, because a lower one would repeat codes that were used.
    counters[after.id] = Math.max(
      backup.counters[saved.id] ?? 0,
      next[after.id] ?? 0,
      mine && isSameSecret(mine, saved) ? (next[mine.id] ?? 0) : 0,
    );
  };

  // New accounts go to the top of the list, in the order that they have in the file.
  let order = Math.max(0, ...accounts.map((account) => account.order));
  const inOrder = matches.toSorted((a, b) => a.saved.order - b.saved.order);
  for (const match of inOrder) {
    const { saved } = match;
    const mine = match.kind === "new" ? undefined : match.mine;
    const at = mine ? accounts.indexOf(mine) : -1;
    if (mine && at >= 0) {
      const isTaken = match.kind === "changed" && taken.has(saved.id);
      const { spaceId, pinned, order: place, createdAt } = mine;
      const id = isSameSecret(mine, saved) ? mine.id : newId();
      const after = isTaken ? { ...saved, id, spaceId, pinned, order: place, createdAt } : mine;
      accounts[at] = after;
      finish(saved, after, mine);
      continue;
    }
    const isWhole = isReplacing && backup.space === null;
    const spaceId = isWhole ? saved.spaceId : spaceFor(saved.spaceId);
    const after = {
      ...saved,
      ...{ id: idFor(saved), spaceId, order: isWhole ? saved.order : ++order },
    };
    accounts.push(after);
    finish(saved, after, mine);
  }
  return { data: { spaces, accounts }, next: counters, asInFile };
}

/** The accounts that would no longer be in the vault in any form. */
export function lostAccounts(before: VaultData, after: VaultData): Account[] {
  return before.accounts.filter(
    (account) => !after.accounts.some((each) => isSameSecret(each, account)),
  );
}
