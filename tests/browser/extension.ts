import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type BrowserContext, test as base, chromium, type Page } from "@playwright/test";

export const DIST = resolve(import.meta.dirname, "../../dist");

/** Opens a browser with the extension. `others` are more extensions to load beside it. */
export async function launch(profile: string, extension: string, others: string[] = []) {
  const all = [extension, ...others].join(",");
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    args: [`--disable-extensions-except=${all}`, `--load-extension=${all}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  return { context, extensionId: new URL(worker.url()).host };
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

export { expect } from "@playwright/test";
