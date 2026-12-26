import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type BrowserContext, test as base, chromium, expect, type Page } from "@playwright/test";

export const DIST = resolve(import.meta.dirname, "../../dist");

/** Opens a browser with the extension. `others` are more extensions to load beside it. */
export async function launch(profile: string, extension: string, others: string[] = []) {
  const all = [extension, ...others].join(",");
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    args: [
      `--disable-extensions-except=${all}`,
      `--load-extension=${all}`,
      // Larger than the windows, so that they stay where they are put.
      "--screen-info={1920x1200}",
      // For `openRealPopup`.
      "--enable-unsafe-extension-debugging",
    ],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  return { context, extensionId: new URL(worker.url()).host };
}

/**
 * Opens the popup over a page as a click on the toolbar button does, which gives it access to
 * that page. The popup's address opened in a tab has no such access. Playwright does not count
 * this popup as a page, so it is used with short scripts instead.
 */
export async function openRealPopup(context: BrowserContext, extensionId: string, over: Page) {
  const browser = await context.browser()?.newBrowserCDPSession();
  if (!browser) throw new Error("No connection to the browser");
  // Playwright's list of commands lacks some of these.
  const send = browser.send.bind(browser) as (name: string, request: object) => Promise<unknown>;
  const find = async (type: string, address: string) => {
    const { targetInfos } = await browser.send("Target.getTargets", { filter: [{ type }] });
    return targetInfos.find(({ url }) => url === address)?.targetId;
  };
  await over.bringToFront();
  await send("Extensions.triggerAction", {
    id: extensionId,
    targetId: await find("tab", over.url()),
  });
  return attachToPopup(context, extensionId);
}

/** The popup that is on screen, or that opens within a moment. */
export async function attachToPopup(context: BrowserContext, extensionId: string) {
  const browser = await context.browser()?.newBrowserCDPSession();
  if (!browser) throw new Error("No connection to the browser");
  const find = async (type: string, address: string) => {
    const { targetInfos } = await browser.send("Target.getTargets", { filter: [{ type }] });
    return targetInfos.find(({ url }) => url === address)?.targetId;
  };
  const address = `chrome-extension://${extensionId}/popup/popup.html`;
  await expect.poll(() => find("page", address)).toBeDefined();
  const targetId = (await find("page", address)) ?? "";
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: false });

  let last = 0;
  const run = (expression: string) => {
    const id = ++last;
    const answer = new Promise<string>((done) => {
      browser.on("Target.receivedMessageFromTarget", ({ message }) => {
        const reply = JSON.parse(message);
        if (reply.id === id) done(String(reply.result?.result?.value));
      });
    });
    const message = JSON.stringify({ id, method: "Runtime.evaluate", params: { expression } });
    return browser.send("Target.sendMessageToTarget", { sessionId, message }).then(() => answer);
  };
  return {
    /** All text on screen, with the values of the fields. */
    text: () =>
      run(
        `[document.body.innerText, ...[...document.querySelectorAll("input:not([type=checkbox])")].map((i) => i.value)].join("\\n")`,
      ),
    /** Clicks the button with this text or label, once it is there. */
    click: async (label: string) => {
      const button = `[...document.querySelectorAll("button")].find((b) => !b.disabled && [b.innerText.trim(), b.ariaLabel].includes(${JSON.stringify(label)}))`;
      await expect.poll(() => run(`Boolean(${button})`)).toBe("true");
      await run(`${button}.click()`);
    },
  };
}

/** Runs each test in a new browser profile with the built extension loaded. */
export const test = base.extend<{
  browser2fa: { context: BrowserContext; extensionId: string };
  context: BrowserContext;
  extensionId: string;
}>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires an object pattern here.
  browser2fa: async ({}, use) => {
    const profile = await mkdtemp(join(tmpdir(), "2fa-chest-"));
    const launched = await launch(profile, DIST);
    // Installing opens setup in a new tab. A page behind that tab would react slowly,
    // so tests open their own pages only after it.
    const isSetup = (page: Page) => page.url().endsWith("/setup/setup.html");
    while (!launched.context.pages().some(isSetup)) {
      await new Promise((done) => setTimeout(done, 20));
    }
    await use(launched);
    await launched.context.close();
    await rm(profile, { recursive: true, force: true });
  },
  context: async ({ browser2fa }, use) => use(browser2fa.context),
  extensionId: async ({ browser2fa }, use) => use(browser2fa.extensionId),
});

export { expect };
