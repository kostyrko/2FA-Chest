import { CommandError } from "../shared/errors";
import type { LockedNotice, StateView } from "../shared/messages";
import { askBackground, isOwnContext } from "../shared/messaging";
import { countDown } from "./count-down";
import { button, field, h } from "./dom";
import { icon } from "./icons";
import { askPasskey, passkeyName } from "./passkey";
import { text } from "./text.en";

export interface VaultPage {
  /** Called whenever the vault is open: at the start, and after each unlock. */
  onOpen: () => Promise<void>;
  onNoVault: () => Promise<void>;
  /** For the window that the popup opens for a passkey. */
  asksPasskeyAtOnce?: boolean;
}

const app = document.querySelector("#app") as HTMLElement;
let page: VaultPage;
let touchedAt = 0;

export function show(...content: Node[]): void {
  app.replaceChildren(...content);
}

export const showProblem = (message: string) =>
  show(h("div", { className: "panel" }, h("p", {}, message)));

/**
 * Runs a page that shows what is in the vault. It asks for the password while the vault is
 * locked, and clears itself as soon as the vault is locked from anywhere.
 */
export function runVaultPage(vaultPage: VaultPage): void {
  page = vaultPage;

  // Sent by the keeper, whoever locked the vault. What is on screen goes at once.
  chrome.runtime.onMessage.addListener((message: Partial<LockedNotice>, sender) => {
    if (isOwnContext(sender) && message.to === "pages" && message.event === "locked")
      lockScreen().catch(() => showProblem(text.errors.other));
  });

  // Working in a page keeps the vault open. Looking at it does not.
  for (const kind of ["pointerdown", "keydown"]) {
    addEventListener(kind, () => {
      if (Date.now() - touchedAt < 10_000) return;
      touchedAt = Date.now();
      // Fails while locked, and then there is nothing to keep open.
      askBackground("touch", {}).catch(() => {});
    });
  }

  start().catch(() => showProblem(text.errors.other));
}

async function start(): Promise<void> {
  const state = await askBackground("state", {});
  const { vault } = state;
  if (vault === "none") await page.onNoVault();
  else if (vault === "damaged") showDamaged();
  else if (vault === "locked") {
    showLocked(state, await passkeyName());
    if (page.asksPasskeyAtOnce) await whenFocused(usePasskey);
  } else {
    // Opening the page is an action of the user.
    await askBackground("touch", {});
    await page.onOpen();
  }
}

/** What was on screen goes at once. What unlocks it follows a moment later. */
async function lockScreen(): Promise<void> {
  const lid = h("div", { className: "lid" }, icon("lock"), h("h1", {}, text.unlock.title));
  show(h("div", { className: "locked" }, lid));
  await start();
}

/** The system refuses to show its prompt over a window that is not in front yet. */
async function whenFocused(action: () => unknown): Promise<void> {
  if (!document.hasFocus()) {
    await new Promise((done) => addEventListener("focus", done, { once: true }));
  }
  await action();
}

/** The popup closes when the system's prompt takes the focus, and the prompt with it. */
const isPopup = () => chrome.extension.getViews({ type: "popup" }).includes(window);

/** In the middle of the browser window, which gets the popup back after unlocking. */
async function openUnlockWindow(): Promise<void> {
  const size = { width: 420, height: 560 };
  const { id, left = 0, top = 0, width = 0, height = 0 } = await chrome.windows.getCurrent();
  const url = chrome.runtime.getURL(`unlock/unlock.html?window=${id}`);
  const middle = {
    left: Math.round(left + (width - size.width) / 2),
    top: Math.round(top + (height - size.height) / 2),
  };
  const create = (place: object) =>
    chrome.windows.create({ url, type: "popup", ...size, ...place });
  // Chrome refuses a place that is mostly off the screen.
  await create(middle).catch(() => create({}));
}

async function usePasskey(): Promise<void> {
  if (isPopup()) {
    await openUnlockWindow();
    window.close();
    return;
  }
  const button = app.querySelector<HTMLButtonElement>(".passkey");
  const { passkey, hasPassword } = await askBackground("state", {});
  if (!button || !passkey) return;
  const label = button.textContent ?? "";
  button.disabled = true;
  button.textContent = text.passkey.waiting;
  try {
    await askBackground("unlockWithPasskey", { secret: await askPasskey(passkey) });
  } catch (error) {
    if (error instanceof CommandError && error.code === "damaged") return showDamaged();
    // The user may have typed the password meanwhile, so the screen stays as it is.
    if (!button.isConnected) return;
    button.disabled = false;
    button.textContent = label;
    const problem = app.querySelector(".error");
    if (problem)
      problem.textContent = hasPassword ? text.passkey.notDone : text.passkey.notDoneAlone;
    (app.querySelector("input") ?? button).focus();
    return;
  }
  await page.onOpen();
}

function showLocked(state: StateView, passkeyLabel: string, problem = ""): void {
  const words = text.unlock;
  const { hasPassword } = state;
  const hasPasskey = state.passkey !== null;
  // Without a button for the passkey, the password stands in its usual place.
  const withPasskey = hasPasskey && !state.isPasswordDue;
  const isDue = hasPasskey && state.isPasswordDue;
  const input = h("input", { type: "password", autocomplete: "current-password" });
  const reveal = button(words.show, () => {
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    reveal.textContent = hidden ? words.hide : words.show;
  });
  const password = field(words.password, input, reveal);
  const className = withPasskey ? "secondary" : "primary";
  const unlock = h("button", { type: "submit", className }, words.unlock);
  const passkey = button(text.passkey.unlockWith(passkeyLabel), usePasskey, "primary passkey");
  const form = h("form", { className: withPasskey ? "locked with-passkey" : "locked" });
  form.append(
    h(
      "div",
      { className: "lid" },
      icon("lock"),
      h("h1", {}, words.title),
      ...(isDue ? [h("p", {}, text.passkey.due)] : []),
      ...(withPasskey ? [] : [password.box]),
      h("div", { className: "latch" }, withPasskey ? passkey : unlock),
    ),
    password.message,
    ...(withPasskey && hasPassword ? [password.box, unlock] : []),
    button(
      hasPassword ? words.forgot : words.noPasskey,
      async () => {
        // In a tab, because the popup closes when the user looks up the key elsewhere.
        await chrome.tabs.create({ url: chrome.runtime.getURL("recovery/recovery.html") });
        window.close();
      },
      "link",
    ),
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (input.value === "" || unlock.disabled) return;
    unlock.disabled = true;
    unlock.textContent = words.unlocking;
    password.say("");
    try {
      await askBackground("unlock", { password: input.value });
      await page.onOpen();
    } catch (error) {
      const code = error instanceof CommandError ? error.code : "failed";
      if (code === "damaged") return showDamaged();
      const now = await askBackground("state", {});
      showLocked(now, passkeyLabel, code === "wrong-password" ? words.wrong : messageFor(code));
    }
  });
  show(form);
  password.say(problem);
  // After a wrong password, the user is typing already.
  if (withPasskey && problem === "") passkey.focus();
  else input.focus();

  if (state.waitUntil !== null) countDown(unlock, state.waitUntil);
}

function showDamaged(): void {
  show(
    h(
      "div",
      { className: "panel" },
      h("h1", {}, text.damaged.title),
      h("p", {}, text.damaged.text),
      button(
        text.damaged.options,
        async () => {
          // In a tab, because the popup would close while the user looks for a password.
          const url = chrome.runtime.getURL("recovery/recovery.html#damaged");
          await chrome.tabs.create({ url });
          window.close();
        },
        "primary",
      ),
    ),
  );
}

function messageFor(code: string): string {
  return code === "wait" ? "" : text.errors.other;
}
