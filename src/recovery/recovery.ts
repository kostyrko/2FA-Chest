import { newRecoveryKey, readRecoveryKey } from "../core/recovery-key";
import { choosePassword } from "../locks/choose-password";
import { showRecoveryKey } from "../locks/show-recovery-key";
import { CommandError } from "../shared/errors";
import type { ErrorCode } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { field, h } from "../ui/dom";
import { showStep } from "../ui/steps";
import { text } from "../ui/text.en";

const words = text.recover;
document.title = words.title;

function messageFor(error: unknown): string {
  const code: ErrorCode = error instanceof CommandError ? error.code : "failed";
  if (code === "wrong-recovery-key") return words.wrong;
  if (code === "damaged") return text.damaged.title;
  return code === "not-saved" ? text.errors["not-saved"] : text.errors.other;
}

function enterKey(): void {
  const input = h("input", { type: "text", autocomplete: "off" });
  const typed = field(words.field, input);
  typed.box.classList.add("key-field");
  const next = h("button", { type: "submit", className: "primary" }, words.next);
  const form = h("form", {}, typed.box, h("div", {}, next));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!(await readRecoveryKey(input.value))) return typed.say(words.mistyped);
    try {
      // Checked now, so that nobody chooses a new password for nothing.
      await askBackground("checkRecoveryKey", { recoveryKey: input.value });
      newPassword(input.value);
    } catch (error) {
      typed.say(messageFor(error));
    }
  });
  showStep(words.title, "", h("p", {}, words.intro), form);
  input.focus();
}

const newPassword = (recoveryKey: string) =>
  choosePassword({
    corner: "",
    intro: () => [],
    onChosen: async (password, goBack) => newKey(recoveryKey, password, goBack),
  });

/** Nothing changes before the last button, so stopping halfway leaves the old key working. */
async function newKey(recoveryKey: string, newPassword: string, onBack: () => void) {
  const newRecoveryKeyText = await newRecoveryKey();
  showRecoveryKey({
    corner: "",
    intro: () => [h("p", {}, words.newKey)],
    key: newRecoveryKeyText,
    nextLabel: words.finish,
    onBack,
    onStored: async () => {
      try {
        const request = { recoveryKey, newPassword, newRecoveryKey: newRecoveryKeyText };
        await askBackground("recover", request);
        showStep(words.done.title, "", h("p", {}, words.done.text));
        return undefined;
      } catch (error) {
        return messageFor(error);
      }
    },
  });
}

const state = await askBackground("state", {});
if (state.vault === "damaged") showStep(text.damaged.title, "", h("p", {}, text.damaged.text));
else if (state.hasRecoveryKey) enterKey();
else showStep(words.none.title, "", h("p", {}, words.none.text));
