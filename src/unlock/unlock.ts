import { h } from "../ui/dom";
import { text } from "../ui/text.en";
import { runVaultPage, show } from "../ui/vault-page";

/** Long enough to read the line. */
const CLOSES_AFTER = 1500;

document.title = text.passkey.pageTitle;

/**
 * The popup may close as soon as the system's prompt appears, so the popup opens this small
 * window for it. It asks at once, and closes itself after unlocking.
 */
runVaultPage({
  asksPasskeyAtOnce: true,
  onOpen: async () => {
    const done = h("p", {}, text.passkey.unlocked);
    done.setAttribute("role", "status");
    show(h("div", { className: "panel" }, h("h1", {}, text.passkey.unlockedTitle), done));
    setTimeout(() => window.close(), CLOSES_AFTER);
  },
  onNoVault: async () => window.close(),
});
