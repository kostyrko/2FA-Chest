import type { UseRequest } from "../core/history";
import { askBackground } from "../shared/messaging";

/** The popup closes after this, but must never seem to hang because of it. */
const LONGEST_WAIT = 1000;

/**
 * Adds to the usage history, if the user keeps one. Nothing is recorded in Incognito windows.
 * The code was used already, so a failure here is not worth a message.
 */
export async function recordUse(use: UseRequest): Promise<void> {
  try {
    const { incognito } = await chrome.windows.getCurrent();
    if (incognito) return;
    const recorded = askBackground("recordUse", use);
    await Promise.race([recorded, new Promise((done) => setTimeout(done, LONGEST_WAIT))]);
  } catch {
    // As said above.
  }
}
