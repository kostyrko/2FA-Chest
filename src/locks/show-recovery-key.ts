import { button, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";

const words = text.recoveryKey;

export interface RecoveryKeyStep {
  /** Shown in the corner of the lid, such as the number of the step. */
  corner: string;
  intro: () => Node[];
  key: string;
  nextLabel: string;
  /** Gets an error message to show if the step could not be finished. */
  onStored: () => Promise<string | undefined>;
  onBack: () => void;
  /** Left out where going on without a key makes no sense. */
  onSkip?: () => void;
  /** Set if there is no password, only this passkey. Then the key is the only way back. */
  passkeyName?: string;
}

/** Shows a new recovery key once. It is not kept anywhere, so the user has to store it. */
export function showRecoveryKey(step: RecoveryKeyStep): void {
  const { key, onSkip } = step;
  const lines = (key.match(/.{1,15}/g) ?? []).map((line) => h("span", {}, line));
  const shown = h("p", { className: "tray recovery-key" }, ...lines);
  const copy = button(words.copy, async () => {
    await navigator.clipboard.writeText(key);
    copy.textContent = words.copied;
  });
  const stored = h("input", { type: "checkbox" });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(words.back, step.onBack);
  const next = button(
    step.nextLabel,
    async () => {
      next.disabled = back.disabled = stored.disabled = true;
      problem.textContent = "";
      problem.textContent = (await step.onStored()) ?? "";
      next.disabled = back.disabled = stored.disabled = false;
    },
    "primary",
  );
  next.disabled = true;
  stored.addEventListener("change", () => {
    next.disabled = !stored.checked;
  });
  showStep(
    words.title,
    step.corner,
    ...step.intro(),
    h("p", { className: "print-only" }, words.printed),
    h("p", {}, step.passkeyName ? words.introPasskey(step.passkeyName) : words.intro),
    shown,
    h(
      "div",
      { className: "row" },
      button(words.print, () => window.print()),
      copy,
    ),
    h("p", {}, h("strong", {}, words.keepAway), words.warning),
    h("label", { className: "check" }, stored, words.stored),
    problem,
    h("div", { className: "row" }, next, back),
    ...(onSkip ? [button(words.skip, onSkip, "link")] : []),
  );
}
