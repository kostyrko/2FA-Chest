import type { KeeperCommands, LockedNotice } from "../shared/messages";
import { answer } from "../shared/messaging";
import { argon2idInWorker } from "./argon2";
import { emptyClipboard } from "./clipboard";
import { VaultKeeper } from "./vault-keeper";

const keeper = new VaultKeeper({
  argon2id: argon2idInWorker,
  emptyClipboard,
  onLock: () => {
    const notice: LockedNotice = { to: "pages", event: "locked" };
    // Fails when no page is open, and then there is nothing to clear.
    chrome.runtime.sendMessage(notice).catch(() => {});
  },
});

answer<KeeperCommands>("keeper", keeper);
