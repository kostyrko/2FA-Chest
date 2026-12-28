import { fromBase64 } from "./bytes";
import { InvalidInputError } from "./invalid-input";
import type { OtpDigits, OtpHash, OtpType } from "./otp";
import { type AllowedSite, checkSites } from "./sites";

/** An account as it is kept inside the encrypted vault. */
export interface Account {
  id: string;
  spaceId: string;
  /** Time-based or counter-based. The counter is kept in a record of its own. */
  type: OtpType;
  issuer: string;
  name: string;
  /** Base64 */
  secret: string;
  hash: OtpHash;
  digits: OtpDigits;
  /** Only for time-based codes. */
  periodSeconds?: number;
  sites: AllowedSite[];
  /** Labels for testers, such as "staging" and "buyer". Missing if there is none. */
  environment?: string;
  role?: string;
  pinned: boolean;
  order: number;
  createdAt: string;
}

export type NewAccount = Pick<
  Account,
  "spaceId" | "type" | "issuer" | "name" | "secret" | "hash" | "digits" | "periodSeconds"
> & {
  /** Only for counter-based codes: the counter of the first code. */
  counter?: number;
  sites?: AllowedSite[];
};

export const accountLabel = ({ issuer, name }: { issuer: string; name: string }) =>
  [issuer, name].filter(Boolean).join(", ");

/** Pinned accounts first, and then the newest, unless the user chose another order. */
export const inOrder = <T extends Pick<Account, "pinned" | "order">>(accounts: T[]): T[] =>
  accounts.toSorted((a, b) => Number(b.pinned) - Number(a.pinned) || b.order - a.order);

export const LABELS = ["environment", "role"] as const;
export type Labels = Pick<Account, (typeof LABELS)[number]>;
export const LONGEST_LABEL = 30;

/** Copies only the labels. One that is empty is left out. */
export function checkLabels(value: Labels): Labels {
  const labels: Labels = {};
  for (const label of LABELS) {
    const text = value[label] ?? "";
    if (typeof text !== "string" || text.trim().length > LONGEST_LABEL) {
      throw new InvalidInputError(`Invalid ${label}`);
    }
    if (text.trim() !== "") labels[label] = text.trim();
  }
  return labels;
}

/** What can be changed later. The secret is not here: a new secret is a new account. */
export type AccountChanges = Partial<
  Pick<
    Account,
    "spaceId" | "issuer" | "name" | "hash" | "digits" | "periodSeconds" | "pinned" | "sites"
  >
> &
  /** An empty text removes the label. */
  Labels;

/** Takes over only the known fields that were given, and checks the account as a whole. */
export function changeAccount(account: Account, value: unknown): Account {
  if (typeof value !== "object" || value === null) throw new InvalidInputError("Invalid changes");
  const { pinned = account.pinned, sites = account.sites, ...others } = value as AccountChanges;
  if (typeof pinned !== "boolean") throw new InvalidInputError("Invalid pin");
  const { type, secret } = account;
  const { environment: _, role: __, ...unlabelled } = account;
  // Only `NewAccount` has a counter, so an edit cannot turn it back.
  const { counter: ___, ...checked } = checkNewAccount({
    ...account,
    ...others,
    type,
    secret,
    counter: 0,
  });
  const labels = checkLabels({
    ...account,
    ...(others.environment === undefined ? {} : { environment: others.environment }),
    ...(others.role === undefined ? {} : { role: others.role }),
  });
  // The labels come last, so that an unchanged account is written just as before.
  return { ...unlabelled, ...checked, sites: checkSites(sites), pinned, ...labels };
}

export interface Space {
  id: string;
  name: string;
  color: string;
}

export interface VaultData {
  spaces: Space[];
  accounts: Account[];
}

const MAX_TEXT = 200;

/** Copies only the known fields, so nothing unexpected gets into the vault. */
export function checkNewAccount(value: unknown): NewAccount {
  const refuse = (what: string): never => {
    throw new InvalidInputError(`Invalid ${what}`);
  };
  if (typeof value !== "object" || value === null) return refuse("account");
  const { spaceId, type, issuer, name, secret, hash, digits, periodSeconds, counter } =
    value as Partial<NewAccount>;
  if (typeof spaceId !== "string") return refuse("space");
  if (type !== "totp" && type !== "hotp") return refuse("type");
  if (typeof issuer !== "string" || issuer.length > MAX_TEXT) return refuse("issuer");
  if (typeof name !== "string" || name.length > MAX_TEXT) return refuse("name");
  if (`${issuer}${name}`.trim() === "") return refuse("name");
  if (typeof secret !== "string" || !isSecret(secret)) return refuse("secret");
  if (hash !== "SHA-1" && hash !== "SHA-256" && hash !== "SHA-512") return refuse("hash");
  if (digits !== 6 && digits !== 7 && digits !== 8) return refuse("length");
  const account = { spaceId, type, issuer, name, secret, hash, digits };
  if (type === "hotp") {
    if (!isWhole(counter, 0)) return refuse("counter");
    return { ...account, counter };
  }
  if (!isWhole(periodSeconds, 1)) return refuse("period");
  return { ...account, periodSeconds };
}

const isWhole = (value: unknown, from: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= from;

function isSecret(base64: string): boolean {
  try {
    const { length } = fromBase64(base64);
    return length > 0 && length <= 1024;
  } catch {
    return false;
  }
}
