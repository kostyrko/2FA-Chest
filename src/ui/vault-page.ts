import { CommandError } from "../shared/errors";
import type { LockedNotice } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { button, field, h } from "./dom";
import { icon } from "./icons";
import { text } from "./text.en";

export interface VaultPage {
  /** Called whenever the vault is open: at the start, and after each unlock. */
  onOpen: () => Promise<void>;
  onNoVault: () => Promise<void>;
}

const app = document.querySelector("#app") as HTMLElement;
let page: VaultPage;
let waiting: ReturnType<typeof setInterval> | undefined;
let touchedAt = 0;

export function show(...content: Node[]): void {
  clearInterval(waiting);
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
  chrome.runtime.onMessage.addListener((message: Partial<LockedNotice>) => {
    if (message.to === "pages" && message.event === "locked") showLocked(null);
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
  const { vault, waitUntil } = await askBackground("state", {});
  if (vault === "none") await page.onNoVault();
  else if (vault === "damaged") showDamaged();
  else if (vault === "locked") showLocked(waitUntil);
  else {
    // Opening the page is an action of the user.
    await askBackground("touch", {});
    await page.onOpen();
  }
}

function showLocked(waitUntil: number | null, problem = ""): void {
  const words = text.unlock;
  const input = h("input", { type: "password", autocomplete: "current-password" });
  const reveal = button(words.show, () => {
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    reveal.textContent = hidden ? words.hide : words.show;
  });
  const password = field(words.password, input, reveal);
  const unlock = h("button", { type: "submit", className: "primary" }, words.unlock);
  const form = h("form", { className: "locked" });
  form.append(
    h(
      "div",
      { className: "lid" },
      icon("lock"),
      h("h1", {}, words.title),
      password.box,
      h("div", { className: "latch" }, unlock),
    ),
    password.message,
    button(
      words.forgot,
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
      const state = await askBackground("state", {});
      showLocked(state.waitUntil, code === "wrong-password" ? words.wrong : messageFor(code));
    }
  });
  show(form);
  password.say(problem);
  input.focus();

  if (waitUntil !== null) {
    const count = () => {
      const seconds = Math.ceil((waitUntil - Date.now()) / 1000);
      unlock.disabled = seconds > 0;
      // Shown on the button, because a changing message would be read aloud every second.
      unlock.textContent = seconds > 0 ? words.wait(seconds) : words.unlock;
      if (seconds <= 0) clearInterval(waiting);
    };
    count();
    waiting = setInterval(count, 1000);
  }
}

function showDamaged(): void {
  show(
    h(
      "div",
      { className: "panel" },
      h("h1", {}, text.damaged.title),
      h("p", {}, text.damaged.text),
    ),
  );
}

function messageFor(code: string): string {
  return code === "wait" ? "" : text.errors.other;
}
