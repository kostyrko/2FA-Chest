import { CommandError } from "../shared/errors";
import type { Proof } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { countDown } from "../ui/count-down";
import { button, field, h } from "../ui/dom";
import { askPasskey, PasskeyError, passkeyName } from "../ui/passkey";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import type { PasskeyPlace } from "../vault/encryption";

const words = text.ask;

export interface ProofQuestion {
  title: string;
  /** What will happen, if this step already does it. */
  explanation?: string;
  confirm?: string;
  isDangerous?: boolean;
  /** Fails with `wrong-password` or `wait` if the password was not accepted. */
  onProof: (proof: Proof) => Promise<void>;
  onBack: () => void;
}

/**
 * Asks for the password again, or for the passkey if there is no password. Someone may have
 * found the vault open. Without any lock, only a step that already does something is shown.
 */
export async function askProof(question: ProofQuestion): Promise<void> {
  const { hasPassword, passkey } = await askBackground("state", {});
  if (hasPassword) askPassword(question);
  else if (passkey) askForPasskey(question, passkey, await passkeyName());
  else if (question.explanation) askNothing(question);
  else await question.onProof({});
}

function askForPasskey(question: ProofQuestion, place: PasskeyPlace, name: string): void {
  const label = question.confirm ?? words.next;
  confirmStep(question, words.withPasskey(name), label, async () => {
    await question.onProof({ passkeySecret: await askPasskey(place) });
  });
}

const askNothing = (question: ProofQuestion) =>
  confirmStep(question, "", question.confirm ?? words.next, () => question.onProof({}));

function confirmStep(
  question: ProofQuestion,
  note: string,
  label: string,
  onConfirm: () => Promise<void>,
): void {
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(words.back, question.onBack);
  const next = button(
    label,
    async () => {
      next.disabled = back.disabled = true;
      problem.textContent = "";
      try {
        await onConfirm();
      } catch (error) {
        problem.textContent = messageFor(error);
        next.disabled = back.disabled = false;
      }
    },
    question.isDangerous ? "danger" : "primary",
  );
  const lines = [question.explanation, note].filter((line) => line);
  showStep(
    question.title,
    "",
    ...lines.map((line) => h("p", {}, line ?? "")),
    problem,
    h("div", { className: "row" }, next, back),
  );
}

function askPassword(question: ProofQuestion): void {
  const input = h("input", { type: "password", autocomplete: "current-password" });
  const password = field(words.field, input);
  const className = question.isDangerous ? "danger" : "primary";
  const next = h("button", { type: "submit", className }, question.confirm ?? words.next);
  const back = button(words.back, question.onBack);
  const form = h("form", {}, password.box, h("div", { className: "row" }, next, back));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (input.value === "" || next.disabled) return;
    next.disabled = back.disabled = true;
    password.say("");
    try {
      await question.onProof({ password: input.value });
    } catch (error) {
      password.say(messageFor(error));
      input.value = "";
      next.disabled = back.disabled = false;
      const { waitUntil } = await askBackground("state", {});
      if (waitUntil !== null) countDown(next, waitUntil);
      input.focus();
    }
  });
  const { explanation } = question;
  showStep(question.title, "", ...(explanation ? [h("p", {}, explanation)] : []), form);
  input.focus();
}

export function messageFor(error: unknown): string {
  if (error instanceof PasskeyError) return text.passkey.notConfirmed;
  const code = error instanceof CommandError ? error.code : "failed";
  if (code === "wrong-password") return text.unlock.wrong;
  if (code === "wait") return "";
  return code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
}
