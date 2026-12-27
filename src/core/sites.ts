import { parse } from "tldts";
import { InvalidInputError } from "./invalid-input";

/** A website on which an account's code may be filled. */
export interface AllowedSite {
  /** Scheme, host and port, such as `https://shop.example`. */
  origin: string;
  includeSubdomains: boolean;
}

/** More than anyone needs, and few enough to show. */
export const MOST_SITES = 20;

/** The part of an address that decides where a code may go, or null if it is no website. */
export function originOf(address: string | undefined): string | null {
  const url = URL.parse(address ?? "");
  const isWebsite = url?.protocol === "https:" || url?.protocol === "http:";
  return isWebsite && url.hostname !== "" ? url.origin : null;
}

/**
 * Reads an address that someone typed, also without its beginning. Like Chrome, it takes
 * https unless the site is on this computer or has a number for a name.
 */
export function readAddress(typed: string): string | null {
  const text = typed.trim();
  // A name such as “github” would become an address that never matches anything.
  if (/\s/.test(text) || !/[.:]|^localhost/i.test(text)) return null;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(text)) return originOf(text);
  // “mailto:someone” is no website, but “localhost:3000” is.
  if (/^[a-z][a-z\d+-]*:(?!\d)/i.test(text)) return null;
  const origin = originOf(`https://${text}`);
  return origin && isLocalOrNumber(new URL(origin).hostname) ? originOf(`http://${text}`) : origin;
}

export interface RegisteredName {
  whole: string;
  /** Without its ending. */
  name: string;
  /** The service on which many people have a name, such as `github.io`. */
  service: string | null;
}

const isLocalhost = (host: string) => host === "localhost" || host.endsWith(".localhost");
/** Without encryption, others on the network can read a code, or put their own page there. */
export function isUnprotected(origin: string): boolean {
  const { protocol, hostname } = new URL(origin);
  const isThisComputer = isLocalhost(hostname) || /^127(\.\d+){3}$|^\[::1\]$/.test(hostname);
  return protocol === "http:" && !isThisComputer;
}
const isLocalOrNumber = (host: string) => isLocalhost(host) || parse(host).isIp === true;

/**
 * The name that somebody registered, such as `shop.co.uk` for `login.shop.co.uk`, or null for
 * localhost and numbers. On services such as github.io, each user's part counts as a name.
 */
export function registeredName(origin: string): RegisteredName | null {
  const { hostname } = new URL(origin);
  if (isLocalOrNumber(hostname)) return null;
  const found = parse(hostname, { allowPrivateDomains: true });
  const { domain, domainWithoutSuffix, publicSuffix } = found;
  if (!domain || !domainWithoutSuffix) return null;
  const service = found.isPrivate === true ? publicSuffix : null;
  return { whole: domain, name: domainWithoutSuffix, service };
}

/** Subdomains must belong to the same owner, which those of `co.uk` or `github.io` don't. */
export const canHaveSubdomains = (origin: string) =>
  isLocalhost(new URL(origin).hostname) || registeredName(origin) !== null;

/** Scheme, host and port must all be the same. Only the host may have more in front of it. */
export function isAllowed({ origin, includeSubdomains }: AllowedSite, page: string): boolean {
  if (page === origin) return true;
  if (!includeSubdomains || !canHaveSubdomains(origin)) return false;
  const allowed = new URL(origin);
  const open = new URL(page);
  return (
    open.protocol === allowed.protocol &&
    open.port === allowed.port &&
    open.hostname.endsWith(`.${allowed.hostname}`)
  );
}

export const isAllowedFor = (sites: AllowedSite[], page: string) =>
  sites.some((site) => isAllowed(site, page));

/** Copies only what is known. Everything else is refused, never repaired. */
export function checkSites(value: unknown): AllowedSite[] {
  if (!Array.isArray(value) || value.length > MOST_SITES) throw new InvalidInputError("Sites");
  const sites = value.map((each: Partial<AllowedSite> | null): AllowedSite => {
    const { origin, includeSubdomains } = each ?? {};
    if (typeof origin !== "string" || originOf(origin) !== origin) {
      throw new InvalidInputError("Invalid site");
    }
    if (typeof includeSubdomains !== "boolean") throw new InvalidInputError("Invalid site");
    if (includeSubdomains && !canHaveSubdomains(origin)) {
      throw new InvalidInputError("Subdomains belong to others");
    }
    return { origin, includeSubdomains };
  });
  if (new Set(sites.map(({ origin }) => origin)).size !== sites.length) {
    throw new InvalidInputError("A site is there twice");
  }
  return sites;
}
