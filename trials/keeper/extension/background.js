// Runs again each time Chrome restarts this worker, so the count shows how often that happened.
importScripts("settings.js"); // Written by run.mjs: self.settings = { port, everyMinutes }

const counted = chrome.storage.session.get({ starts: 0 }).then(async ({ starts }) => {
  await chrome.storage.session.set({ starts: starts + 1 });
  return starts + 1;
});

async function check(event) {
  const starts = await counted;
  const hasPage = await chrome.offscreen.hasDocument();
  // An absent page must mean "locked". It is not reopened here, because that would hide a loss.
  const keeper = hasPage ? await chrome.runtime.sendMessage("check") : null;
  await fetch(`http://127.0.0.1:${self.settings.port}/report`, {
    method: "POST",
    mode: "no-cors",
    body: JSON.stringify({ event, starts, hasPage, keeper }),
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.offscreen.createDocument({
    url: "keeper.html",
    reasons: ["WORKERS"],
    justification: "Trial: hold a key in memory",
  });
  await check("start");
  const minutes = self.settings.everyMinutes;
  await chrome.alarms.create("check", { delayInMinutes: minutes, periodInMinutes: minutes });
});

chrome.alarms.onAlarm.addListener(() => check("alarm"));
