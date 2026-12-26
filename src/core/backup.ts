import {
  type Account,
  type AllowedSite,
  checkLabels,
  checkNewAccount,
  InvalidInputError,
  type Space,
  type VaultData,
} from "./account";
import { comparableName, LONGEST_SPACE_NAME, MOST_SPACES, SPACE_COLORS } from "./spaces";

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
const essence = ({ issuer, name, secret, sites, environment, role, ...account }: Account) =>
  JSON.stringify([
    ...[issuer, name, secret, codeSettings(account as Account)],
    ...[environment ?? "", role ?? ""],
    sites.map(({ origin, includeSubdomains }) => [origin, includeSubdomains]),
  ]);

export const isSameAccount = (a: Account, b: Account) => essence(a) === essence(b);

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
    if (!saved || !isSameAccount(saved, account)) return false;
    if (account.type !== "hotp") return true;
    // The counter may have moved on since, but it can't have been ahead.
    const counter = backup.counters[account.id];
    return counter !== undefined && counter <= (next[account.id] ?? -1);
  });
  return { matching, total: ids.size };
}

/**
 * Copies only what is known and makes sense. A file can come from anyone who also names a
 * passphrase for it, so being able to open it does not make its content trustworthy.
 */
export function checkBackupContent(value: unknown): BackupContent {
  const content = value as Partial<BackupContent>;
  const spaces = listOf(content.spaces).map(checkSpace);
  const names = new Set(spaces.map(({ name }) => comparableName(name)));
  const spaceIds = idsOf(spaces);
  if (spaces.length === 0 || spaces.length > MOST_SPACES || names.size !== spaces.length) {
    throw new InvalidInputError("Invalid spaces");
  }
  const counters: Record<string, number> = {};
  const accounts = listOf(content.accounts).map((each): Account => {
    const saved = each as Account;
    const id = checkId(saved.id);
    const { counter, ...account } = checkNewAccount({
      ...saved,
      counter: content.counters?.[id],
    });
    if (counter !== undefined) counters[id] = counter;
    if (!spaceIds.has(account.spaceId)) throw new InvalidInputError("Unknown space");
    const { pinned, order, createdAt } = saved;
    if (typeof pinned !== "boolean" || !Number.isSafeInteger(order) || !isDate(createdAt)) {
      throw new InvalidInputError("Invalid account");
    }
    const sites = listOf(saved.sites).map(checkSite);
    return { ...account, id, sites, pinned, order, createdAt, ...checkLabels(saved) };
  });
  idsOf(accounts);
  const space = content.space ?? null;
  if (space !== null && (spaces.length !== 1 || !spaceIds.has(space))) {
    throw new InvalidInputError("Invalid space");
  }
  return { format: 1, space, spaces, accounts, counters };
}

function listOf(value: unknown): unknown[] {
  if (!Array.isArray(value) || value.some((each) => typeof each !== "object" || each === null)) {
    throw new InvalidInputError("Invalid list");
  }
  return value;
}

function idsOf(items: { id: string }[]): Set<string> {
  const ids = new Set(items.map(({ id }) => id));
  if (ids.size !== items.length) throw new InvalidInputError("An id is there twice");
  return ids;
}

function checkId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-z-]{1,64}$/i.test(value)) {
    throw new InvalidInputError("Invalid id");
  }
  return value;
}

const isDate = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value));

function checkSpace(value: unknown): Space {
  const { id, name, color } = value as Space;
  if (typeof name !== "string" || name.trim() === "" || name.length > LONGEST_SPACE_NAME) {
    throw new InvalidInputError("Invalid name");
  }
  if (!SPACE_COLORS.includes(color)) throw new InvalidInputError("Unknown colour");
  return { id: checkId(id), name, color };
}

function checkSite(value: unknown): AllowedSite {
  const { origin, includeSubdomains } = value as AllowedSite;
  const isOrigin = typeof origin === "string" && URL.parse(origin)?.origin === origin;
  if (!isOrigin || typeof includeSubdomains !== "boolean") {
    throw new InvalidInputError("Invalid site");
  }
  return { origin, includeSubdomains };
}
