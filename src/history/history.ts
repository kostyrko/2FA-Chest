import { accountLabel } from "../core/account";
import { KEPT_DAYS, MOST_USES, type Outcome, toCsv, type Use } from "../core/history";
import { CommandError } from "../shared/errors";
import type { HistoryChange, HistoryView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { siteLabel } from "../ui/address";
import { confirmDanger } from "../ui/confirm";
import { button, h } from "../ui/dom";
import { labelTags } from "../ui/labels";
import { pageFrame } from "../ui/steps";
import { text } from "../ui/text.en";
import { runVaultPage, show } from "../ui/vault-page";

const words = text.history;
document.title = words.title;

const messageFor = (error: unknown) =>
  error instanceof CommandError && error.code === "not-saved"
    ? text.errors["not-saved"]
    : text.errors.other;

const DAY = 24 * 60 * 60_000;
const dayOf = (at: string) => new Date(at).toLocaleDateString("en-GB", { dateStyle: "full" });
const timeOf = (at: string) => new Date(at).toLocaleTimeString("en-GB", { timeStyle: "short" });

const toSettings = () =>
  button(text.backup.toSettings, () => {
    location.href = chrome.runtime.getURL("settings/settings.html");
  });

async function showHistory(done = ""): Promise<void> {
  const history = await askBackground("history", {});
  const { workbench } = await askBackground("state", {});
  const status = h("p", { className: "saved" });
  status.setAttribute("role", "status");
  // Added a moment later, because screen readers announce only what changes.
  if (done !== "") setTimeout(() => status.append(done), 100);
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  /** Returns what went wrong, or nothing. */
  const change = async (request: HistoryChange, message: string): Promise<string | undefined> => {
    try {
      await askBackground("changeHistory", request);
      await showHistory(message);
      return undefined;
    } catch (error) {
      problem.textContent = messageFor(error);
      return problem.textContent;
    }
  };
  const { isOn, uses } = history;
  const turnOn = () => change({ kind: "switch", isOn: true }, words.turnedOn);
  const turnOff = () => change({ kind: "switch", isOn: false }, words.turnedOff);
  const clear = () =>
    confirmDanger({
      title: words.clearing.title,
      content: [h("p", {}, words.clearing.text)],
      keep: words.clearing.keep,
      confirm: words.clear,
      onConfirm: () => change({ kind: "clear" }, words.cleared),
    });
  const list = uses.length > 0 ? listOf(history, workbench, problem) : null;
  show(
    ...pageFrame(
      words.title,
      "",
      h("p", {}, isOn ? words.on(KEPT_DAYS, MOST_USES) : words.off),
      status,
      problem,
      ...(list ? list.elements : isOn ? [h("p", {}, words.none)] : []),
      h(
        "div",
        { className: "end row" },
        ...(isOn ? [] : [button(words.turnOn, turnOn, "primary")]),
        ...(list
          ? [button(words.export, () => exportCsv(list.shown())), button(words.clear, clear)]
          : []),
        ...(isOn ? [button(words.turnOff, turnOff)] : []),
        toSettings(),
      ),
    ),
  );
}

/** The list with its filters, and the entries that they let through. */
function listOf({ uses }: HistoryView, workbench: boolean, problem: HTMLElement) {
  const list = h("div", { className: "days" });
  const count = h("p", { className: "quiet" });
  count.setAttribute("role", "status");
  const select = (label: string, options: [value: string, name: string][]) => {
    const element = h(
      "select",
      {},
      ...options.map(([value, name]) => h("option", { value }, name)),
    );
    // Otherwise the options would be read as part of the label.
    element.setAttribute("aria-label", label);
    element.addEventListener("change", () => draw());
    return { element, box: h("label", { className: "field" }, label, element) };
  };
  const namesOf = (read: (use: Use) => string): [string, string][] =>
    [...new Set(uses.map(read))]
      .filter(Boolean)
      .toSorted((a, b) => a.localeCompare(b))
      .map((name) => [name, name]);
  const siteOf = ({ site }: Use) => (site === null ? "" : siteLabel(site));
  const spaces = namesOf(({ space }) => space);
  const space = select(words.space, [["", words.allSpaces], ...spaces]);
  const account = select(words.account, [["", words.allAccounts], ...namesOf(accountLabel)]);
  const site = select(words.site, [["", words.allSites], ...namesOf(siteOf)]);
  const since = select(words.since, [
    ["", words.anyTime],
    ["1", words.lastDay],
    ["7", words.lastDays(7)],
    ["30", words.lastDays(30)],
  ]);
  const matches = (wanted: HTMLSelectElement, value: string) =>
    wanted.value === "" || wanted.value === value;
  const shown = () => {
    const from = since.element.value === "" ? 0 : Date.now() - Number(since.element.value) * DAY;
    return uses.filter(
      (use) =>
        matches(space.element, use.space) &&
        matches(account.element, accountLabel(use)) &&
        matches(site.element, siteOf(use)) &&
        Date.parse(use.at) >= from,
    );
  };
  const draw = () => {
    const found = shown();
    count.textContent = words.count(found.length, uses.length);
    const days = Map.groupBy(found, ({ at }) => dayOf(at));
    list.replaceChildren(
      ...[...days].map(([day, each]) =>
        h(
          "section",
          {},
          h("h2", {}, day),
          h(
            "ul",
            {},
            ...each.map((use) =>
              row(use, { spaces: spaces.length > 1, labels: workbench }, problem),
            ),
          ),
        ),
      ),
    );
  };
  draw();
  const filters = h(
    "div",
    { className: "filters" },
    ...(spaces.length > 1 ? [space.box] : []),
    account.box,
    site.box,
    since.box,
  );
  return { elements: [filters, count, list], shown };
}

function row(
  use: Use,
  shows: { spaces: boolean; labels: boolean },
  problem: HTMLElement,
): HTMLElement {
  const label = accountLabel(use);
  const outcome = h(
    "select",
    { className: "outcome" },
    h("option", { value: "" }, words.outcomes.none),
    ...(["signed-in", "rejected"] as const).map((value) =>
      h("option", { value, selected: use.outcome === value }, words.outcomes[value]),
    ),
  );
  outcome.setAttribute("aria-label", words.outcomeLabel(label, timeOf(use.at)));
  outcome.addEventListener("change", async () => {
    const chosen = (outcome.value || null) as Outcome | null;
    problem.textContent = "";
    try {
      await askBackground("changeHistory", { kind: "outcome", id: use.id, outcome: chosen });
      if (chosen) use.outcome = chosen;
      else delete use.outcome;
    } catch (error) {
      outcome.value = use.outcome ?? "";
      problem.textContent = messageFor(error);
    }
  });
  const where = use.site === null ? words.nowhere : words[use.action](siteLabel(use.site));
  return h(
    "li",
    {},
    h("span", { className: "time" }, timeOf(use.at)),
    h(
      "div",
      { className: "who" },
      h("strong", {}, label),
      ...(shows.labels ? labelTags(use) : []),
      h(
        "div",
        { className: "quiet" },
        [shows.spaces ? use.space : "", where, testOf(use)].filter(Boolean).join(" · "),
      ),
    ),
    outcome,
  );
}

const testOf = ({ test }: Use) => (test ? words.test(text.tests.cases[test].title) : "");

function exportCsv(uses: Use[]): void {
  confirmDanger({
    title: words.exporting.title(uses.length),
    content: [h("p", {}, words.exporting.text)],
    keep: words.exporting.cancel,
    confirm: words.exporting.save,
    onConfirm: async () => {
      const file = new Blob([toCsv(uses)], { type: "text/csv" });
      const link = h("a", {
        href: URL.createObjectURL(file),
        download: `2fa-chest-history-${new Date().toISOString().slice(0, 10)}.csv`,
      });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      document.querySelector("dialog")?.close();
      return undefined;
    },
  });
}

runVaultPage({
  onOpen: () => showHistory(),
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
