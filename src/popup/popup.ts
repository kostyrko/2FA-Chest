import { CommandError } from "../shared/errors";
import type { LockedNotice } from "../shared/messages";
import { askBackground } from "../shared/messaging";
import { button, field, h } from "../ui/dom";
import { text } from "../ui/text.en";

const app = document.querySelector("#app") as HTMLElement;
let waiting: ReturnType<typeof setInterval> | undefined;

function show(...content: Node[]): void {
  clearInterval(waiting);
  app.replaceChildren(...content);
}

async function refresh(): Promise<void> {
  const { vault, waitUntil } = await askBackground("state", {});
  if (vault === "none") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("setup/setup.html") });
    window.close();
  } else if (vault === "damaged") showDamaged();
  else if (vault === "locked") showLocked(waitUntil);
  else {
    // Opening the popup is an action of the user.
    await askBackground("touch", {});
    showList();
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
  const form = h("form", { className: "panel locked" });
  form.append(
    h("img", { className: "mark", src: "../icons/128.png", alt: "" }),
    h("h1", {}, words.title),
    password.box,
    unlock,
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (input.value === "" || unlock.disabled) return;
    unlock.disabled = true;
    unlock.textContent = words.unlocking;
    password.say("");
    try {
      await askBackground("unlock", { password: input.value });
      showList();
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

function showList(): void {
  const lock = button(text.list.lock, () => askBackground("lock", {}));
  show(
    h(
      "header",
      { className: "row" },
      h("strong", {}, text.appName),
      h("span", { className: "spacer" }),
      lock,
    ),
    h(
      "div",
      { className: "panel empty" },
      h("p", {}, text.list.empty),
      h("p", { className: "quiet" }, text.list.emptyHint),
    ),
  );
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

// Sent by the keeper, whoever locked the vault. What is on screen goes at once.
chrome.runtime.onMessage.addListener((message: Partial<LockedNotice>) => {
  if (message.to === "pages" && message.event === "locked") showLocked(null);
});

refresh().catch(() => show(h("div", { className: "panel" }, h("p", {}, text.errors.other))));
