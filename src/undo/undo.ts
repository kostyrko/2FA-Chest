import { accountLabel } from "../core/account";
import { CommandError } from "../shared/errors";
import type { UndoView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { confirmDanger } from "../ui/confirm";
import { button, h } from "../ui/dom";
import { pageFrame } from "../ui/steps";
import { text } from "../ui/text.en";
import { runVaultPage, show } from "../ui/vault-page";

const words = text.undo;
document.title = words.title;

const dateOf = (when: string) =>
  new Date(when).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

const messageFor = (error: unknown) => {
  const code = error instanceof CommandError ? error.code : "failed";
  if (code === "not-found") return words.changed;
  return code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
};

async function showList(done = "", problem = ""): Promise<void> {
  const { version, changes, deleted } = await askBackground("undoList", {});
  const status = h("p", { className: "saved" });
  status.setAttribute("role", "status");
  // Added a moment later, because screen readers announce only what changes.
  if (done !== "") setTimeout(() => status.append(done), 100);
  const notice = h("p", { className: "error" }, problem);
  notice.setAttribute("role", "alert");
  show(
    ...pageFrame(
      words.title,
      "",
      h("p", {}, words.about),
      status,
      notice,
      changes.length > 0
        ? h("ul", { className: "changes" }, ...changes.map((each) => changeRow(each, version)))
        : h("p", {}, words.none),
      ...(deleted.length > 0
        ? [
            h("h2", {}, words.deletedTitle),
            h("p", {}, words.deletedText),
            h("ul", { className: "changes" }, ...deleted.map(deletedRow)),
          ]
        : []),
      h(
        "div",
        { className: "row" },
        button(text.backup.toSettings, () => {
          location.href = chrome.runtime.getURL("settings/settings.html");
        }),
      ),
    ),
  );
}

function changeRow(change: UndoView["changes"][number], version: number): HTMLElement {
  const { action, changedAt, before } = change;
  const subject = action === "undo" ? dateOf(change.subject) : change.subject;
  const label = words.actions[action](subject);
  const back = button(words.back, async () => {
    back.disabled = true;
    try {
      await askBackground("undo", { version, before });
      await showList(words.done);
    } catch (error) {
      await showList("", messageFor(error));
    }
  });
  back.setAttribute("aria-label", words.backLabel(label));
  const time = h("div", { className: "quiet" }, dateOf(changedAt));
  return h("li", {}, h("div", { className: "who" }, h("strong", {}, label), time), back);
}

function deletedRow(account: UndoView["deleted"][number]): HTMLElement {
  const label = accountLabel(account);
  const remove = button(
    words.remove,
    () =>
      confirmDanger({
        title: words.confirm.title(label),
        content: [h("p", {}, words.confirm.text)],
        keep: words.confirm.keep,
        confirm: words.remove,
        onConfirm: async () => {
          try {
            await askBackground("removeForGood", { id: account.id });
            await showList(words.removed(label));
            return undefined;
          } catch (error) {
            return messageFor(error);
          }
        },
      }),
    "danger",
  );
  remove.setAttribute("aria-label", words.removeLabel(label));
  return h("li", {}, h("div", { className: "who" }, h("strong", {}, label)), remove);
}

runVaultPage({
  onOpen: () => showList(),
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
