import { h } from "../ui/dom";
import { text } from "../ui/text.en";
import { runVaultPage, show } from "../ui/vault-page";

/** Long enough to read the line. */
const CLOSES_AFTER = 1500;
const TRIES = 10;

document.title = text.passkey.pageTitle;

/** The window in which the user clicked on 2FA Chest. */
const browserWindow = Number(new URLSearchParams(location.search).get("window"));

/** Opens the popup again where it was. That window must be in front, which takes a moment. */
async function openPopup(): Promise<boolean> {
  if (!browserWindow) return false;
  for (let count = 0; count < TRIES; count++) {
    try {
      await chrome.windows.update(browserWindow, { focused: true });
      await chrome.action.openPopup({ windowId: browserWindow });
      return true;
    } catch {
      await new Promise((done) => setTimeout(done, 100));
    }
  }
  return false;
}

/**
 * The popup may close as soon as the system's prompt appears, so the popup opens this small
 * window for it. It asks at once, and brings the popup back after unlocking.
 */
runVaultPage({
  asksPasskeyAtOnce: true,
  onOpen: async () => {
    const done = h("p", {}, text.passkey.unlocked);
    done.setAttribute("role", "status");
    show(h("div", { className: "panel" }, h("h1", {}, text.passkey.unlockedTitle), done));
    if (await openPopup()) window.close();
    // The codes are shown here if Chrome does not let the popup open.
    else if (browserWindow) location.replace(chrome.runtime.getURL("popup/popup.html"));
    else setTimeout(() => window.close(), CLOSES_AFTER);
  },
  onNoVault: async () => window.close(),
});
