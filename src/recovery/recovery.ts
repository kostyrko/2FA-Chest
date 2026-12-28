import { newRecoveryKey, readRecoveryKey } from "../core/recovery-key";
import { choosePassword } from "../locks/choose-password";
import { showRecoveryKey } from "../locks/show-recovery-key";
import { CommandError } from "../shared/errors";
import type { ErrorCode } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { countDown } from "../ui/count-down";
import { button, field, h } from "../ui/dom";
import { askPasskey } from "../ui/passkey";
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
  showStep(
    words.title,
    "",
    h("p", {}, words.intro),
    form,
    button(words.lost, () => startAgain(enterKey), "link"),
  );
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

/** Offered below other ways, because it is the last one. */
const offerToStartAgain = (onBack: () => void) =>
  h(
    "section",
    {},
    h("h2", {}, text.startAgain.title),
    h("p", {}, text.startAgain.offer),
    button(text.startAgain.next, () => startAgain(onBack)),
  );

const noKey = () =>
  showStep(words.none.title, "", h("p", {}, words.none.text), offerToStartAgain(noKey));

async function showDamaged(): Promise<void> {
  const { canGoBack, hasPassword, passkey } = await askBackground("rescueView", {});
  const own = text.damaged.earlier;
  const password = h("input", { type: "password", autocomplete: "current-password" });
  const typed = field(text.unlock.password, password);
  const go = h("button", { type: "submit", className: "primary" }, own.go);
  const form = h("form", {}, ...(hasPassword ? [typed.box] : [typed.message]), h("div", {}, go));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (hasPassword && password.value === "") return;
    go.disabled = true;
    go.textContent = own.looking;
    typed.say("");
    try {
      const request = hasPassword
        ? { password: password.value }
        : passkey
          ? { passkeySecret: await askPasskey(passkey) }
          : {};
      const { isEarlier } = await askBackground("rescue", request);
      const toBackup = button(text.backup.settings.make, () => {
        location.href = chrome.runtime.getURL("backup/backup.html");
      });
      showStep(own.done, "", h("p", {}, isEarlier ? own.doneText : own.notNeeded), toBackup);
    } catch (error) {
      const code = error instanceof CommandError ? error.code : "passkey";
      go.disabled = false;
      go.textContent = own.go;
      if (code === "wait") {
        const { waitUntil } = await askBackground("state", {});
        if (waitUntil !== null) countDown(go, waitUntil);
      } else if (code === "wrong-password") typed.say(text.unlock.wrong);
      else if (code === "damaged") typed.say(own.none);
      else if (code === "passkey") typed.say(text.passkey.notDoneAlone);
      else typed.say(messageFor(error));
    }
  });
  const earlier = h("section", {}, h("h2", {}, own.title), h("p", {}, own.text), form);
  showStep(
    text.damaged.title,
    "",
    h("p", {}, text.damaged.text),
    ...(canGoBack ? [earlier] : []),
    offerToStartAgain(() => void showDamaged()),
  );
}

function startAgain(onBack: () => void): void {
  const own = text.startAgain;
  const input = h("input", { type: "text", autocomplete: "off" });
  const typed = field(own.field(own.word), input);
  const confirm = h("button", { type: "submit", className: "danger" }, own.confirm);
  const buttons = h("div", { className: "row" }, button(own.back, onBack), confirm);
  const form = h("form", {}, typed.box, buttons);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (input.value.trim() !== own.word) return typed.say(own.mistyped(own.word));
    confirm.disabled = true;
    try {
      await askBackground("startAgain", {});
      localStorage.clear();
      location.href = chrome.runtime.getURL("setup/setup.html");
    } catch (error) {
      const isOpen = error instanceof CommandError && error.code === "invalid";
      typed.say(isOpen ? own.open : text.errors.other);
      confirm.disabled = false;
    }
  });
  showStep(
    own.title,
    "",
    h("p", {}, h("strong", {}, own.warning), ` ${own.text}`),
    h("p", {}, own.backup),
    h("p", {}, own.noBackup),
    form,
  );
}

const state = await askBackground("state", {});
if (state.vault === "none") location.href = chrome.runtime.getURL("setup/setup.html");
// Some damage shows only when the vault is opened, and then the page that tried leads here.
else if (state.vault === "damaged" || location.hash === "#damaged") await showDamaged();
else if (state.hasRecoveryKey) enterKey();
else noKey();
