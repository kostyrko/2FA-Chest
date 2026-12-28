import { newRecoveryKey } from "../core/recovery-key";
import { askProof, messageFor } from "../locks/ask-proof";
import { choosePassword } from "../locks/choose-password";
import { showMakePasskey, showNoPassword } from "../locks/no-password";
import { showRecoveryKey } from "../locks/show-recovery-key";
import { AUTO_LOCK_CHOICES } from "../shared/auto-lock";
import { CommandError } from "../shared/errors";
import type { ChangeLocksRequest, Proof, StateView, VaultView } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { button, h } from "../ui/dom";
import { type PasskeySystem, passkeyName, passkeySystem } from "../ui/passkey";
import { pageFrame, showStep } from "../ui/steps";
import { text } from "../ui/text.en";
import { runVaultPage, show } from "../ui/vault-page";

const words = text.settings;
document.title = words.title;

/** Set while a change has begun, to say after a lock that nothing came of it. */
let underWay = false;

const CLIPBOARD: chrome.permissions.Permissions = { permissions: ["clipboardWrite"] };

/** The places on the page where a result can be shown. */
type Section = "locking" | "password" | "key" | "passkey";

async function showSettings(done?: { section: Section; message: string }): Promise<void> {
  // A finished change is not an interrupted one, even if the vault is locked right now.
  if (done) underWay = false;
  const state = await askBackground("state", {});
  const { vault, autoLockMinutes, hasPassword, passkey, workbench, clearsClipboard } = state;
  const isOpen = !hasPassword && !passkey;
  const backup = vault === "unlocked" ? (await askBackground("view", {})).backup : null;
  const system = await passkeySystem();
  const name = await passkeyName();
  // It can be taken away in Chrome.
  const mayClear = await chrome.permissions.contains(CLIPBOARD);
  // The page asks for the password then, and must not be replaced.
  if (!backup) return;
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
      isOpen
        ? section(
            words.open.title,
            h("p", {}, h("strong", {}, text.noPassword.danger), ` ${words.open.text}`),
          )
        : section(words.locking, ...autoLock(autoLockMinutes, saved("locking"))),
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
      section(text.backup.settings.title, ...backupSection(backup)),
      section(
        text.import.title,
        h("p", {}, words.import),
        h(
          "div",
          { className: "row" },
          button(text.import.title, () => {
            location.href = chrome.runtime.getURL("import/import.html");
          }),
        ),
      ),
      section(
        text.undo.title,
        h("p", {}, text.undo.about),
        h(
          "div",
          { className: "row" },
          button(text.undo.see, () => {
            location.href = chrome.runtime.getURL("undo/undo.html");
          }),
        ),
      ),
      section(
        text.history.title,
        h("p", {}, text.history.settings),
        h(
          "div",
          { className: "row" },
          button(text.history.open, () => {
            location.href = chrome.runtime.getURL("history/history.html");
          }),
        ),
      ),
      section(words.clipboard.title, ...clipboardSwitch(clearsClipboard && mayClear)),
      section(text.workbench.title, ...workbenchSwitch(workbench)),
      section(
        words.password.title,
        h(
          "p",
          {},
          hasPassword
            ? words.password.text
            : passkey
              ? words.password.noneWithPasskey(name)
              : words.password.none,
        ),
        saved("password"),
        h(
          "div",
          { className: "row" },
          button(hasPassword ? words.password.change : words.password.add, () =>
            changePassword(state),
          ),
          ...(hasPassword
            ? [button(words.password.remove, () => removePassword(state, name), "danger")]
            : []),
        ),
      ),
      // Once on, it can be turned off anywhere.
      ...(system || passkey
        ? [
            section(
              system?.name ?? text.passkey.make.title,
              ...passkeySection(system, state, saved("passkey")),
            ),
          ]
        : []),
      // Without any lock, there is nothing to recover.
      ...(isOpen ? [] : [section(words.key.title, ...keySection(state, saved("key")))]),
      section(words.look.title, lookChoice()),
      section(words.about.title, ...about()),
    ),
  );
}

function backupSection({ missing, checkedAt }: VaultView["backup"]): Node[] {
  const own = text.backup.settings;
  const open = (page: string) => () => {
    location.href = chrome.runtime.getURL(`backup/${page}`);
  };
  const when = checkedAt
    ? new Date(checkedAt).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })
    : "";
  return [
    h("p", {}, checkedAt ? own.checked(when) : own.never),
    ...(checkedAt && missing > 0 ? [h("p", {}, text.backup.missing(missing))] : []),
    h(
      "div",
      { className: "row" },
      button(own.make, open("backup.html")),
      button(own.check, open("backup.html?check")),
      button(own.restore, open("restore.html")),
    ),
  ];
}

/** `public/look.js` applies it, on every page before the page is drawn. */
function lookChoice(): Node {
  const { choices, field } = words.look;
  const root = document.documentElement;
  const now = root.dataset.look ?? "system";
  const options = Object.entries(choices).map(([value, name]) =>
    h("option", { value, selected: value === now }, name),
  );
  const choice = h("select", {}, ...options);
  choice.addEventListener("change", () => {
    if (choice.value === "system") {
      localStorage.removeItem("look");
      delete root.dataset.look;
    } else {
      localStorage.setItem("look", choice.value);
      root.dataset.look = choice.value;
    }
  });
  return h("label", { className: "field" }, field, choice);
}

function about(): Node[] {
  const own = words.about;
  const link = (name: string, href: string) =>
    h("a", { href, target: "_blank", rel: "noreferrer" }, name);
  const source = "https://github.com/kostyrko/2FA-Chest";
  return [
    h("p", {}, own.version(chrome.runtime.getManifest().version)),
    h(
      "div",
      { className: "links" },
      link(own.source, source),
      link(own.licence, `${source}/blob/main/LICENSE`),
      link(own.notices, chrome.runtime.getURL("THIRD-PARTY-NOTICES.txt")),
    ),
    h("p", {}, own.securityText),
    h(
      "div",
      { className: "links" },
      link(own.security, `${source}/security`),
      link(own.contact, "mailto:mkostyrko+2fachest@gmail.com"),
    ),
  ];
}

const workbenchSwitch = (isOn: boolean): Node[] =>
  switchWith(isOn, text.workbench, async (on) => {
    await askBackground("setWorkbench", { on });
    return "";
  });

const clipboardSwitch = (isOn: boolean): Node[] =>
  switchWith(isOn, words.clipboard, async (on) => {
    // First, because Chrome asks only right after a click.
    const mayClear =
      !on ||
      (await chrome.permissions.contains(CLIPBOARD)) ||
      (await chrome.permissions.request(CLIPBOARD));
    if (!mayClear) return words.clipboard.refused;
    await askBackground("setClearsClipboard", { on });
    if (!on) await chrome.permissions.remove(CLIPBOARD);
    return "";
  });

/** `change` answers with a problem, or with nothing if all went well. */
function switchWith(
  isOn: boolean,
  own: { text: string; on: string; turnedOn: string; turnedOff: string },
  change: (on: boolean) => Promise<string>,
): Node[] {
  const box = h("input", { type: "checkbox", checked: isOn });
  const status = h("p", { className: "saved" });
  status.setAttribute("role", "status");
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  box.addEventListener("change", async () => {
    status.textContent = problem.textContent = "";
    try {
      problem.textContent = await change(box.checked);
      if (problem.textContent !== "") box.checked = !box.checked;
      else status.textContent = box.checked ? own.turnedOn : own.turnedOff;
    } catch (error) {
      box.checked = !box.checked;
      problem.textContent = messageFor(error);
    }
  });
  return [h("p", {}, own.text), h("label", { className: "check" }, box, own.on), status, problem];
}

function keySection({ hasPassword, hasRecoveryKey }: StateView, status: HTMLElement): Node[] {
  const own = words.key;
  return [
    h("p", {}, !hasRecoveryKey ? own.none : hasPassword ? own.has : own.hasOnlyPasskey),
    status,
    h(
      "div",
      { className: "row" },
      button(hasRecoveryKey ? own.replace : own.make, () => changeKey(hasRecoveryKey)),
      ...(hasRecoveryKey && hasPassword ? [button(own.off, turnKeyOff, "danger")] : []),
    ),
  ];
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
    h("p", {}, words.danger),
    status,
    problem,
  ];
}

const lockLater = (minutes: number) =>
  void askProof({
    title: words.later.title,
    explanation: words.later.text,
    confirm: words.later.confirm(words.minutes(minutes)),
    onBack: goBack,
    onProof: async (proof) => {
      await askBackground("setAutoLock", { minutes, ...proof });
      await showSettings({ section: "locking", message: words.saved });
    },
  });

function changePassword(state: StateView): void {
  underWay = true;
  void askProof({
    title: state.hasPassword ? words.password.change : words.password.add,
    onBack: goBack,
    onProof: async (proof) => {
      // Checked now, so that nobody chooses a new password for nothing.
      await askBackground("checkProof", proof);
      choosePassword({
        corner: "",
        intro: () => [],
        onChosen: (newPassword, onBack) => savePassword({ ...proof, newPassword }, state, onBack),
      });
    },
  });
}

/** Nothing has changed before this step, so that a suggested passphrase can be stored first. */
function savePassword(
  request: ChangeLocksRequest,
  { hasPassword, hasRecoveryKey }: StateView,
  onBack: () => void,
): void {
  const own = words.password;
  const stored = h("input", { type: "checkbox" });
  const problem = h("p", { className: "error" });
  problem.setAttribute("role", "alert");
  const back = button(text.ask.back, onBack);
  const save = button(
    hasPassword ? own.confirm : own.addConfirm,
    async () => {
      save.disabled = back.disabled = stored.disabled = true;
      problem.textContent = "";
      try {
        await askBackground("changeLocks", request);
        await showSettings({ section: "password", message: hasPassword ? own.done : own.added });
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
    h("p", {}, hasPassword ? own.effect : own.addEffect),
    ...(hasRecoveryKey ? [h("p", {}, words.password.keepsKey)] : []),
    h("label", { className: "check" }, stored, text.setup.know.stored),
    problem,
    h("div", { className: "row" }, save, back),
  );
}

function changeKey(hadOne: boolean): void {
  underWay = true;
  void askProof({
    title: hadOne ? words.key.replace : words.key.make,
    onBack: goBack,
    onProof: async (proof) => {
      await askBackground("checkProof", proof);
      const key = await newRecoveryKey();
      showRecoveryKey({
        corner: "",
        intro: () => (hadOne ? [h("p", {}, words.key.replaces)] : []),
        key,
        nextLabel: words.key.save,
        onBack: goBack,
        onStored: async () => {
          try {
            await askBackground("changeLocks", { ...proof, newRecoveryKey: key });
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
  void askProof({
    title: words.key.offTitle,
    explanation: words.key.offText,
    confirm: words.key.off,
    isDangerous: true,
    onBack: goBack,
    onProof: async (proof) => {
      await askBackground("changeLocks", { ...proof, newRecoveryKey: null });
      await showSettings({ section: "key", message: words.key.offDone });
    },
  });

function removePassword(state: StateView, name: string): void {
  underWay = true;
  const own = words.password;
  const { passkey, hasRecoveryKey } = state;
  const isLastStep = passkey !== null && hasRecoveryKey;
  void askProof({
    title: own.remove,
    ...(isLastStep
      ? { explanation: own.removeText(name), confirm: own.remove, isDangerous: true }
      : {}),
    onBack: goBack,
    onProof: async (proof) => {
      if (isLastStep) return saveWithoutPassword(proof);
      await askBackground("checkProof", proof);
      if (passkey) return keyBeforePasskeyOnly(proof, name, goBack);
      await withoutLocks(state, proof, name, true);
    },
  });
}

async function saveWithoutPassword(request: ChangeLocksRequest): Promise<void> {
  await askBackground("changeLocks", { ...request, newPassword: null });
  await showSettings({ section: "password", message: words.password.removed });
}

/** If the passkey is lost, a recovery key is the only way back, so there must be one. */
async function keyBeforePasskeyOnly(
  request: ChangeLocksRequest,
  passkeyName: string,
  onBack: () => void,
): Promise<void> {
  const key = await newRecoveryKey();
  showRecoveryKey({
    corner: "",
    intro: () => [],
    key,
    passkeyName,
    nextLabel: words.key.save,
    onBack,
    onStored: async () => {
      try {
        const locks = { ...request, newPassword: null, newRecoveryKey: key };
        await askBackground("changeLocks", locks);
        const message = text.passkey.on(passkeyName);
        await showSettings({ section: "passkey", message });
        return undefined;
      } catch (error) {
        return messageFor(error);
      }
    },
  });
}

/** With the passkey turned off, or without one, nothing locks the vault any more. */
async function withoutLocks(
  state: StateView,
  proof: Proof,
  name: string,
  offersPasskey: boolean,
): Promise<void> {
  const again = () => void withoutLocks(state, proof, name, offersPasskey);
  const { hasRecoveryKey } = state;
  showNoPassword({
    corner: "",
    system: offersPasskey ? await passkeySystem() : null,
    losesKey: hasRecoveryKey,
    onPasskey: () =>
      showMakePasskey({
        corner: "",
        onMade: (newPasskey) =>
          hasRecoveryKey
            ? saveWithoutPassword({ ...proof, newPasskey })
            : keyBeforePasskeyOnly({ ...proof, newPasskey }, name, again),
        onBack: again,
      }),
    onNoLocks: async () => {
      await askBackground("changeLocks", { ...proof, noLocks: true });
      await showSettings({ section: "password", message: words.password.opened });
    },
    onBack: goBack,
  });
}

function passkeySection(
  system: PasskeySystem | null,
  state: StateView,
  status: HTMLElement,
): Node[] {
  const own = text.passkey;
  const name = system?.name ?? own.other;
  const { hasPassword, passkey } = state;
  const about = hasPassword ? own.about(name) : own.aboutAlone(name);
  const isOn = hasPassword ? own.isOn(name) : own.isOnAlone(name);
  return [
    h("p", {}, passkey ? isOn : about),
    ...(system?.isBeta ? [h("p", { className: "quiet" }, own.beta)] : []),
    status,
    h(
      "div",
      { className: "row" },
      passkey
        ? button(own.turnOff, () => turnPasskeyOff(state, name), "danger")
        : button(own.turnOn(name), () => turnPasskeyOn(state, name)),
    ),
  ];
}

function turnPasskeyOn({ hasPassword }: StateView, name: string): void {
  underWay = true;
  void askProof({
    title: text.passkey.turnOn(name),
    onBack: goBack,
    onProof: async (proof) => {
      await askBackground("checkProof", proof);
      showMakePasskey({
        corner: "",
        onBack: goBack,
        onMade: async (newPasskey) => {
          const request = { ...proof, newPasskey };
          if (!hasPassword) return keyBeforePasskeyOnly(request, name, goBack);
          await askBackground("changeLocks", request);
          await showSettings({ section: "passkey", message: text.passkey.on(name) });
        },
      });
    },
  });
}

function turnPasskeyOff(state: StateView, name: string): void {
  const own = text.passkey;
  const { hasPassword } = state;
  void askProof({
    title: own.offTitle(name),
    ...(hasPassword ? { explanation: own.offText, confirm: own.turnOff, isDangerous: true } : {}),
    onBack: goBack,
    onProof: async (proof) => {
      if (!hasPassword) return withoutLocks(state, proof, name, false);
      await askBackground("changeLocks", { ...proof, newPasskey: null });
      await showSettings({ section: "passkey", message: own.offDone });
    },
  });
}

runVaultPage({
  onOpen: () => showSettings(),
  onNoVault: async () => {
    location.href = chrome.runtime.getURL("setup/setup.html");
  },
});
