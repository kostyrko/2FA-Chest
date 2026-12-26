import type { PageCommands } from "../shared/messages";
import { answer, askKeeper } from "../shared/messaging";
import { SafeStorage } from "../vault/safe-storage";
import { DeviceSettings } from "./device-settings";
import { ensureKeeper } from "./keeper-page";
import { VaultService } from "./vault-service";

// The script that fills a code runs inside a website, and must not reach even encrypted data.
void chrome.storage.local.setAccessLevel({
  accessLevel: chrome.storage.AccessLevel.TRUSTED_CONTEXTS,
});

const storage = new SafeStorage(chrome.storage.local);
// Damage is reported when a page asks for the vault, so it is not handled here.
storage.tidy().catch(() => {});

const service = new VaultService({
  storage,
  device: new DeviceSettings(chrome.storage.local),
  askKeeper: async (command, request) => {
    await ensureKeeper();
    return askKeeper(command, request);
  },
});
answer<PageCommands>("background", service);

// The keeper page is opened early so that unlocking does not have to wait for it.
chrome.runtime.onStartup.addListener(() => void ensureKeeper());
chrome.runtime.onInstalled.addListener(({ reason }) => {
  void ensureKeeper();
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    void chrome.tabs.create({ url: chrome.runtime.getURL("setup/setup.html") });
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "lock") void service.lock({});
});

// On a Mac, Chrome goes on running after its last window was closed.
chrome.windows.onRemoved.addListener(async () => {
  if ((await chrome.windows.getAll()).length === 0) await service.lock({});
});

chrome.idle.onStateChanged.addListener((state) => {
  if (state === "locked") void service.lock({});
});
