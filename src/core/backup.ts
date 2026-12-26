import { type Account, InvalidInputError, type Space, type VaultData } from "./account";

/** What is encrypted inside a backup file. */
export interface BackupContent {
  format: 1;
  /** The only space in the file, or null if the file holds all of them. */
  space: string | null;
  spaces: Space[];
  accounts: Account[];
  /** For each counter-based account in the file, the counter of its next code. */
  counters: Record<string, number>;
}

export function backupContent(
  { spaces, accounts }: VaultData,
  next: Record<string, number>,
  space: string | null,
): BackupContent {
  const isIncluded = (id: string) => space === null || id === space;
  const included = accounts.filter(({ spaceId }) => isIncluded(spaceId));
  if (included.length === 0) throw new InvalidInputError("There is nothing to back up");
  const counted = included.filter(({ type }) => type === "hotp");
  return {
    format: 1,
    space,
    spaces: spaces.filter(({ id }) => isIncluded(id)),
    accounts: included,
    counters: Object.fromEntries(counted.map(({ id }) => [id, next[id] as number])),
  };
}

/** Everything that decides which codes an account shows. */
export const codeSettings = ({ type, hash, digits, periodSeconds }: Account) =>
  [type, hash, digits, periodSeconds ?? ""].join("/");

/** Where an account stands in the lists is left out, because losing that loses no code. */
const essence = ({ issuer, name, secret, sites, ...account }: Account) =>
  JSON.stringify([
    ...[issuer, name, secret, codeSettings(account as Account)],
    sites.map(({ origin, includeSubdomains }) => [origin, includeSubdomains]),
  ]);

/**
 * Compares a backup with the vault. `total` counts every account that is in either of them,
 * so an account that is missing on one side is never overlooked.
 */
export function compareBackup(
  backup: BackupContent,
  { accounts }: VaultData,
  next: Record<string, number>,
): { matching: Account[]; total: number } {
  const { space } = backup;
  const expected = accounts.filter(({ spaceId }) => space === null || spaceId === space);
  const inFile = new Map(backup.accounts.map((account) => [account.id, account]));
  const ids = new Set([...inFile.keys(), ...expected.map(({ id }) => id)]);
  const matching = accounts.filter((account) => {
    const saved = inFile.get(account.id);
    if (!saved || essence(saved) !== essence(account)) return false;
    if (account.type !== "hotp") return true;
    // The counter may have moved on since, but it can't have been ahead.
    const counter = backup.counters[account.id];
    return Number.isSafeInteger(counter) && (counter as number) <= (next[account.id] ?? -1);
  });
  return { matching, total: ids.size };
}
