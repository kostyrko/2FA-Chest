import { CommandError } from "../shared/errors";
import { askBackground } from "../shared/messaging";
import { countDown } from "../ui/count-down";
import { button, field, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";

const words = text.settings.ask;

export interface PasswordQuestion {
  title: string;
  /** What will happen, if this step already does it. */
  explanation?: string;
  confirm?: string;
  isDangerous?: boolean;
  /** Fails with `wrong-password` or `wait` if the password was not accepted. */
  onPassword: (password: string) => Promise<void>;
  onBack: () => void;
}

/** Asks for the password again. Someone may have found the vault open. */
export function askPassword(question: PasswordQuestion): void {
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
      await question.onPassword(input.value);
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
  const code = error instanceof CommandError ? error.code : "failed";
  if (code === "wrong-password") return text.unlock.wrong;
  if (code === "wait") return "";
  return code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
}
