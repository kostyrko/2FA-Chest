import { accountLabel } from "../core/account";
import { isUnprotected, MOST_SITES } from "../core/sites";
import { comparableName } from "../core/spaces";
import { CommandError } from "../shared/errors";
import type { AccountView, VaultView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { fullAddress } from "../ui/address";
import { button, h } from "../ui/dom";
import { icon } from "../ui/icons";
import { labelledName } from "../ui/labels";
import { text } from "../ui/text.en";
import type { OpenPage } from "./open-page";

const words = text.sites.allow;

/** Adds the open page's site to an account that the user chooses. */
export function allowSite(
  { spaces, accounts }: VaultView,
  { origin, name }: OpenPage,
  onDone: () => Promise<void>,
): HTMLElement {
  const page = h("div", { className: "screen" });
  const show = (onBack: () => void, ...content: Node[]) => {
    const back = button("", onBack, "on-lid square");
    back.append(icon("back"));
    back.title = text.add.back;
    back.setAttribute("aria-label", text.add.back);
    page.replaceChildren(
      h(
        "header",
        { className: "lid" },
        h("div", { className: "row" }, back, h("h1", {}, words.title)),
      ),
      h("div", { className: "body" }, ...content),
    );
    page.querySelector<HTMLElement>(".body button")?.focus();
  };

  const choose = () => {
    // The account that is meant most likely has the site's name.
    const isNamed = ({ issuer }: AccountView) =>
      name !== "" && comparableName(issuer) === comparableName(name);
    const likelyFirst = accounts.toSorted((a, b) => Number(isNamed(b)) - Number(isNamed(a)));
    const spaceOf = ({ spaceId }: AccountView) =>
      spaces.length > 1 ? ` (${spaces.find(({ id }) => id === spaceId)?.name})` : "";
    show(
      onDone,
      fullAddress(origin),
      h("p", {}, words.which),
      ...likelyFirst.map((account) =>
        button(`${labelledName(account)}${spaceOf(account)}`, () => confirm(account)),
      ),
    );
  };

  const confirm = (account: AccountView) => {
    const problem = h("p", { className: "error" });
    problem.setAttribute("role", "alert");
    const isFull = account.sites.length >= MOST_SITES;
    problem.textContent = isFull ? text.sites.tooMany : "";
    const allow = button(
      words.allow,
      async () => {
        allow.disabled = true;
        const sites = [...account.sites, { origin, includeSubdomains: false }];
        try {
          await askBackground("editAccount", { id: account.id, changes: { sites } });
          await onDone();
        } catch (error) {
          const notSaved = error instanceof CommandError && error.code === "not-saved";
          problem.textContent = notSaved ? text.errors["not-saved"] : text.errors.other;
          allow.disabled = false;
        }
      },
      "primary",
    );
    allow.disabled = isFull;
    show(
      choose,
      h("p", {}, words.confirm(accountLabel(account))),
      fullAddress(origin),
      h("p", {}, words.trust),
      ...(isUnprotected(origin) ? [h("p", {}, h("strong", {}, text.sites.unprotected))] : []),
      problem,
      allow,
    );
  };

  choose();
  queueMicrotask(() => page.querySelector<HTMLElement>(".body button")?.focus());
  return page;
}
