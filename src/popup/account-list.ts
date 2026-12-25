import { accountLabel } from "../core/account";
import type { AccountView, VaultView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { groupDigits } from "../ui/code";
import { button, h } from "../ui/dom";
import { text } from "../ui/text.en";

const words = text.list;
/** Under this many seconds, the next code is shown too. */
const SOON = 5;

/** The list of accounts, which keeps its codes current for as long as it is on screen. */
export async function accountList(onAdd: () => void): Promise<HTMLElement> {
  let view: VaultView = await askBackground("view", {});
  const search = h("input", { type: "search", placeholder: words.search, spellcheck: false });
  search.setAttribute("aria-label", words.search);
  const list = h("ul", { className: "accounts" });
  let rows: ReturnType<typeof accountRow>[] = [];

  const draw = () => {
    const query = search.value.trim();
    const found = view.accounts.filter((account) => matches(account, view, query));
    rows = found.map(accountRow);
    if (rows.length > 0) list.replaceChildren(...rows.map((row) => row.element));
    else {
      const message = query === "" ? words.empty : words.nothingFound(query);
      list.replaceChildren(h("li", { className: "none" }, message));
    }
  };
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && search.value.trim() !== "") void rows[0]?.copy();
  });
  draw();

  const page = h(
    "div",
    { className: "list" },
    h(
      "header",
      { className: "row" },
      h("strong", {}, text.appName),
      h("span", { className: "spacer" }),
      button(words.lock, () => askBackground("lock", {})),
    ),
    ...(view.accounts.length > 0 ? [h("div", { className: "search" }, search)] : []),
    list,
    h("footer", { className: "row" }, button(words.add, onAdd)),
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
        for (const row of rows) row.update(fresh.get(row.id));
      } catch {
        // The vault was locked, and the notice about that replaces this list.
      } finally {
        loading = false;
      }
    }
    for (const row of rows) row.showTime();
  };
  const timer = setInterval(tick, 250);
  // Without a search field, the focus goes to the first thing there is to do.
  queueMicrotask(() =>
    (page.querySelector("input") ?? page.querySelector("footer button"))?.focus(),
  );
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

function accountRow(first: AccountView) {
  let account = first;
  const code = h("span", { className: "code" });
  const time = h("span", { className: "time" });
  const copy = async () => {
    await navigator.clipboard.writeText(account.code);
    copyButton.textContent = words.copied;
    setTimeout(() => {
      copyButton.textContent = words.copy;
    }, 1500);
  };
  const copyButton = button(words.copy, copy);
  copyButton.setAttribute("aria-label", words.copyLabel(accountLabel(account)));

  // In a tab, because the popup closes as soon as the user looks something up elsewhere.
  const edit = button(
    "",
    async () => {
      const page = `account/account.html#${account.id}`;
      await chrome.tabs.create({ url: chrome.runtime.getURL(page) });
      window.close();
    },
    "edit",
  );
  edit.title = words.edit;
  edit.setAttribute("aria-label", words.editLabel(accountLabel(account)));

  const showTime = () => {
    const seconds = Math.max(0, Math.ceil((account.codeEndsAt - Date.now()) / 1000));
    const soon = seconds <= SOON;
    const shown = soon
      ? words.leftThen(seconds, groupDigits(account.nextCode))
      : words.left(seconds);
    if (time.textContent !== shown) time.textContent = shown;
    time.classList.toggle("soon", soon);
  };
  const update = (fresh: AccountView | undefined) => {
    if (!fresh) return;
    account = fresh;
    code.textContent = groupDigits(account.code);
    // Read digit by digit, not as one large number.
    code.setAttribute("aria-label", [...account.code].join(" "));
    code.setAttribute("role", "img");
  };
  update(account);
  showTime();

  const element = h(
    "li",
    {},
    h(
      "div",
      { className: "who" },
      h("strong", {}, account.issuer || account.name),
      h("span", { className: "quiet" }, account.issuer ? account.name : ""),
    ),
    h("div", { className: "what" }, code, time),
    copyButton,
    edit,
  );
  return { id: account.id, element, copy, update, showTime };
}
