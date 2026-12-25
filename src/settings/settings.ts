import { newRecoveryKey } from "../core/recovery-key";
import { askPassword, messageFor } from "../locks/ask-password";
import { choosePassword } from "../locks/choose-password";
import { showRecoveryKey } from "../locks/show-recovery-key";
import { AUTO_LOCK_CHOICES } from "../shared/auto-lock";
import { CommandError } from "../shared/errors";
import { askBackground } from "../shared/messaging";
import { button, h } from "../ui/dom";
import { makePasskey, PasskeyError, passkeySystem } from "../ui/passkey";
import { pageFrame, showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import { runVaultPage, show } from "../ui/vault-page";

const words = text.settings;
document.title = words.title;

/** Set while a change has begun, to say after a lock that nothing came of it. */
let underWay = false;

/** The places on the page where a result can be shown. */
type Section = "locking" | "password" | "key" | "passkey";

async function showSettings(done?: { section: Section; message: string }): Promise<void> {
  // A finished change is not an interrupted one, even if the vault is locked right now.
  if (done) underWay = false;
  const { vault, autoLockMinutes, hasRecoveryKey, passkey } = await askBackground("state", {});
  const system = await passkeySystem();
  // The page asks for the password then, and must not be replaced.
  if (vault !== "unlocked") return;
  const interrupted = underWay;
  underWay = false;
  const saved = (section: Section) => {
    const status = h("p", { className: "saved" });
    status.setAttribute("role", "status");
    // Added a moment later, because screen readers announce only what changes.
    if (done?.section === section) setTimeout(() => status.append(done.message), 100);
    return status;
  };
  const notice = h("p", { className: "error" }, words.interrupted);
  notice.setAttribute("role", "alert");
  show(
    ...pageFrame(
      words.title,
      "",
      ...(interrupted ? [notice] : []),
      section(words.locking, ...autoLock(autoLockMinutes, saved("locking"))),
      section(
        text.spaces.title,
        h("p", {}, text.spaces.about),
        h(
          "div",
          { className: "row" },
          button(words.spaces, () => {
            location.href = chrome.runtime.getURL("spaces/spaces.html");
          }),
        ),
      ),
      section(
        words.password.title,
        h("p", {}, words.password.text),
        saved("password"),
        h(
          "div",
          { className: "row" },
          button(words.password.change, () => changePassword(hasRecoveryKey)),
        ),
      ),
      // Once on, it can be turned off anywhere.
      ...(system || passkey
        ? [
            section(
              system?.name ?? text.passkey.make.title,
              ...passkeySection(system, passkey !== null, saved("passkey")),
            ),
          ]
        : []),
      section(
        words.key.title,
        h("p", {}, hasRecoveryKey ? words.key.has : words.key.none),
        saved("key"),
        h(
          "div",
          { className: "row" },
          button(hasRecoveryKey ? words.key.replace : words.key.make, () =>
            changeKey(hasRecoveryKey),
          ),
          ...(hasRecoveryKey ? [button(words.key.off, turnKeyOff, "danger")] : []),
        ),
      ),
    ),
  );
}

const section = (title: string, ...content: Node[]) =>
  h("section", {}, h("h2", {}, title), ...content);

const goBack = () => {
  underWay = false;
  void showSettings();
};

function autoLock(now: number, status: HTMLElement): Node[] {
  const options = AUTO_LOCK_CHOICES.map((minutes) =>
    h("option", { value: String(minutes), selected: minutes === now }, words.minutes(minutes)),
  );
  const choice = h("select", {}, ...options);
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  choice.addEventListener("change", async () => {
    const minutes = Number(choice.value);
    status.textContent = problem.textContent = "";
    try {
      await askBackground("setAutoLock", { minutes });
      status.textContent = words.saved;
    } catch (error) {
      if (error instanceof CommandError && error.code === "password-needed") lockLater(minutes);
      else problem.textContent = messageFor(error);
    }
  });
  return [
    h("label", { className: "field" }, words.autoLock, choice),
    h("p", { className: "quiet" }, words.always),
    status,
    problem,
  ];
}

const lockLater = (minutes: number) =>
  askPassword({
    title: words.later.title,
    explanation: words.later.text,
    confirm: words.later.confirm(words.minutes(minutes)),
    onBack: goBack,
    onPassword: async (password) => {
      await askBackground("setAutoLock", { minutes, password });
      await showSettings({ section: "locking", message: words.saved });
    },
  });

function changePassword(hasRecoveryKey: boolean): void {
  underWay = true;
  askPassword({
    title: words.password.change,
    onBack: goBack,
    onPassword: async (password) => {
      // Checked now, so that nobody chooses a new password for nothing.
      await askBackground("checkPassword", { password });
      choosePassword({
        corner: "",
        intro: () => [],
        onChosen: (newPassword, onBack) =>
          savePassword({ password, newPassword }, hasRecoveryKey, onBack),
      });
    },
  });
}

/** Nothing has changed before this step, so that a suggested passphrase can be stored first. */
function savePassword(
  request: { password: string; newPassword: string },
  hasRecoveryKey: boolean,
  onBack: () => void,
): void {
  const stored = h("input", { type: "checkbox" });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(text.ask.back, onBack);
  const save = button(
    words.password.confirm,
    async () => {
      save.disabled = back.disabled = stored.disabled = true;
      problem.textContent = "";
      try {
        await askBackground("changeLocks", request);
        await showSettings({ section: "password", message: words.password.done });
      } catch (error) {
        problem.textContent = messageFor(error);
        save.disabled = back.disabled = stored.disabled = false;
      }
    },
    "primary",
  );
  save.disabled = true;
  stored.addEventListener("change", () => {
    save.disabled = !stored.checked;
  });
  showStep(
    words.password.final,
    "",
    h("p", {}, words.password.effect),
    ...(hasRecoveryKey ? [h("p", {}, words.password.keepsKey)] : []),
    h("label", { className: "check" }, stored, text.setup.know.stored),
    problem,
    h("div", { className: "row" }, save, back),
  );
}

function changeKey(hadOne: boolean): void {
  underWay = true;
  askPassword({
    title: hadOne ? words.key.replace : words.key.make,
    onBack: goBack,
    onPassword: async (password) => {
      await askBackground("checkPassword", { password });
      const key = await newRecoveryKey();
      showRecoveryKey({
        corner: "",
        intro: () => (hadOne ? [h("p", {}, words.key.replaces)] : []),
        key,
        nextLabel: words.key.save,
        onBack: goBack,
        onStored: async () => {
          try {
            await askBackground("changeLocks", { password, newRecoveryKey: key });
            await showSettings({ section: "key", message: words.key.made });
            return undefined;
          } catch (error) {
            return messageFor(error);
          }
        },
      });
    },
  });
}

const turnKeyOff = () =>
  askPassword({
    title: words.key.offTitle,
    explanation: words.key.offText,
    confirm: words.key.off,
    isDangerous: true,
    onBack: goBack,
    onPassword: async (password) => {
      await askBackground("changeLocks", { password, newRecoveryKey: null });
      await showSettings({ section: "key", message: words.key.offDone });
    },
  });

type System = Awaited<ReturnType<typeof passkeySystem>>;

function passkeySection(system: System, isOn: boolean, status: HTMLElement): Node[] {
  const own = text.passkey;
  const name = system?.name ?? own.other;
  return [
    h("p", {}, isOn ? own.isOn(name) : own.about(name)),
    ...(system?.isBeta ? [h("p", { className: "quiet" }, own.beta)] : []),
    status,
    h(
      "div",
      { className: "row" },
      isOn
        ? button(own.turnOff, () => turnPasskeyOff(name), "danger")
        : button(own.turnOn(name), () => turnPasskeyOn(name)),
    ),
  ];
}

function turnPasskeyOn(name: string): void {
  underWay = true;
  askPassword({
    title: text.passkey.turnOn(name),
    onBack: goBack,
    onPassword: async (password) => {
      await askBackground("checkPassword", { password });
      showMakePasskey(name, password);
    },
  });
}

/** The option is saved only after the new passkey was used once and gave its secret. */
function showMakePasskey(name: string, password: string): void {
  const own = text.passkey;
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(text.ask.back, goBack);
  const make = button(
    own.make.start,
    async () => {
      make.disabled = back.disabled = true;
      make.textContent = own.waiting;
      problem.textContent = "";
      try {
        const newPasskey = await makePasskey();
        // The vault may have been locked meanwhile, and its page shows that.
        if (!make.isConnected) return;
        await askBackground("changeLocks", { password, newPasskey });
        await showSettings({ section: "passkey", message: own.on(name) });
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
    "",
    h("p", {}, own.make.steps),
    h("p", {}, own.make.synced),
    problem,
    h("div", { className: "row" }, make, back),
  );
}

const turnPasskeyOff = (name: string) =>
  askPassword({
    title: text.passkey.offTitle(name),
    explanation: text.passkey.offText,
    confirm: text.passkey.turnOff,
    isDangerous: true,
    onBack: goBack,
    onPassword: async (password) => {
      await askBackground("changeLocks", { password, newPasskey: null });
      await showSettings({ section: "passkey", message: text.passkey.offDone });
    },
  });

runVaultPage({
  onOpen: () => showSettings(),
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
