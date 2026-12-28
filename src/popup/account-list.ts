import { accountLabel, LABELS, type Space } from "../core/account";
import type { LookAlike } from "../core/look-alike";
import { isAllowedFor } from "../core/sites";
import { CommandError } from "../shared/errors";
import type { AccountView, VaultView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { siteLabel } from "../ui/address";
import { groupDigits } from "../ui/code";
import { codeButton, copying } from "../ui/copy-code";
import { button, h } from "../ui/dom";
import { icon } from "../ui/icons";
import { isSameLabel, labelledName, labelsIn, labelTags } from "../ui/labels";
import { recordUse } from "../ui/record-use";
import { spaceDot, spaceSelect } from "../ui/space";
import { text } from "../ui/text.en";
import { SOON, timeRing } from "../ui/time-ring";
import { fillCode } from "./fill";
import type { OpenPage } from "./open-page";

const words = text.list;

/** One account on screen, in the list or on the lid. */
interface Shown {
  id: string;
  element: HTMLElement;
  /** Copies the code, or asks for the first one of a counter-based account. */
  use: () => Promise<void>;
  update: (fresh: AccountView | undefined) => void;
  showTime: () => void;
}

interface Surroundings {
  /** The open website, if there is one. */
  site: (OpenPage & { lookAlike: LookAlike | null }) | null;
  onAdd: (spaceId: string) => Promise<void>;
  onTest: (account: AccountView) => void;
  onAllow: () => void;
}

/** The list of accounts, which keeps its codes current for as long as it is on screen. */
export async function accountList(
  start: VaultView,
  { site, onAdd, onAllow, onTest }: Surroundings,
): Promise<HTMLElement> {
  let view = start;
  const { spaces } = view;
  const { lastSpace, hasPassword, passkey, reminderHiddenFor, workbench } = await askBackground(
    "state",
    {},
  );
  // Without Workbench nobody would see why accounts are missing.
  const filter = workbench ? view.filter : { environment: null, role: null };
  // Null shows all spaces, as it does when the last one was deleted.
  let chosen = spaces.find(({ id }) => id === lastSpace)?.id ?? null;
  const search = h("input", { type: "search", placeholder: words.search, spellcheck: false });
  // Chrome must not remember what was searched for.
  search.autocomplete = "off";
  search.setAttribute("aria-label", words.search);
  const list = h("ul", { className: "accounts" });
  const lock = button("", () => askBackground("lock", {}), "on-lid");
  lock.append(icon("lock"), words.lock);
  const settings = button("", () => chrome.runtime.openOptionsPage(), "on-lid square");
  settings.append(icon("settings"));
  settings.title = words.settings;
  settings.setAttribute("aria-label", words.settings);
  const add = button("", () => onAdd(chosen ?? spaces[0]?.id ?? ""));
  add.append(icon("add"), words.add);
  const lid = h("header", { className: "lid" });
  const mode = workbench ? [h("p", { className: "mode" }, text.workbench.title)] : [];
  lid.classList.toggle("workbench", workbench);
  const filters = h("div", { className: "filters" });
  const top = h(
    "div",
    { className: "row" },
    spaces.length > 1
      ? switcher(spaces, chosen, (id) => {
          chosen = id;
          // Only a convenience for the next time, so a failure is not worth a message.
          askBackground("setLastSpace", { id }).catch(() => {});
          draw();
        })
      : h("strong", {}, text.appName),
    h("span", { className: "spacer" }),
    settings,
    // Without a password or passkey, there is nothing to lock it with.
    ...(hasPassword || passkey ? [lock] : []),
  );
  let onLid: Shown | undefined;
  let rows: Shown[] = [];
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");

  const reload = async () => {
    view = await askBackground("view", {});
    const fresh = new Map(view.accounts.map((account) => [account.id, account]));
    for (const each of shown()) each.update(fresh.get(each.id));
  };
  const newCode = async (id: string) => {
    problem.textContent = "";
    try {
      await askBackground("newCode", { id });
      await reload();
    } catch (error) {
      const notSaved = error instanceof CommandError && error.code === "not-saved";
      problem.textContent = notSaved ? text.errors["not-saved"] : text.errors.other;
    }
  };

  const isOnSite = ({ sites }: AccountView) => site !== null && isAllowedFor(sites, site.origin);
  const siteOf = (account: AccountView) =>
    site && isOnSite(account) ? text.sites.on(siteLabel(site.origin)) : "";

  const copied: Copied = (id) =>
    void recordUse({ id, action: "copied", site: site?.origin ?? null });
  const testFor = (account: AccountView) =>
    workbench && account.type === "totp" ? () => onTest(account) : null;
  const fillFor = (account: AccountView): Fill | null =>
    site && isOnSite(account)
      ? async (code) => {
          problem.textContent = "";
          const result = await fillCode(site, code);
          if (result.kind === "filled") {
            await recordUse({ id: account.id, action: "filled", site: site.origin });
            return window.close();
          }
          problem.textContent =
            result.kind === "other-frame"
              ? text.fill.problems["other-frame"](siteLabel(result.address))
              : text.fill.problems[result.kind];
        }
      : null;

  const draw = () => {
    const query = search.value.trim();
    // The keeper puts the pinned accounts first. A search looks through all of them alike.
    const isHere = ({ spaceId }: AccountView) =>
      query !== "" || chosen === null || spaceId === chosen;
    // Where accounts of several spaces can stand together, each one says where it belongs.
    const isMixed = spaces.length > 1 && (query !== "" || chosen === null);
    const spaceOf = (account: AccountView) =>
      isMixed || (isOnSite(account) && spaces.length > 1) ? spaceName(account, view) : "";
    if (workbench) drawFilters(view.accounts.filter(isHere));
    // Those of the open site are offered from every space.
    const isWanted = (account: AccountView) =>
      (isHere(account) || isOnSite(account)) &&
      LABELS.every((label) => filter[label] === null || isSameLabel(account[label], filter[label]));
    const isFiltered = LABELS.some((label) => filter[label] !== null);
    const labels = (account: AccountView) => (workbench ? labelTags(account) : []);
    const wanted = view.accounts.filter(isWanted);
    const first = wanted.find(isOnSite) ?? wanted[0];
    const isFirst = first && (first.pinned || isOnSite(first));
    onLid =
      query === "" && isFirst
        ? accountOnLid(first, spaceOf(first), labels(first), newCode, {
            site: siteOf(first),
            fill: fillFor(first),
            test: testFor(first),
            copied,
          })
        : undefined;
    lid.replaceChildren(...mode, top, ...(onLid ? [onLid.element] : []));
    lid.classList.toggle("has-latch", onLid !== undefined);
    const found = wanted.filter(
      (account) => account.id !== onLid?.id && matches(account, view, query, workbench),
    );
    const toRow = (account: AccountView) =>
      accountRow(account, spaceOf(account), labels(account), newCode, {
        fill: query === "" ? fillFor(account) : null,
        copied,
        test: testFor(account),
      });
    // A search is ordered as the list is, since the user looks for something else.
    const onSite = (query === "" ? found.filter(isOnSite) : []).map(toRow);
    const others = found.filter((each) => query !== "" || !isOnSite(each)).map(toRow);
    rows = [...onSite, ...others];
    const group = (title: string, content: Shown[]) =>
      content.length === 0
        ? []
        : [
            h("li", { className: "group" }, h("h2", {}, title)),
            ...content.map(({ element }) => element),
          ];
    if (onSite.length > 0 && site) {
      list.replaceChildren(
        ...group(text.sites.alsoOn(siteLabel(site.origin)), onSite),
        ...group(text.sites.otherAccounts, others),
      );
    } else if (rows.length > 0) list.replaceChildren(...rows.map(({ element }) => element));
    else {
      const empty = view.accounts.length > 0 ? words.emptySpace : words.empty;
      const unfiltered = query === "" ? empty : words.nothingFound(query);
      const message = isFiltered ? text.workbench.nothing : unfiltered;
      list.replaceChildren(...(onLid ? [] : [h("li", { className: "none" }, message)]));
    }
  };
  /** Offers the labels that the accounts have, and the chosen one even if none has it. */
  const drawFilters = (accounts: AccountView[]) => {
    const selects = LABELS.flatMap((label) => {
      const chosen = filter[label];
      const inUse = labelsIn(accounts, label);
      if (chosen !== null && !inUse.some((each) => isSameLabel(each, chosen))) inUse.push(chosen);
      if (inUse.length === 0) return [];
      const select = h(
        "select",
        {},
        h("option", { value: "" }, text.workbench.all[label]),
        ...inUse.map((each) =>
          h("option", { value: each, selected: isSameLabel(each, chosen) }, each),
        ),
      );
      select.setAttribute("aria-label", text.workbench[label]);
      select.addEventListener("change", () => {
        filter[label] = select.value || null;
        askBackground("setFilter", filter).catch(() => {});
        draw();
        filters.querySelector<HTMLElement>(`[data-label="${label}"]`)?.focus();
      });
      select.dataset.label = label;
      return [select];
    });
    filters.replaceChildren(...selects);
  };
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && search.value.trim() !== "") void rows[0]?.use();
  });
  draw();

  const page = h(
    "div",
    { className: "screen" },
    // The name or the spaces on the lid say the same to those who see them.
    h("h1", { className: "only-heard" }, text.appName),
    lid,
    ...(view.accounts.length > 0
      ? [h("div", { className: "search" }, icon("search"), search)]
      : []),
    ...(workbench ? [filters] : []),
    ...(site && view.accounts.length > 0 && !view.accounts.some(isOnSite)
      ? [siteStrip(site, onAllow)]
      : []),
    problem,
    list,
    ...(view.backup.missing > reminderHiddenFor ? [backupReminder(view.backup.missing)] : []),
    h("footer", {}, add),
  );

  let loading = false;
  const tick = async () => {
    if (!page.isConnected) {
      clearInterval(timer);
      return;
    }
    const now = Date.now();
    if (
      view.accounts.some(({ codeEndsAt }) => codeEndsAt !== null && codeEndsAt <= now) &&
      !loading
    ) {
      loading = true;
      try {
        await reload();
      } catch {
        // The vault was locked, and the notice about that replaces this list.
      } finally {
        loading = false;
      }
    }
    for (const each of shown()) each.showTime();
  };
  const shown = () => (onLid ? [onLid, ...rows] : rows);
  const timer = setInterval(tick, 250);
  // Without a search field, the focus goes to the first thing there is to do.
  queueMicrotask(() =>
    (page.querySelector<HTMLElement>(".latch .fill") ?? page.querySelector("input") ?? add).focus(),
  );
  return page;
}

/** Says that the open site belongs to no account, and offers to change that if it is safe. */
function siteStrip(
  { origin, lookAlike }: NonNullable<Surroundings["site"]>,
  onAllow: () => void,
): HTMLElement {
  const own = text.sites;
  const saved = siteLabel(lookAlike?.saved ?? "");
  if (lookAlike?.kind === "imitates") {
    return h("p", { className: "strip danger" }, own.imitates(saved));
  }
  const related = lookAlike ? ` ${own.related(saved)}` : "";
  const about = `${own.unknown(siteLabel(origin))}${related} `;
  return h("p", { className: "strip" }, about, button(own.allowHere, onAllow, "link"));
}

function backupReminder(missing: number): HTMLElement {
  const own = text.backup.reminder;
  const hide = button("", () => {
    reminder.remove();
    // It comes back the next time then, which does no harm.
    askBackground("hideBackupReminder", { missing }).catch(() => {});
  });
  hide.append(icon("close"));
  hide.title = own.hide;
  hide.setAttribute("aria-label", own.hide);
  const make = button(
    own.make,
    async () => {
      await chrome.tabs.create({ url: chrome.runtime.getURL("backup/backup.html") });
      window.close();
    },
    "link",
  );
  const about = h("p", {}, text.backup.missing(missing), " ", make);
  const reminder = h("div", { className: "reminder" }, about, hide);
  return reminder;
}

function matches(
  account: AccountView,
  view: VaultView,
  query: string,
  workbench: boolean,
): boolean {
  const { issuer, name } = account;
  const labels = workbench ? LABELS.map((label) => account[label] ?? "") : [];
  const sites = account.sites.map(({ origin }) => siteLabel(origin));
  const searched = [issuer, name, spaceName(account, view), ...labels, ...sites]
    .join(" ")
    .toLocaleLowerCase();
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => searched.includes(word));
}

const spaceName = ({ spaceId }: AccountView, { spaces }: VaultView) =>
  spaces.find(({ id }) => id === spaceId)?.name ?? "";

/** Shows which space the list is of, and changes it. */
function switcher(spaces: Space[], start: string | null, onChange: (id: string | null) => void) {
  const select = spaceSelect(spaces, start, true);
  select.setAttribute("aria-label", words.space);
  const label = h("label", { className: "switcher" });
  const showDot = (id: string | null) => {
    const space = spaces.find((each) => each.id === id);
    label.replaceChildren(...(space ? [spaceDot(space.color)] : []), select, icon("down"));
  };
  showDot(start);
  select.addEventListener("change", () => {
    const id = select.value || null;
    showDot(id);
    onChange(id);
    select.focus();
  });
  return label;
}

/** Puts this code into the open page. */
type Fill = (code: string) => Promise<void>;
interface RowActions {
  fill: Fill | null;
  copied: Copied;
  /** Opens the code tests, or null outside Workbench. */
  test: (() => void) | null;
}

type Copied = (id: string) => void;
type NewCode = (id: string) => Promise<void>;

/**
 * The first account of the open site, or else the first pinned one, with its code on the lid
 * and copying as the main action.
 */
function accountOnLid(
  first: AccountView,
  space: string,
  tags: HTMLElement[],
  newCode: NewCode,
  { site, fill, copied, test }: RowActions & { site: string },
): Shown {
  const code = codeOf(first, "code large");
  const below = h("div", { className: "below" });
  let isCopied = false;
  const another = newCodeButton(first, newCode, "on-lid square");
  const latch = button("", () => use(), "primary");
  const filling = fill && fillButton(code, fill, "primary fill", text.fill.fillCode);
  const showAction = () => {
    const hasCode = code.current().code !== "";
    isCopied = false;
    codeCopies.showCopied(false);
    codeCopies.element.title = hasCode ? text.code.copyTitle : words.newCode;
    const codeLabel = hasCode ? words.copyLabel : words.newCodeLabel;
    codeCopies.element.setAttribute("aria-label", codeLabel(accountLabel(first)));
    another.hidden = !hasCode || first.type !== "hotp";
    if (filling) {
      filling.element.hidden = !hasCode;
      latch.hidden = hasCode;
    }
    latch.textContent = hasCode ? words.copyCode : words.newCode;
    const label = hasCode ? words.copyCodeLabel : words.newCodeLabel;
    latch.setAttribute("aria-label", label(accountLabel(first)));
  };
  const { heard, copy } = copying(
    () => code.current().code,
    () => {
      copied(first.id);
      isCopied = true;
      codeCopies.showCopied(true);
      latch.textContent = text.code.copied;
      showTime();
    },
    () => {
      showAction();
      showTime();
    },
  );
  const use = () => (code.current().code === "" ? newCode(first.id) : copy());
  const codeCopies = codeButton(code.element, "", () => use());
  // The latch does the same unless it fills, so one stop for the Tab key is enough.
  if (!filling) codeCopies.element.tabIndex = -1;
  code.describe(codeCopies.element);
  const element = h(
    "div",
    {},
    h(
      "div",
      { className: "pinned" },
      ...(site === "" ? [] : [h("p", { className: "site" }, site)]),
      h("div", { className: "row" }, ...namesOf(first, space), ...tags),
      h(
        "div",
        { className: "row" },
        codeCopies.element,
        h("span", { className: "spacer" }),
        code.ring,
        another,
        ...(test ? [testButton(first, test, "on-lid square")] : []),
        editButton(first, "on-lid square"),
      ),
      below,
    ),
    h("div", { className: "latch" }, ...(filling ? [filling.element] : []), latch),
    heard,
  );
  const update = (fresh: AccountView | undefined) => {
    const before = code.current().code;
    code.update(fresh);
    // A new code of a counter-based account has not been copied yet.
    if (first.type === "hotp" && code.current().code !== before) showAction();
  };
  const showTime = () => {
    const { soon } = code.showTime();
    showBelow(below, isCopied, soon, code.current().nextCode);
    filling?.showTime();
  };
  showAction();
  showTime();
  return { id: first.id, element, use, update, showTime };
}

/**
 * Fills the code into the open page. A code that is about to end might be refused by the time
 * the user sends the form, so the next one is waited for instead.
 */
function fillButton(
  code: ReturnType<typeof codeOf>,
  fill: Fill,
  className: string,
  label: string,
): { element: HTMLElement; showTime: () => void } {
  const own = text.fill;
  /** The code that is about to end, while the user waits for the one after it. */
  let ending: string | null = null;
  const secondsLeft = () => {
    const { codeEndsAt, periodSeconds = 0 } = code.current();
    // With very short periods, there is no better moment to wait for.
    if (codeEndsAt === null || periodSeconds <= 2 * SOON) return Number.POSITIVE_INFINITY;
    return Math.ceil((codeEndsAt - Date.now()) / 1000);
  };
  const start = async () => {
    const { code: now } = code.current();
    if (now === "") return;
    if (secondsLeft() <= SOON) {
      ending = now;
      showTime();
      return;
    }
    element.disabled = true;
    await fill(now);
    element.disabled = false;
  };
  const showTime = () => {
    if (ending !== null && ending !== code.current().code) {
      ending = null;
      void start();
    }
    const seconds = Math.max(0, secondsLeft());
    const soon = ending === null ? own.next(seconds) : own.waiting(seconds);
    // In a row there is room for the one word only.
    const isRow = label === own.fill;
    setText(element, seconds > SOON || (isRow && ending === null) ? label : isRow ? "…" : soon);
  };
  const element = button(label, start, className);
  element.setAttribute("aria-label", own.label(accountLabel(code.current())));
  return { element, showTime };
}

/** The whole row copies the code. Editing is a second button beside it. */
function accountRow(
  first: AccountView,
  space: string,
  tags: HTMLElement[],
  newCode: NewCode,
  { fill, copied, test }: RowActions,
): Shown {
  const label = tags.length > 0 ? labelledName(first) : accountLabel(first);
  const code = codeOf(first, "code");
  const filling = fill && fillButton(code, fill, "fill", text.fill.fill);
  const below = h("span", { className: "below" });
  let isCopied = false;
  const copyButton = button("", () => use(), "copy");
  const another = newCodeButton(first, newCode, "edit");
  const symbol = h("span", {}, icon("copy"));
  const ask = h("span", { className: "ask" }, words.newCode);
  const showAction = () => {
    const hasCode = code.current().code !== "";
    another.hidden = !hasCode || first.type !== "hotp";
    ask.hidden = hasCode;
    if (filling) filling.element.hidden = !hasCode;
    symbol.replaceChildren(icon(hasCode ? "copy" : "new"));
    isCopied = false;
    copyButton.classList.remove("copied");
    copyButton.title = hasCode ? text.code.copyTitle : words.newCode;
    const heading = hasCode ? words.copyLabel : words.newCodeLabel;
    copyButton.setAttribute("aria-label", heading(label));
  };
  const { heard, copy } = copying(
    () => code.current().code,
    () => {
      copied(first.id);
      isCopied = true;
      symbol.replaceChildren(icon("done"));
      copyButton.classList.add("copied");
      showTime();
    },
    () => {
      showAction();
      showTime();
    },
  );
  const use = () => (code.current().code === "" ? newCode(first.id) : copy());
  copyButton.append(
    h("span", { className: "who" }, ...namesOf(first, space)),
    h("span", { className: "what" }, code.element, ask, below),
    code.ring,
    symbol,
    // On a line of their own, because beside the code there is room for a few letters only.
    ...(tags.length > 0 ? [h("span", { className: "tags" }, ...tags)] : []),
  );
  code.describe(copyButton);
  const update = (fresh: AccountView | undefined) => {
    const before = code.current().code;
    code.update(fresh);
    if (first.type === "hotp" && code.current().code !== before) showAction();
  };
  const showTime = () => {
    const { soon } = code.showTime();
    showBelow(below, isCopied, soon, code.current().nextCode);
    filling?.showTime();
  };
  showAction();
  showTime();
  const element = h(
    "li",
    {},
    copyButton,
    ...(filling ? [filling.element] : []),
    another,
    ...(test ? [testButton(first, test, "edit test")] : []),
    editButton(first, "edit"),
    heard,
  );
  return { id: first.id, element, use, update, showTime };
}

function testButton(account: AccountView, onClick: () => void, className: string): HTMLElement {
  const test = button("", onClick, className);
  test.append(icon("test"));
  test.title = text.tests.test;
  test.setAttribute("aria-label", text.tests.testLabel(labelledName(account)));
  return test;
}

/** For a counter-based account that shows a code already. */
function newCodeButton(account: AccountView, newCode: NewCode, className: string): HTMLElement {
  const another = button("", () => newCode(account.id), className);
  another.append(icon("new"));
  another.title = words.newCode;
  another.setAttribute("aria-label", words.newCodeLabel(accountLabel(account)));
  return another;
}

function codeOf(first: AccountView, className: string) {
  let account = first;
  const element = h("span", { className });
  // Eight digits need a smaller size to fit on the lid.
  element.classList.toggle("long", first.digits === 8);
  const update = (fresh: AccountView | undefined) => {
    if (!fresh) return;
    account = fresh;
    const { code } = account;
    element.textContent = code === "" ? "" : groupDigits(code);
    // Read digit by digit, not as one large number.
    if (code !== "") {
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", [...code].join(" "));
    }
  };
  update(first);
  const ring = timeRing();
  const showTime = () => ring.show(account.codeEndsAt, account.periodSeconds);
  // A button's label replaces what is inside it, so the code is given as its description.
  const describe = (button: HTMLElement) => {
    element.id = `code-${first.id}`;
    button.setAttribute("aria-describedby", element.id);
  };
  return { element, ring: ring.element, update, showTime, describe, current: () => account };
}

/** The line under a code says that it was copied, or shows the next one shortly before the change. */
function showBelow(line: HTMLElement, isCopied: boolean, soon: boolean, nextCode: string): void {
  line.classList.toggle("done", isCopied);
  if (isCopied) setText(line, text.code.copied);
  else setText(line, soon ? words.thenNext(groupDigits(nextCode)) : "");
}

/** The space comes first, because a long account name is cut off at the end. */
const namesOf = ({ issuer, name }: AccountView, space: string) => [
  h("strong", {}, issuer || name),
  h("span", { className: "quiet" }, [space, issuer ? name : ""].filter(Boolean).join(" · ")),
];

function editButton(account: AccountView, className: string): HTMLElement {
  // In a tab, because the popup closes as soon as the user looks something up elsewhere.
  const open = async () => {
    const page = `account/account.html#${account.id}`;
    await chrome.tabs.create({ url: chrome.runtime.getURL(page) });
    window.close();
  };
  const edit = button("", open, className);
  edit.append(icon("edit"));
  edit.title = words.edit;
  edit.setAttribute("aria-label", words.editLabel(accountLabel(account)));
  return edit;
}

/** Leaves an unchanged text alone, because this runs four times a second. */
function setText(element: HTMLElement, value: string): void {
  if (element.textContent !== value) element.textContent = value;
}
