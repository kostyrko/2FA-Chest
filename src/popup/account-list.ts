import { accountLabel } from "../core/account";
import type { AccountView, VaultView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { groupDigits } from "../ui/code";
import { button, h } from "../ui/dom";
import { icon } from "../ui/icons";
import { text } from "../ui/text.en";

const words = text.list;
/** Under this many seconds, the next code is shown too. */
const SOON = 5;
/** How long a copy button says that it worked, in milliseconds. */
const COPIED = 1800;

/** One account on screen, in the list or on the lid. */
interface Shown {
  id: string;
  element: HTMLElement;
  copy: () => Promise<void>;
  update: (fresh: AccountView | undefined) => void;
  showTime: () => void;
}

/** The list of accounts, which keeps its codes current for as long as it is on screen. */
export async function accountList(onAdd: () => void): Promise<HTMLElement> {
  let view: VaultView = await askBackground("view", {});
  const search = h("input", { type: "search", placeholder: words.search, spellcheck: false });
  search.setAttribute("aria-label", words.search);
  const list = h("ul", { className: "accounts" });
  const lock = button("", () => askBackground("lock", {}), "on-lid");
  lock.append(icon("lock"), words.lock);
  const settings = button("", () => chrome.runtime.openOptionsPage(), "on-lid square");
  settings.append(icon("settings"));
  settings.title = words.settings;
  settings.setAttribute("aria-label", words.settings);
  const add = button("", onAdd);
  add.append(icon("add"), words.add);
  const lid = h("header", { className: "lid" });
  const top = h(
    "div",
    { className: "row" },
    h("strong", {}, text.appName),
    h("span", { className: "spacer" }),
    settings,
    lock,
  );
  let onLid: Shown | undefined;
  let rows: Shown[] = [];

  const draw = () => {
    const query = search.value.trim();
    // The keeper puts the pinned accounts first. A search looks through all of them alike.
    const first = view.accounts[0];
    onLid = query === "" && first?.pinned ? pinnedAccount(first) : undefined;
    lid.replaceChildren(top, ...(onLid ? [onLid.element] : []));
    lid.classList.toggle("has-latch", onLid !== undefined);
    const found = view.accounts.filter(
      (account) => account.id !== onLid?.id && matches(account, view, query),
    );
    rows = found.map(accountRow);
    if (rows.length > 0) list.replaceChildren(...rows.map((row) => row.element));
    else {
      const message = query === "" ? words.empty : words.nothingFound(query);
      list.replaceChildren(...(onLid ? [] : [h("li", { className: "none" }, message)]));
    }
  };
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && search.value.trim() !== "") void rows[0]?.copy();
  });
  draw();

  const page = h(
    "div",
    { className: "screen" },
    lid,
    ...(view.accounts.length > 0
      ? [h("div", { className: "search" }, icon("search"), search)]
      : []),
    list,
    h("footer", {}, add),
  );

  let loading = false;
  const tick = async () => {
    if (!page.isConnected) {
      clearInterval(timer);
      return;
    }
    const now = Date.now();
    if (view.accounts.some(({ codeEndsAt }) => codeEndsAt <= now) && !loading) {
      loading = true;
      try {
        view = await askBackground("view", {});
        const fresh = new Map(view.accounts.map((account) => [account.id, account]));
        for (const each of shown()) each.update(fresh.get(each.id));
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
  queueMicrotask(() => (page.querySelector("input") ?? add).focus());
  return page;
}

function matches(account: AccountView, view: VaultView, query: string): boolean {
  const space = view.spaces.find(({ id }) => id === account.spaceId)?.name ?? "";
  const searched = `${account.issuer} ${account.name} ${space}`.toLocaleLowerCase();
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((word) => searched.includes(word));
}

/** The first pinned account, with its code on the lid and copying as the main action. */
function pinnedAccount(first: AccountView): Shown {
  const code = codeOf(first, "code large");
  const time = h("span", { className: "time" });
  const next = h("div", { className: "next soon" });
  const latch = button(words.copyCode, () => copy(), "primary");
  latch.setAttribute("aria-label", words.copyCodeLabel(accountLabel(first)));
  const { heard, copy } = copying(
    code.current,
    () => {
      latch.textContent = words.copied;
    },
    () => {
      latch.textContent = words.copyCode;
    },
  );
  const element = h(
    "div",
    {},
    h(
      "div",
      { className: "pinned" },
      h("div", { className: "row" }, ...namesOf(first), time),
      h(
        "div",
        { className: "row" },
        code.element,
        h("span", { className: "spacer" }),
        editButton(first, "on-lid square"),
      ),
      next,
    ),
    h("div", { className: "latch" }, latch),
    heard,
  );
  const showTime = () => {
    const { seconds, soon } = code.timeLeft();
    setText(time, words.left(seconds));
    time.classList.toggle("soon", soon);
    setText(next, soon ? words.thenNext(groupDigits(code.current().nextCode)) : "");
  };
  showTime();
  return { id: first.id, element, copy, update: code.update, showTime };
}

/** The whole row copies the code. Editing is a second button beside it. */
function accountRow(first: AccountView): Shown {
  const code = codeOf(first, "code");
  const time = h("span", { className: "time" });
  const copyButton = button("", () => copy(), "copy");
  const symbol = h("span", {}, icon("copy"));
  const { heard, copy } = copying(
    code.current,
    () => {
      symbol.replaceChildren(icon("done"));
      copyButton.classList.add("copied");
    },
    () => {
      symbol.replaceChildren(icon("copy"));
      copyButton.classList.remove("copied");
    },
  );
  copyButton.append(
    h("span", { className: "who" }, ...namesOf(first)),
    h("span", { className: "what" }, code.element, time),
    symbol,
  );
  copyButton.setAttribute("aria-label", words.copyLabel(accountLabel(first)));
  // The label replaces what is inside the button, so the code is given as its description.
  code.element.id = `code-${first.id}`;
  copyButton.setAttribute("aria-describedby", code.element.id);
  const showTime = () => {
    const { seconds, soon } = code.timeLeft();
    const { nextCode } = code.current();
    setText(time, soon ? words.leftThen(seconds, groupDigits(nextCode)) : "");
  };
  showTime();
  const element = h("li", {}, copyButton, editButton(first, "edit"), heard);
  return { id: first.id, element, copy, update: code.update, showTime };
}

function codeOf(first: AccountView, className: string) {
  let account = first;
  const element = h("span", { className });
  // Eight digits need a smaller size to fit on the lid.
  element.classList.toggle("long", first.digits === 8);
  element.setAttribute("role", "img");
  const update = (fresh: AccountView | undefined) => {
    if (!fresh) return;
    account = fresh;
    element.textContent = groupDigits(account.code);
    // Read digit by digit, not as one large number.
    element.setAttribute("aria-label", [...account.code].join(" "));
  };
  update(first);
  const timeLeft = () => {
    const seconds = Math.max(0, Math.ceil((account.codeEndsAt - Date.now()) / 1000));
    return { seconds, soon: seconds <= SOON };
  };
  return { element, update, timeLeft, current: () => account };
}

function copying(current: () => AccountView, onCopied: () => void, onOver: () => void) {
  const heard = h("span", { className: "only-heard" });
  heard.setAttribute("role", "status");
  let over: ReturnType<typeof setTimeout> | undefined;
  const copy = async () => {
    await navigator.clipboard.writeText(current().code);
    heard.textContent = words.copied;
    onCopied();
    clearTimeout(over);
    over = setTimeout(() => {
      heard.textContent = "";
      onOver();
    }, COPIED);
  };
  return { heard, copy };
}

const namesOf = ({ issuer, name }: AccountView) => [
  h("strong", {}, issuer || name),
  h("span", { className: "quiet" }, issuer ? name : ""),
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
