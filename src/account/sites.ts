import { findLookAlike } from "../core/look-alike";
import {
  type AllowedSite,
  canHaveSubdomains,
  isAllowed,
  isUnprotected,
  MOST_SITES,
  readAddress,
} from "../core/sites";
import { fullAddress, siteLabel } from "../ui/address";
import { button, field, h } from "../ui/dom";
import { text } from "../ui/text.en";

const words = text.sites;

/** Lists the sites of one account. `known` are those of all accounts, to notice imitations. */
export function siteFields(saved: AllowedSite[], known: string[]) {
  let sites = saved.map((site) => ({ ...site }));
  const list = h("ul", { className: "sites" });
  const input = h("input", {
    type: "text",
    autocomplete: "off",
    inputMode: "url",
    placeholder: words.example,
  });
  const add = button(words.add, () => take());
  const typed = field(words.address, input, add);
  /** The address about which the user was warned, and may add with a second click. */
  let warnedOf = "";

  const draw = () => {
    list.replaceChildren(
      ...sites.map((site) => {
        const below = h("input", { type: "checkbox", checked: site.includeSubdomains });
        below.addEventListener("change", () => {
          site.includeSubdomains = below.checked;
        });
        const remove = button(words.remove, () => {
          sites = sites.filter((each) => each !== site);
          draw();
          changed();
          input.focus();
        });
        remove.setAttribute("aria-label", words.removeLabel(siteLabel(site.origin)));
        const subdomains = h("label", { className: "check" }, below, words.subdomains);
        return h(
          "li",
          {},
          h(
            "div",
            {},
            fullAddress(site.origin),
            // Those of co.uk or github.io belong to many different people.
            ...(canHaveSubdomains(site.origin) ? [subdomains] : []),
            ...(isUnprotected(site.origin)
              ? [h("p", { className: "quiet" }, words.unprotected)]
              : []),
          ),
          remove,
        );
      }),
    );
    list.hidden = sites.length === 0;
  };
  // What the form hears when the user types, so that “Saved.” goes away.
  const changed = () => list.dispatchEvent(new Event("input", { bubbles: true }));

  /** Moves the typed address to the list. Returns false if the user has to look at it first. */
  const take = (): boolean => {
    const address = input.value.trim();
    if (address === "") return true;
    const origin = readAddress(address);
    const refuse = (problem: string) => {
      typed.say(problem);
      input.focus();
      return false;
    };
    if (!origin) return refuse(words.invalid);
    if (sites.some((site) => site.origin === origin)) {
      input.value = "";
      return true;
    }
    if (sites.length >= MOST_SITES) return refuse(words.tooMany);
    const isCovered = sites.some((site) => isAllowed(site, origin));
    const lookAlike = isCovered ? null : findLookAlike(origin, known);
    if (lookAlike?.kind === "imitates" && warnedOf !== origin) {
      warnedOf = origin;
      add.textContent = words.addAnyway;
      return refuse(words.resembles(siteLabel(lookAlike.saved)));
    }
    sites.push({ origin, includeSubdomains: false });
    input.value = "";
    reset();
    draw();
    changed();
    return true;
  };
  const reset = () => {
    warnedOf = "";
    add.textContent = words.add;
    typed.say("");
  };
  input.addEventListener("input", reset);
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    // Enter would save the whole form, and the address was only just typed.
    event.preventDefault();
    take();
  });
  draw();

  const legend = h("legend", {}, words.title);
  const about = h("p", { className: "quiet" }, words.about);
  return {
    element: h("fieldset", { className: "tray" }, legend, about, list, typed.box),
    /** Also takes an address that was typed but not added. Undefined if it needs a look. */
    read: (): AllowedSite[] | undefined =>
      take() ? sites.map((site) => ({ ...site })) : undefined,
  };
}
