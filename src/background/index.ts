import { ensureKeeper } from "./keeper-page";

// The keeper page is opened early so that unlocking does not have to wait for it.
chrome.runtime.onStartup.addListener(() => void ensureKeeper());
chrome.runtime.onInstalled.addListener(() => void ensureKeeper());
