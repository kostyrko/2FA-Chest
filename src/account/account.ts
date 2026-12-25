import { type AccountChanges, accountLabel } from "../core/account";
import { CommandError } from "../shared/errors";
import type { AccountView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { groupDigits } from "../ui/code";
import { codeSettings } from "../ui/code-settings";
import { largeCode } from "../ui/copy-code";
import { button, field, h } from "../ui/dom";
import { pageFrame } from "../ui/steps";
import { text } from "../ui/text.en";
import { timeRing } from "../ui/time-ring";
import { runVaultPage, show } from "../ui/vault-page";
import { showSecret } from "./secret";

const words = text.account;
document.title = words.title;

const showPage = (...content: Node[]) => show(...pageFrame(words.title, "", ...content));
const showMessage = (message: string) => showPage(h("p", {}, message));

const messageFor = (error: unknown) => {
  const code = error instanceof CommandError ? error.code : "failed";
  if (code === "not-found") return words.gone;
  return code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
};

async function openAccount(): Promise<void> {
  const { accounts } = await askBackground("view", {});
  const account = accounts.find(({ id }) => id === location.hash.slice(1));
  if (account) showEditor(account);
  else showMessage(words.gone);
}

function showEditor(saved: AccountView): void {
  const issuerInput = h("input", { type: "text", autocomplete: "off", value: saved.issuer });
  const nameInput = h("input", { type: "text", autocomplete: "off", value: saved.name });
  const issuer = field(text.add.issuer, issuerInput);
  const pinned = h("input", { type: "checkbox", checked: saved.pinned });
  const settings = codeSettings("editing", saved);
  const code = h("span", { className: "code large" });
  const hint = h("p", { className: "quiet" }, words.settingsHint);
  const status = h("p", { className: "saved" });
  status.setAttribute("role", "status");
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const save = h("button", { type: "submit", className: "primary" }, words.save);

  /** Only the differences, or undefined while the code settings make no sense. */
  const changes = (): AccountChanges | undefined => {
    const chosen = settings.read();
    if (!chosen) return undefined;
    // The counter is not on this page. It goes on from where it is.
    const { counter: _, ...codeSettings } = chosen;
    const now = {
      issuer: issuerInput.value.trim(),
      name: nameInput.value.trim(),
      pinned: pinned.checked,
      ...codeSettings,
    };
    const changed = Object.entries(now).filter(
      ([key, value]) => value !== saved[key as keyof typeof now],
    );
    return Object.fromEntries(changed);
  };

  let codeEndsAt = 0;
  let { periodSeconds } = saved;
  const ring = timeRing();
  let asked = 0;
  const showCode = async () => {
    if (saved.type === "hotp") return;
    const all = changes();
    const mine = ++asked;
    if (!all) {
      code.textContent = "";
      return;
    }
    // The names are not needed for a code, and one of them may be half typed.
    const { issuer: _, name: __, pinned: ___, ...codeChanges } = all;
    const isChanged = Object.keys(codeChanges).length > 0;
    hint.textContent = isChanged ? words.settingsChanged : words.settingsHint;
    const request = { id: saved.id, changes: codeChanges };
    // Until the answer comes, no code is better than one with the old settings.
    codeEndsAt = Number.POSITIVE_INFINITY;
    try {
      const preview = await askBackground("previewCode", request);
      if (mine !== asked) return;
      code.textContent = groupDigits(preview.code);
      codeEndsAt = preview.codeEndsAt;
      periodSeconds = codeChanges.periodSeconds ?? saved.periodSeconds;
      ring.show(codeEndsAt, periodSeconds);
    } catch (error) {
      if (mine !== asked) return;
      code.textContent = "";
      problem.textContent = messageFor(error);
    }
  };

  const form = h(
    "form",
    { noValidate: true },
    // First, because a change of the code settings below shows here.
    ...(saved.type === "hotp"
      ? []
      : [
          h(
            "div",
            { className: "tray" },
            h("p", { className: "quiet" }, text.add.codeNow),
            largeCode(code, ring.element),
          ),
        ]),
    issuer.box,
    field(text.add.name, nameInput).box,
    h("label", { className: "check" }, pinned, words.pinned),
    h(
      "details",
      {},
      h("summary", {}, words.codeSettings),
      h("div", { className: "settings" }, ...settings.fields),
      hint,
    ),
    problem,
    h("div", { className: "row" }, save, status),
  );
  form.addEventListener("input", (event) => {
    status.textContent = problem.textContent = "";
    const isSetting = (event.target as Element).closest("details") !== null;
    if (isSetting) {
      code.textContent = "";
      void showCode();
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const all = changes();
    const hasName = `${issuerInput.value}${nameInput.value}`.trim() !== "";
    issuer.say(hasName ? "" : text.add.problems.name);
    if (!all || !hasName) return;
    save.disabled = true;
    try {
      await askBackground("editAccount", { id: saved.id, changes: all });
      Object.assign(saved, all);
      status.textContent = words.saved;
      void showCode();
    } catch (error) {
      problem.textContent = messageFor(error);
    }
    save.disabled = false;
  });

  const page = pageFrame(
    words.title,
    "",
    form,
    h(
      "div",
      { className: "end row" },
      // What the user has typed so far is still there afterwards.
      button(text.secret.show, () => showSecret(saved, open)),
      button(words.delete, () => confirmDelete(saved), "danger"),
    ),
  );
  const open = () => {
    show(...page);
    issuerInput.focus();
    void showCode();
    const timer = setInterval(() => {
      if (!code.isConnected) clearInterval(timer);
      else if (codeEndsAt <= Date.now()) void showCode();
      else ring.show(code.textContent === "" ? null : codeEndsAt, periodSeconds);
    }, 250);
  };
  open();
}

function confirmDelete(account: AccountView): void {
  const label = accountLabel(account);
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const title = h("h2", { id: "confirm-title" }, words.confirm.title(label));
  const remove = button(
    words.confirm.delete,
    async () => {
      remove.disabled = true;
      try {
        await askBackground("deleteAccount", { id: account.id });
        showMessage(words.deleted(label));
      } catch (error) {
        problem.textContent = messageFor(error);
        remove.disabled = false;
      }
    },
    "danger",
  );
  const dialog: HTMLDialogElement = h(
    "dialog",
    {},
    title,
    h("p", {}, words.confirm.text),
    h("p", {}, h("strong", {}, words.confirm.noUndo)),
    problem,
    h(
      "div",
      { className: "row" },
      button(words.confirm.keep, () => dialog.close()),
      remove,
    ),
  );
  dialog.setAttribute("aria-labelledby", title.id);
  dialog.addEventListener("close", () => dialog.remove());
  // Inside the page's content, so that locking removes it too.
  document.querySelector(".end")?.append(dialog);
  dialog.showModal();
}

runVaultPage({
  onOpen: openAccount,
  onNoVault: async () => showMessage(words.gone),
});
