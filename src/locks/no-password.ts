import type { NewPasskey } from "../shared/messages";
import { button, h } from "../ui/dom";
import { makePasskey, PasskeyError, type PasskeySystem } from "../ui/passkey";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import { messageFor } from "./ask-proof";

export interface NoPasswordStep {
  corner: string;
  /** Offered as the safer way, if this computer has it. */
  system: PasskeySystem | null;
  onPasskey: () => void;
  /** The user has read the warning and wants no lock at all. */
  onNoLocks: () => Promise<void>;
  onBack: () => void;
  /** Said in Settings, if there is a recovery key that stops working. */
  losesKey?: boolean;
}

/** The choice between a passkey and nothing. The danger of nothing is said before it. */
export function showNoPassword(step: NoPasswordStep): void {
  const own = text.noPassword;
  const { system } = step;
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const understood = h("input", { type: "checkbox" });
  const back = button(text.ask.back, step.onBack);
  const open = button(
    own.confirm,
    async () => {
      open.disabled = back.disabled = understood.disabled = true;
      problem.textContent = "";
      try {
        await step.onNoLocks();
      } catch (error) {
        problem.textContent = messageFor(error);
        open.disabled = back.disabled = understood.disabled = false;
      }
    },
    "danger",
  );
  open.disabled = true;
  understood.addEventListener("change", () => {
    open.disabled = !understood.checked;
  });
  showStep(
    own.title,
    step.corner,
    ...(system
      ? [
          h("h2", {}, own.passkeyTitle(system.name)),
          h("p", {}, own.passkeyText(system.name)),
          ...(system.isBeta ? [h("p", { className: "quiet" }, text.passkey.beta)] : []),
          h("div", {}, button(own.usePasskey(system.name), step.onPasskey, "primary")),
        ]
      : []),
    h("h2", { className: system ? "end" : "" }, own.noneTitle),
    h("p", {}, h("strong", {}, own.danger), own.dangerText),
    h("ul", {}, ...own.points.map((point) => h("li", {}, point))),
    ...(step.losesKey ? [h("p", {}, own.losesKey)] : []),
    h("label", { className: "check" }, understood, own.understood),
    problem,
    h("div", { className: "row" }, open, back),
  );
}

export interface MakePasskeyStep {
  corner: string;
  /** Gets a passkey that was used once and gave its secret. */
  onMade: (passkey: NewPasskey) => Promise<void> | void;
  onBack: () => void;
}

export function showMakePasskey(step: MakePasskeyStep): void {
  const own = text.passkey;
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(text.ask.back, step.onBack);
  const make = button(
    own.make.start,
    async () => {
      make.disabled = back.disabled = true;
      make.textContent = own.waiting;
      problem.textContent = "";
      try {
        const passkey = await makePasskey();
        // The vault may have been locked meanwhile, and its page shows that.
        if (make.isConnected) await step.onMade(passkey);
      } catch (error) {
        problem.textContent =
          error instanceof PasskeyError ? own.problems[error.problem] : messageFor(error);
        make.disabled = back.disabled = false;
        make.textContent = own.make.again;
      }
    },
    "primary",
  );
  showStep(
    own.make.title,
    step.corner,
    h("p", {}, own.make.steps),
    h("p", {}, own.make.synced),
    problem,
    h("div", { className: "row" }, make, back),
  );
}
