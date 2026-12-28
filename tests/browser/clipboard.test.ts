import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { PageCommands } from "../../src/shared/messages";
import { newAccount, PASSWORD } from "../support/vault";
import { DIST, expect, launch, test } from "./extension";

const asker =
  (page: Page) =>
  async (command: keyof PageCommands, request: object = {}) => {
    const message = { to: "background", command, request };
    return (await page.evaluate((each) => chrome.runtime.sendMessage(each), message)).value;
  };

/** What a paste would insert. */
async function pasted(page: Page): Promise<string> {
  const search = page.getByLabel("Search accounts");
  await search.fill("");
  await search.press("ControlOrMeta+v");
  const value = await search.inputValue();
  await search.fill("");
  return value;
}

test("copied codes stay in the clipboard unless the user turns clearing on", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  const ask = asker(page);
  await ask("setup", { password: PASSWORD });
  expect((await ask("state")).clearsClipboard).toBe(false);
  // Without the permission, which Chrome's own window asks for, the setting is shown as off.
  await ask("setClearsClipboard", { on: true });
  await page.goto(`chrome-extension://${extensionId}/settings/settings.html`);
  await expect(page.getByLabel(/^Clear the clipboard 30 seconds after/)).not.toBeChecked();
});

test("a copied code is gone from the clipboard after half a minute", async () => {
  test.setTimeout(120_000);
  const folder = await mkdtemp(join(tmpdir(), "2fa-chest-clipboard-"));
  const extension = join(folder, "extension");
  await cp(DIST, extension, { recursive: true });
  // Nobody can answer Chrome's own question in a test, so this copy has the permission already.
  const manifest = JSON.parse(await readFile(join(extension, "manifest.json"), "utf8"));
  manifest.permissions.push(...manifest.optional_permissions);
  delete manifest.optional_permissions;
  await writeFile(join(extension, "manifest.json"), JSON.stringify(manifest));

  const { context, extensionId } = await launch(join(folder, "profile"), extension);
  try {
    const page = await context.newPage();
    const url = (path: string) => `chrome-extension://${extensionId}/${path}`;
    await page.goto(url("setup/setup.html"));
    const ask = asker(page);
    await ask("setup", { password: PASSWORD });
    const { spaces } = await ask("view");
    await ask("addAccount", { account: { ...newAccount(spaces[0].id), issuer: "GitHub" } });

    await page.goto(url("settings/settings.html"));
    const setting = page.getByLabel(/^Clear the clipboard 30 seconds after/);
    await setting.check();
    await expect(page.getByText("The clipboard is cleared 30 seconds after")).toBeVisible();

    await page.goto(url("popup/popup.html"));
    await page.getByRole("button", { name: "Copy the code for GitHub" }).click();
    const copiedAt = Date.now();
    // Chrome copies in the background, so a paste right after the click could come too early.
    await expect(page.getByText("Copied").first()).toBeVisible();
    expect(await pasted(page)).toMatch(/^\d{8}$/);
    // Nothing of ours is open while it happens, and locking does not stop it.
    await ask("lock");
    await page.goto("about:blank");
    await page.waitForTimeout(copiedAt + 27_000 - Date.now());
    await page.goto(url("popup/popup.html"));
    await ask("unlock", { password: PASSWORD });
    await page.reload();
    expect(await pasted(page)).toMatch(/^\d{8}$/);
    await expect.poll(() => pasted(page), { timeout: 10_000 }).toBe("");
    expect(Date.now() - copiedAt).toBeGreaterThan(29_000);
  } finally {
    await context.close();
    await rm(folder, { recursive: true, force: true });
  }
});
