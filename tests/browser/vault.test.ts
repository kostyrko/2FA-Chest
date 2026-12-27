import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { newAccount, PASSWORD } from "../support/vault";
import { DIST, expect, launch, test } from "./extension";

type AnyReply = { ok: boolean; value?: unknown; error?: string };

const ask = (page: Page, command: string, request: object = {}) =>
  page.evaluate((message) => chrome.runtime.sendMessage(message) as Promise<AnyReply>, {
    to: "background",
    command,
    request,
  });

async function openPage(context: BrowserContext, extensionId: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  return page;
}

async function addAccount(page: Page) {
  const view = (await ask(page, "view")).value as { spaces: { id: string }[] };
  return ask(page, "addAccount", { account: newAccount(view.spaces[0]?.id ?? "") });
}

const workerId = (page: Page) =>
  page.evaluate(async () => {
    const contextTypes = [chrome.runtime.ContextType.BACKGROUND];
    return (await chrome.runtime.getContexts({ contextTypes }))[0]?.contextId;
  });

async function stopServiceWorker(context: BrowserContext, page: Page) {
  const browserSession = await context.newCDPSession(page);
  await browserSession.send("ServiceWorker.enable");
  await browserSession.send("ServiceWorker.stopAllWorkers");
  await browserSession.detach();
}

test("the vault works through real pages and real storage", async ({ context, extensionId }) => {
  const page = await openPage(context, extensionId);
  expect(await ask(page, "state")).toMatchObject({ value: { vault: "none" } });
  expect(await ask(page, "setup", { password: PASSWORD })).toEqual({ ok: true, value: null });
  expect(await addAccount(page)).toMatchObject({ ok: true });
  expect(await ask(page, "view")).toMatchObject({
    value: { accounts: [{ issuer: "Zebra Bank", code: expect.stringMatching(/^\d{8}$/) }] },
  });

  const stored = JSON.stringify(await page.evaluate(() => chrome.storage.local.get(null)));
  for (const text of ["Zebra Bank", "tester-one", newAccount("").secret, "Personal", PASSWORD]) {
    expect(stored).not.toContain(text);
  }

  // Every open page hears about the lock.
  const heard = page.evaluate(
    () =>
      new Promise((done) => {
        chrome.runtime.onMessage.addListener((message) => {
          if (message.to === "pages") done(message.event);
        });
      }),
  );
  const other = await openPage(context, extensionId);
  await ask(other, "lock");
  expect(await heard).toBe("locked");
  expect(await ask(page, "view")).toEqual({ ok: false, error: "locked" });
  expect(await ask(page, "unlock", { password: "wrong password" })).toEqual({
    ok: false,
    error: "wrong-password",
  });
  expect(await ask(page, "unlock", { password: PASSWORD })).toEqual({ ok: true, value: null });
  expect(await ask(page, "view")).toMatchObject({ value: { accounts: [{ name: "tester-one" }] } });
});

test("the vault stays open when the service worker stops, and locks without its keeper", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);
  await ask(page, "setup", { password: PASSWORD });
  const before = await workerId(page);
  expect(before).toBeTruthy();
  await stopServiceWorker(context, page);
  expect(await ask(page, "state")).toMatchObject({ value: { vault: "unlocked" } });
  expect(await workerId(page)).not.toBe(before);
  expect(await addAccount(page)).toMatchObject({ ok: true });

  await page.evaluate(() => chrome.offscreen.closeDocument());
  expect(await ask(page, "state")).toMatchObject({ value: { vault: "locked" } });
});

test("closing the browser locks the vault and keeps the accounts", async () => {
  const profile = await mkdtemp(join(tmpdir(), "2fa-chest-"));
  try {
    const first = await launch(profile, DIST);
    const page = await openPage(first.context, first.extensionId);
    await ask(page, "setup", { password: PASSWORD });
    await addAccount(page);
    await first.context.close();

    const second = await launch(profile, DIST);
    const reopened = await openPage(second.context, second.extensionId);
    expect(await ask(reopened, "state")).toMatchObject({ value: { vault: "locked" } });
    await ask(reopened, "unlock", { password: PASSWORD });
    expect(await ask(reopened, "view")).toMatchObject({
      value: { accounts: [{ name: "tester-one" }] },
    });
    await second.context.close();
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test("the key goes after a minute without use, with nobody asking", async ({
  context,
  extensionId,
}) => {
  test.setTimeout(180_000);
  const page = await openPage(context, extensionId);
  await page.evaluate(() => chrome.storage.local.set({ device: { autoLockMinutes: 1 } }));
  const locked = page.evaluate(
    () =>
      new Promise((done) => {
        chrome.runtime.onMessage.addListener((message) => {
          if (message.to === "pages") done(Date.now());
        });
      }),
  );
  await ask(page, "setup", { password: PASSWORD });
  const unlockedAt = Date.now();
  const seconds = (((await locked) as number) - unlockedAt) / 1000;
  expect(seconds).toBeGreaterThan(55);
  // Chrome may delay timers of hidden pages by up to a minute.
  expect(seconds).toBeLessThan(125);
});

test("scripts in websites and other extensions get no answer", async () => {
  const folder = await mkdtemp(join(tmpdir(), "2fa-chest-"));
  const server = createServer((_, response) => {
    response.setHeader("Content-Type", "text/html");
    response.end("<!doctype html><title>Test</title>");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const website = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    // A copy of the extension that also runs a script in the website, as filling will.
    const copy = join(folder, "extension");
    await cp(DIST, copy, { recursive: true });
    const manifest = JSON.parse(await readFile(join(copy, "manifest.json"), "utf8"));
    manifest.content_scripts = [{ matches: ["http://127.0.0.1/*"], js: ["probe.js"] }];
    await writeFile(join(copy, "manifest.json"), JSON.stringify(manifest));
    await writeFile(
      join(copy, "probe.js"),
      `const attempt = (start) => Promise.race([
        Promise.resolve().then(start).then((value) => JSON.stringify(value) ?? "none", () => "refused"),
        new Promise((done) => setTimeout(() => done("none"), 1500)),
      ]);
      (async () => {
        const results = {
          background: await attempt(() => chrome.runtime.sendMessage({ to: "background", command: "view", request: {} })),
          keeper: await attempt(() => chrome.runtime.sendMessage({ to: "keeper", command: "view", request: {} })),
          lock: await attempt(() => chrome.runtime.sendMessage({ to: "keeper", command: "lock", request: {} })),
          storage: await attempt(() => chrome.storage.local.get(null)),
        };
        document.documentElement.dataset.results = JSON.stringify(results);
      })();`,
    );
    const stranger = join(folder, "stranger");
    await cp(join(DIST, "icons"), stranger, { recursive: true });
    await writeFile(
      join(stranger, "manifest.json"),
      JSON.stringify({ manifest_version: 3, name: "Stranger", version: "1" }),
    );
    await writeFile(join(stranger, "page.html"), "<!doctype html><title>Stranger</title>");

    const { context, extensionId } = await launch(join(folder, "profile"), copy, [stranger]);
    const page = await openPage(context, extensionId);
    await ask(page, "setup", { password: PASSWORD });

    const site = await context.newPage();
    await site.goto(website);
    const html = site.locator("html");
    await expect(html).toHaveAttribute("data-results", /./, { timeout: 15_000 });
    const results = JSON.parse((await html.getAttribute("data-results")) ?? "{}");
    for (const each of ["background", "keeper", "lock"]) {
      expect(["none", "refused"], each).toContain(results[each]);
    }
    expect(results.storage).toBe("refused");

    const strangerId = await findExtension(context, "Stranger");
    const other = await context.newPage();
    await other.goto(`chrome-extension://${strangerId}/page.html`);
    for (const to of ["background", "keeper"]) {
      const answer = await other.evaluate(
        ([id, addressee]) =>
          chrome.runtime
            .sendMessage(id as string, { to: addressee, command: "view", request: {} })
            .then((reply) => reply ?? "none")
            .catch(() => "refused"),
        [extensionId, to],
      );
      expect(["none", "refused"]).toContain(answer);
    }

    // The same command works from the extension's own page, so the checks above mean something.
    expect(await ask(page, "view")).toMatchObject({ ok: true });
    await context.close();
  } finally {
    server.close();
    await rm(folder, { recursive: true, force: true });
  }
});

async function findExtension(context: BrowserContext, name: string): Promise<string> {
  const page = await context.newPage();
  await page.goto("chrome://extensions");
  const id = await page.evaluate(async (wanted) => {
    const api = (
      chrome as unknown as {
        developerPrivate: { getExtensionsInfo(): Promise<{ id: string; name: string }[]> };
      }
    ).developerPrivate;
    return (await api.getExtensionsInfo()).find((each) => each.name === wanted)?.id;
  }, name);
  await page.close();
  if (!id) throw new Error(`${name} is not loaded`);
  return id;
}

test("closing the last window locks the vault, also where Chrome goes on running", async ({
  context,
  extensionId,
}) => {
  const page = await openPage(context, extensionId);
  await ask(page, "setup", { password: PASSWORD });
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("No service worker");
  // Chrome on Linux ends with its last window, so here it only looks as if there were none.
  await worker.evaluate(() => {
    chrome.windows.getAll = (async () => []) as never;
  });
  const closing = await page.evaluate(async () => (await chrome.windows.create({}))?.id ?? 0);
  expect(await ask(page, "state")).toMatchObject({ value: { vault: "unlocked" } });
  await page.evaluate((id) => chrome.windows.remove(id), closing);
  await expect
    .poll(async () => (await ask(page, "state")).value)
    .toMatchObject({ vault: "locked" });
});
