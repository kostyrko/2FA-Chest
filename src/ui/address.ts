import { registeredName } from "../core/sites";
import { h } from "./dom";

/** Short where nothing is lost by it: only https goes without saying. */
export const siteLabel = (origin: string) => origin.replace(/^https:\/\//, "");

/** The whole address, with the part in bold that says who owns the site. */
export function fullAddress(origin: string): HTMLElement {
  const { host } = new URL(origin);
  const owner = registeredName(origin)?.whole ?? host;
  const at = origin.lastIndexOf(owner);
  return h(
    "p",
    { className: "address" },
    origin.slice(0, at),
    h("strong", {}, owner),
    origin.slice(at + owner.length),
  );
}
