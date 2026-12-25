const KEEPER_URL = "keeper/keeper.html";

let opening: Promise<void> | undefined;

/**
 * Opens the hidden page that will hold the vault key while unlocked.
 * Chrome allows one such page, and opening a second one fails, so callers share one attempt.
 */
export async function ensureKeeper(): Promise<void> {
  // While the page is still loading it exists already, but does not answer yet.
  if (opening) return opening;
  if (await chrome.offscreen.hasDocument()) return;
  opening ??= chrome.offscreen
    .createDocument({
      url: KEEPER_URL,
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification:
        "Runs the slow password step in a worker and keeps the vault key in memory while unlocked.",
    })
    .finally(() => {
      opening = undefined;
    });
  await opening;
}
