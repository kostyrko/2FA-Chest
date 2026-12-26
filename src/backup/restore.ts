import { accountLabel, LABELS } from "../core/account";
import type { RestoreChoice } from "../core/restore";
import { CommandError } from "../shared/errors";
import type { AccountSummary, RestorePreview } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { siteLabel } from "../ui/address";
import { confirmDanger } from "../ui/confirm";
import { button, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import { undoLast } from "../ui/undo-last";
import { runVaultPage } from "../ui/vault-page";
import { fileForm } from "./file-form";

const words = text.restore;
document.title = words.title;

const toSettings = (label: string) =>
  button(label, () => {
    location.href = chrome.runtime.getURL("settings/settings.html");
  });

function openFile(problem = ""): void {
  const form = fileForm({
    submit: words.open,
    allowsKey: true,
    onSubmit: async (request) => {
      const preview = await askBackground("openBackup", request);
      const { accounts } = await askBackground("view", {});
      if (form.isConnected) showPreview(preview, accounts.length === 0);
    },
    other: toSettings(text.ask.back),
  });
  const notice = h("p", { className: "error" }, problem);
  notice.setAttribute("role", "alert");
  showStep(words.title, "", notice, h("p", {}, words.intro), form);
}

const nameOf = (account: AccountSummary) => accountLabel(account) || words.preview.noName;

const names = (accounts: AccountSummary[]) =>
  h("ul", {}, ...accounts.map((account) => h("li", {}, nameOf(account))));

function showPreview(preview: RestorePreview, isEmpty: boolean): void {
  const own = words.preview;
  const { token, space, added, changed, same, lost } = preview;
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const choices = changed.map((each) => ({ id: each.id, ...versions(each) }));
  const merge = button(
    isEmpty ? own.restore : own.merge,
    async () => {
      merge.disabled = true;
      const takeFromFile = choices.filter(({ isFromFile }) => isFromFile()).map(({ id }) => id);
      problem.textContent = (await run({ token, mode: "merge", takeFromFile })) ?? "";
      merge.disabled = false;
    },
    "primary",
  );
  const replace = button(space === null ? own.replace : own.replaceSpace, () =>
    confirmDanger({
      title: space === null ? words.confirm.title : words.confirm.titleSpace(space),
      content: [
        h("p", {}, space === null ? words.confirm.text : words.confirm.textSpace),
        ...(lost.length > 0
          ? [h("p", {}, h("strong", {}, words.confirm.lost(lost.length))), names(lost)]
          : []),
      ],
      keep: words.confirm.keep,
      confirm: words.confirm.confirm,
      onConfirm: () => run({ token, mode: "replace" }),
    }),
  );
  const when = new Date(preview.createdAt);
  const date = when.toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });
  const group = (title: string, about: string, ...content: Node[]) =>
    h("section", {}, h("h2", {}, title), h("p", {}, about), ...content);
  showStep(
    own.title,
    "",
    h("p", {}, own.madeOn(date), ...(space === null || isEmpty ? [] : [` ${own.space(space)}`])),
    ...(added.length > 0 ? [group(own.added(added.length), own.addedText, names(added))] : []),
    ...(changed.length > 0
      ? [
          group(
            own.changed(changed.length),
            own.changedText,
            ...choices.map(({ element }) => element),
          ),
        ]
      : []),
    ...(same > 0 ? [group(own.same(same), own.sameText)] : []),
    problem,
    h("div", { className: "row" }, merge, ...(isEmpty ? [] : [replace]), toSettings(own.cancel)),
  );

  /** Returns what went wrong, or nothing. */
  async function run(choice: RestoreChoice & { token: string }): Promise<string | undefined> {
    try {
      const result = await askBackground("restore", choice);
      const { accounts } = await askBackground("view", {});
      const hasCounted = accounts.some(({ type }) => type === "hotp");
      const undo = await undoLast();
      const isMerge = choice.mode === "merge";
      showDone(
        isMerge ? words.done.merged(result.added, result.changed) : words.done.replaced,
        hasCounted,
        // Without a change there is nothing of this restore to undo.
        isMerge && result.added + result.changed === 0 ? [] : [undo],
      );
    } catch (error) {
      const code = error instanceof CommandError ? error.code : "failed";
      if (code === "not-found") openFile(words.again);
      else if (code !== "locked") {
        return code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
      }
    }
    return undefined;
  }
}

/** Both versions of one account. The vault's own is chosen until the user says otherwise. */
function versions({ id, mine, saved, hasOtherSecret }: RestorePreview["changed"][number]) {
  const own = words.preview;
  const version = (label: string, account: AccountSummary, checked: boolean, note: string) => {
    const input = h("input", { type: "radio", name: `version-${id}`, checked });
    const settings = own.settings(account.hash, account.digits, account.periodSeconds);
    const about = h(
      "span",
      {},
      h("strong", {}, label),
      h("br"),
      [
        nameOf(account),
        ...LABELS.map((label) => account[label]),
        // Without them, two versions could look the same although they are not.
        ...account.sites.map(({ origin }) => siteLabel(origin)),
      ]
        .filter(Boolean)
        .join(", "),
      h("br"),
      h("span", { className: "quiet" }, [settings, note].filter(Boolean).join(", ")),
    );
    return { input, element: h("label", { className: "check" }, input, about) };
  };
  const first = version(own.mine, mine, true, "");
  const second = version(own.saved, saved, false, hasOtherSecret ? own.otherSecret : "");
  const legend = h("legend", { className: "only-heard" }, nameOf(mine));
  return {
    element: h("fieldset", { className: "tray" }, legend, first.element, second.element),
    isFromFile: () => second.input.checked,
  };
}

function showDone(message: string, hasCounted: boolean, undo: Node[]): void {
  const status = h("p", { className: "saved" }, message);
  status.setAttribute("role", "status");
  showStep(
    words.done.title,
    "",
    status,
    ...undo,
    ...(hasCounted ? [h("p", {}, words.done.counted)] : []),
    h("p", {}, words.done.keep),
    h("div", { className: "row" }, toSettings(text.backup.toSettings)),
  );
}

runVaultPage({
  onOpen: async () => openFile(),
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
