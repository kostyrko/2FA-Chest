import { findLookAlike, type LookAlike } from "../core/look-alike";
import { siteName } from "../core/site-name";
import { isAllowedFor, originOf } from "../core/sites";
import type { AccountView } from "../shared/messages";

/** The website over which the user opened 2FA Chest. */
export interface OpenPage {
  tabId: number;
  origin: string;
  /** What an account for it would be called. Empty if there is no good name. */
  name: string;
}

/** Null on pages that are no website, and where Chrome does not tell the address. */
export async function openPage(): Promise<OpenPage | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const origin = originOf(tab?.url);
  if (!origin || tab?.id === undefined) return null;
  return { tabId: tab.id, origin, name: siteName(tab.url, tab.title) };
}

export const allowedOrigins = (accounts: AccountView[]) =>
  accounts.flatMap(({ sites }) => sites.map(({ origin }) => origin));

/** Compared with the accounts of all spaces, whichever one is on screen. */
export function lookAlikeFor(origin: string, accounts: AccountView[]): LookAlike | null {
  if (accounts.some(({ sites }) => isAllowedFor(sites, origin))) return null;
  return findLookAlike(origin, allowedOrigins(accounts));
}
