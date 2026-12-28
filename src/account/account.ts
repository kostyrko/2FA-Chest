import {
  type AccountChanges,
  accountLabel,
  LABELS,
  LONGEST_LABEL,
  type Space,
} from "../core/account";
import { CommandError } from "../shared/errors";
import type { AccountView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { groupDigits } from "../ui/code";
import { codeSettings } from "../ui/code-settings";
import { confirmDanger } from "../ui/confirm";
import { largeCode } from "../ui/copy-code";
import { button, field, h } from "../ui/dom";
import { labelsIn } from "../ui/labels";
import { recordUse } from "../ui/record-use";
import { spaceSelect } from "../ui/space";
import { pageFrame } from "../ui/steps";
import { text } from "../ui/text.en";
import { timeRing } from "../ui/time-ring";
import { undoLast } from "../ui/undo-last";
import { runVaultPage, show } from "../ui/vault-page";
import { explainRejection } from "./rejected";
import { showSecret } from "./secret";
import { siteFields } from "./sites";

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
  const { accounts, spaces } = await askBackground("view", {});
  const account = accounts.find(({ id }) => id === location.hash.slice(1));
  const { workbench } = await askBackground("state", {});
  const known = accounts.flatMap(({ sites }) => sites.map(({ origin }) => origin));
  if (account) showEditor(account, spaces, known, workbench ? accounts : null);
  else showMessage(words.gone);
}

/**
 * `known` are the allowed sites of all accounts. `labelled` are the accounts whose labels are
 * suggested, or null without Workbench.
 */
function showEditor(
  saved: AccountView,
  spaces: Space[],
  known: string[],
  labelled: AccountView[] | null,
): void {
  const space = spaceSelect(spaces, saved.spaceId);
  const issuerInput = h("input", { type: "text", autocomplete: "off", value: saved.issuer });
  const nameInput = h("input", { type: "text", autocomplete: "off", value: saved.name });
  const issuer = field(text.add.issuer, issuerInput);
  const labels = labelled ? labelFields(saved, labelled) : null;
  const sites = siteFields(saved.sites, known);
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
    const before = { environment: "", role: "", ...saved };
    const now = {
      issuer: issuerInput.value.trim(),
      name: nameInput.value.trim(),
      pinned: pinned.checked,
      spaceId: space.value,
      ...codeSettings,
      ...labels?.read(),
    };
    const changed = Object.entries(now).filter(
      ([key, value]) => value !== before[key as keyof typeof now],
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
    const { hash, digits, periodSeconds: seconds } = all;
    const codeChanges = {
      ...(hash ? { hash } : {}),
      ...(digits ? { digits } : {}),
      ...(seconds ? { periodSeconds: seconds } : {}),
    };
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
            largeCode(code, ring.element, () =>
              recordUse({ id: saved.id, action: "copied", site: null }),
            ),
          ),
        ]),
    issuer.box,
    field(text.add.name, nameInput).box,
    ...(spaces.length > 1 ? [h("label", { className: "field" }, text.add.space, space)] : []),
    ...(labels?.boxes ?? []),
    sites.element,
    h("label", { className: "check" }, pinned, words.pinned),
    h(
      "details",
      // Testers change these often.
      { open: labelled !== null },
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
    const allowed = sites.read();
    if (!all || !hasName || !allowed) return;
    if (JSON.stringify(allowed) !== JSON.stringify(saved.sites)) all.sites = allowed;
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
      // A counter-based code tells too little, and asking for one uses it up.
      ...(saved.type === "hotp"
        ? []
        : [button(text.rejected.show, () => explainRejection(saved, open, openAccount))]),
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

function labelFields(saved: AccountView, accounts: AccountView[]) {
  const own = text.workbench;
  const fields = LABELS.map((label) => {
    const known = labelsIn(
      [...accounts, ...own.suggested[label].map((each) => ({ [label]: each }))],
      label,
    );
    const input = h("input", {
      type: "text",
      autocomplete: "off",
      maxLength: LONGEST_LABEL,
      value: saved[label] ?? "",
    });
    const list = h(
      "datalist",
      { id: `known-${label}` },
      ...known.map((value) => h("option", { value })),
    );
    input.setAttribute("list", list.id);
    const { box } = field(own[label], input);
    box.append(list);
    return { label, input, box };
  });
  return {
    boxes: fields.map(({ box }) => box),
    read: () =>
      Object.fromEntries(fields.map(({ label, input }) => [label, input.value.trim()])) as Record<
        (typeof LABELS)[number],
        string
      >,
  };
}

function confirmDelete(account: AccountView): void {
  const label = accountLabel(account);
  confirmDanger({
    title: words.confirm.title(label),
    content: [h("p", {}, words.confirm.text)],
    keep: words.confirm.keep,
    confirm: words.confirm.delete,
    onConfirm: async () => {
      try {
        await askBackground("deleteAccount", { id: account.id });
        showPage(h("p", {}, words.deleted(label)), await undoLast());
        return undefined;
      } catch (error) {
        return messageFor(error);
      }
    },
  });
}

runVaultPage({
  onOpen: openAccount,
  onNoVault: async () => showMessage(words.gone),
});
