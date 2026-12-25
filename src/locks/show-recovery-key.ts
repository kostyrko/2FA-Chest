import { button, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";

const words = text.recoveryKey;

export interface RecoveryKeyStep {
  intro: () => Node[];
  key: string;
  nextLabel: string;
  /** Gets an error message to show if the step could not be finished. */
  onStored: () => Promise<string | undefined>;
  onBack: () => void;
  /** Left out where going on without a key makes no sense. */
  onSkip?: () => void;
}

/** Shows a new recovery key once. It is not kept anywhere, so the user has to store it. */
export function showRecoveryKey(step: RecoveryKeyStep): void {
  const { key, onSkip } = step;
  // Three groups in each line are easier to copy by hand than one long line.
  const lines = (key.match(/.{1,15}/g) ?? []).map((line) => h("span", {}, line));
  const shown = h("p", { className: "passphrase recovery-key" }, ...lines);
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
    ...step.intro(),
    h("p", { className: "print-only" }, words.printed),
    h("p", {}, words.intro),
    shown,
    h(
      "div",
      { className: "row" },
      button(words.print, () => window.print()),
      copy,
    ),
    h("p", {}, words.warning),
    h("label", { className: "check" }, stored, words.stored),
    problem,
    h("div", { className: "row" }, next, back),
    ...(onSkip ? [h("div", {}, button(words.skip, onSkip, "link"))] : []),
  );
}
