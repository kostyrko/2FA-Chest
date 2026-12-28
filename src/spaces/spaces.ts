import { accountLabel, type Space } from "../core/account";
import { isNameTaken, LONGEST_SPACE_NAME, SPACE_COLORS, type SpaceChange } from "../core/spaces";
import { CommandError } from "../shared/errors";
import type { VaultView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { confirmDanger } from "../ui/confirm";
import { button, field, h } from "../ui/dom";
import { icon } from "../ui/icons";
import { spaceDot, spaceSelect } from "../ui/space";
import { pageFrame } from "../ui/steps";
import { text } from "../ui/text.en";
import { undoLast } from "../ui/undo-last";
import { runVaultPage, show } from "../ui/vault-page";

const words = text.spaces;
document.title = words.title;

const messageFor = (error: unknown) => {
  const notSaved = error instanceof CommandError && error.code === "not-saved";
  return notSaved ? text.errors["not-saved"] : text.errors.other;
};

/** Returns what went wrong, or nothing. */
async function change(spaceChange: SpaceChange): Promise<string | undefined> {
  try {
    await askBackground("changeSpaces", { change: spaceChange });
    return undefined;
  } catch (error) {
    return messageFor(error);
  }
}

const accountsIn = ({ accounts }: VaultView, space: Space) =>
  accounts.filter(({ spaceId }) => spaceId === space.id);

function alertLine() {
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  return problem;
}

async function showList(done = "", focusOn = "", undo: Node[] = []): Promise<void> {
  const view = await askBackground("view", {});
  const { spaces } = view;
  const status = h("p", { className: "saved" });
  status.setAttribute("role", "status");
  // Added a moment later, because screen readers announce only what changes.
  if (done !== "") setTimeout(() => status.append(done), 100);
  const problem = alertLine();

  const order = (space: Space, to: number, label: string, symbol: "up" | "down") => {
    const move = button(
      "",
      async () => {
        problem.textContent = (await change({ kind: "order", id: space.id, to })) ?? "";
        if (problem.textContent === "") await showList("", label);
      },
      "secondary square",
    );
    move.append(icon(symbol));
    move.title = label;
    move.setAttribute("aria-label", label);
    move.disabled = to < 0 || to >= spaces.length;
    return move;
  };
  const items = spaces.map((space, index) => {
    const edit = button(words.edit, () => showEditor(space, view));
    edit.setAttribute("aria-label", words.editLabel(space.name));
    return h(
      "li",
      {},
      spaceDot(space.color),
      h(
        "div",
        { className: "who" },
        h("strong", {}, space.name),
        h("div", { className: "quiet" }, words.count(accountsIn(view, space).length)),
      ),
      ...(spaces.length > 1
        ? [
            order(space, index - 1, words.up(space.name), "up"),
            order(space, index + 1, words.down(space.name), "down"),
          ]
        : []),
      edit,
    );
  });
  show(
    ...pageFrame(
      words.title,
      "",
      h("p", {}, words.about),
      status,
      ...undo,
      problem,
      h("ul", { className: "spaces" }, ...items),
      h(
        "div",
        { className: "row" },
        button(words.add, () => showNew(view), "primary"),
      ),
    ),
  );
  // The same button again, or the other one at the end of the list.
  const moved = document.querySelector<HTMLButtonElement>(`[aria-label="${CSS.escape(focusOn)}"]`);
  if (moved?.disabled) moved.parentElement?.querySelector<HTMLElement>("button:enabled")?.focus();
  else moved?.focus();
}

/** The name and colour of a space, with the name checked while the page is still open. */
function spaceFields({ spaces }: VaultView, start: { id?: string; name: string; color: string }) {
  const input = h("input", {
    type: "text",
    autocomplete: "off",
    value: start.name,
    maxLength: LONGEST_SPACE_NAME,
  });
  const name = field(words.name, input);
  const choices = SPACE_COLORS.map((color, index) => {
    const choice = h("input", {
      type: "radio",
      name: "color",
      value: color,
      checked: color === start.color,
    });
    choice.style.background = color;
    choice.title = words.colours[index] ?? "";
    choice.setAttribute("aria-label", words.colours[index] ?? "");
    return choice;
  });
  const colours = h(
    "fieldset",
    {},
    h("legend", { className: "quiet" }, words.colour),
    h("div", { className: "colours" }, ...choices),
  );
  return {
    input,
    name: name.box,
    colours,
    read() {
      const value = input.value.trim();
      const isTaken = isNameTaken(spaces, value, start.id);
      name.say(value === "" ? words.problems.empty : isTaken ? words.problems.taken : "");
      if (value === "" || isTaken) return undefined;
      return { name: value, color: choices.find(({ checked }) => checked)?.value ?? start.color };
    },
  };
}

function showNew(view: VaultView): void {
  const used = new Set(view.spaces.map(({ color }) => color));
  const color = SPACE_COLORS.find((each) => !used.has(each)) ?? SPACE_COLORS[0] ?? "";
  const fields = spaceFields(view, { name: "", color });
  const problem = alertLine();
  const save = h("button", { type: "submit", className: "primary" }, words.create);
  const suggestions = words.suggestions
    .filter((name) => !isNameTaken(view.spaces, name))
    .map((name) =>
      button(name, () => {
        fields.input.value = name;
        fields.input.focus();
      }),
    );
  const form = h(
    "form",
    { noValidate: true },
    fields.name,
    ...(suggestions.length > 0 ? [h("div", { className: "row" }, ...suggestions)] : []),
    fields.colours,
    problem,
    h(
      "div",
      { className: "row" },
      save,
      button(text.ask.back, () => showList()),
    ),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const chosen = fields.read();
    if (!chosen) return;
    save.disabled = true;
    problem.textContent = (await change({ kind: "add", ...chosen })) ?? "";
    save.disabled = false;
    if (problem.textContent === "") await showList(words.created(chosen.name));
  });
  show(...pageFrame(words.add, "", form));
  fields.input.focus();
}

function showEditor(space: Space, view: VaultView): void {
  const fields = spaceFields(view, space);
  const problem = alertLine();
  const save = h("button", { type: "submit", className: "primary" }, text.account.save);
  const form = h(
    "form",
    { noValidate: true },
    fields.name,
    fields.colours,
    problem,
    h(
      "div",
      { className: "row" },
      save,
      button(text.ask.back, () => showList()),
    ),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const chosen = fields.read();
    if (!chosen) return;
    save.disabled = true;
    problem.textContent = (await change({ kind: "edit", id: space.id, ...chosen })) ?? "";
    save.disabled = false;
    if (problem.textContent === "") await showList(text.account.saved);
  });
  const isLast = view.spaces.length === 1;
  const count = accountsIn(view, space).length;
  show(
    ...pageFrame(
      words.editTitle,
      "",
      form,
      ...(count < 2 ? [] : [offerOrder(space, view)]),
      ...(isLast || count === 0 ? [] : [moveAccounts(space, view)]),
      h(
        "div",
        { className: "end row" },
        isLast
          ? h("p", { className: "quiet" }, words.last)
          : button(words.delete, () => askDelete(space, view), "danger"),
      ),
    ),
  );
  fields.input.focus();
}

const offerOrder = (space: Space, view: VaultView) =>
  h(
    "section",
    {},
    h("h2", {}, words.order.title),
    h("p", {}, words.order.about),
    h(
      "div",
      { className: "row" },
      button(words.order.change, () => showOrder(space, view)),
    ),
  );

/** Saved in one step, because each saved change takes the place of one that can be undone. */
function showOrder(space: Space, view: VaultView): void {
  const own = words.order;
  const accounts = accountsIn(view, space);
  const problem = alertLine();
  const list = h("ul", { className: "spaces" });
  const heard = h("p", { className: "only-heard" });
  heard.setAttribute("role", "status");

  const draw = () => {
    const items = accounts.map((account, index) => {
      const label = accountLabel(account);
      const arrow = (to: number, name: string, symbol: "up" | "down") => {
        const move = button(
          "",
          () => {
            accounts.splice(to, 0, ...accounts.splice(index, 1));
            draw();
            heard.textContent = own.place(label, to + 1, accounts.length);
            // The same arrow again, or the other one at the end of the list.
            const arrows = [...(list.children[to]?.querySelectorAll("button") ?? [])];
            const same = arrows[symbol === "up" ? 0 : 1];
            (same?.disabled ? arrows.find((each) => !each.disabled) : same)?.focus();
          },
          "secondary square",
        );
        move.append(icon(symbol));
        move.title = name;
        move.setAttribute("aria-label", name);
        move.disabled = accounts[to]?.pinned !== account.pinned;
        return move;
      };
      return h(
        "li",
        {},
        h("div", { className: "who" }, h("strong", {}, label)),
        ...(account.pinned ? [h("span", { className: "quiet" }, own.isPinned)] : []),
        arrow(index - 1, words.up(label), "up"),
        arrow(index + 1, words.down(label), "down"),
      );
    });
    list.replaceChildren(...items);
  };
  draw();
  const save = button(
    own.save,
    async () => {
      save.disabled = true;
      try {
        const ids = accounts.map(({ id }) => id);
        const order = { kind: "order-accounts", id: space.id, accounts: ids } as const;
        await askBackground("changeSpaces", { change: order });
        await showList(own.saved);
      } catch (error) {
        const isOld = error instanceof CommandError && error.code === "invalid";
        problem.textContent = isOld ? own.changed : messageFor(error);
        save.disabled = false;
      }
    },
    "primary",
  );
  const isSplit = new Set(accounts.map(({ pinned }) => pinned)).size > 1;
  show(
    ...pageFrame(
      own.title,
      view.spaces.length > 1 ? space.name : "",
      h("p", {}, own.about, ...(isSplit ? [` ${own.pinned}`] : [])),
      list,
      heard,
      problem,
      h(
        "div",
        { className: "row" },
        save,
        button(text.ask.back, () => showEditor(space, view)),
      ),
    ),
  );
}

function moveAccounts(space: Space, view: VaultView): HTMLElement {
  const others = view.spaces.filter(({ id }) => id !== space.id);
  const target = spaceSelect(others, others[0]?.id ?? null);
  target.setAttribute("aria-label", words.moveTo);
  const problem = alertLine();
  const boxes = accountsIn(view, space).map((account) => ({
    id: account.id,
    box: h("input", { type: "checkbox" }),
    label: accountLabel(account),
  }));
  const move = button(words.move, async () => {
    const accounts = boxes.filter(({ box }) => box.checked).map(({ id }) => id);
    if (accounts.length === 0) {
      problem.textContent = words.problems.none;
      return;
    }
    move.disabled = true;
    const to = target.value;
    problem.textContent = (await change({ kind: "move-accounts", accounts, to })) ?? "";
    move.disabled = false;
    const name = others.find(({ id }) => id === to)?.name ?? "";
    if (problem.textContent === "") await showList(words.moved(accounts.length, name));
  });
  return h(
    "section",
    {},
    h("h2", {}, words.moveTitle),
    h(
      "div",
      { className: "accounts" },
      ...boxes.map(({ box, label }) => h("label", { className: "check" }, box, label)),
    ),
    problem,
    h("div", { className: "row" }, h("span", {}, words.moveTo), target, move),
  );
}

function askDelete(space: Space, view: VaultView): void {
  const count = accountsIn(view, space).length;
  const others = view.spaces.filter(({ id }) => id !== space.id);
  const target = spaceSelect(others, others[0]?.id ?? null);
  target.setAttribute("aria-label", words.moveTo);
  const radio = (checked: boolean) => h("input", { type: "radio", name: "accounts", checked });
  const [keep, drop] = [radio(true), radio(false)];
  const warning = h("p", { hidden: true }, h("strong", {}, words.dropWarning));
  for (const each of [keep, drop]) {
    each.addEventListener("change", () => {
      warning.hidden = !drop.checked;
      target.disabled = drop.checked;
    });
  }
  confirmDanger({
    title: words.confirm(space.name),
    content:
      count === 0
        ? [h("p", {}, words.isEmpty)]
        : [
            h("p", {}, words.has(count)),
            h("label", { className: "check" }, keep, words.keepAccounts),
            target,
            h("label", { className: "check" }, drop, words.dropAccounts(count)),
            warning,
          ],
    keep: text.account.confirm.keep,
    confirm: text.account.confirm.delete,
    onConfirm: async () => {
      const moveTo = count > 0 && drop.checked ? null : target.value;
      const problem = await change({ kind: "delete", id: space.id, moveTo });
      if (problem === undefined) {
        // Once undone, the list has the space again.
        const undo = await undoLast(() => showList(text.undo.undone));
        await showList(words.deleted(space.name), "", [undo]);
      }
      return problem;
    },
  });
}

runVaultPage({
  onOpen: () => showList(),
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
