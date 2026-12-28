import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./extension";
import { addReader, lock, pretend } from "./passkey";

const PASSWORD = "an invented password, long enough";

async function openSetup(context: BrowserContext, extensionId: string) {
  await pretend(context, "macOS");
  const page = await context.newPage();
  await addReader(context, page);
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await page.getByRole("button", { name: "Continue without a password" }).click();
  await expect(page.getByText("This is dangerous.")).toBeVisible();
  return page;
}

const openPage = (page: Page, extensionId: string, path: string) =>
  page.goto(`chrome-extension://${extensionId}/${path}`);

async function storeKey(page: Page, button: string) {
  await expect(page.getByRole("heading", { name: "Your recovery key" })).toBeVisible();
  await expect(page.getByRole("button", { name: /without a recovery key/ })).toHaveCount(0);
  await page.getByLabel("I have printed it or written it down.").check();
  await page.getByRole("button", { name: button }).click();
}

test("use it without a lock after the warning, then add a password", async ({
  context,
  extensionId,
}) => {
  const page = await openSetup(context, extensionId);
  const go = page.getByRole("button", { name: "Use it without a lock" });
  await expect(go).toBeDisabled();
  await page.getByLabel(/^I understand/).check();
  await go.click();
  await expect(page.getByRole("heading", { name: "Your vault is ready" })).toBeVisible();
  await expect(page.getByText("keep another way into each of them")).toBeVisible();

  await openPage(page, extensionId, "popup/popup.html");
  await expect(page.getByText("No accounts yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Lock" })).toHaveCount(0);
  await lock(page);
  await page.reload();
  await expect(page.getByText("No accounts yet.")).toBeVisible();

  await openPage(page, extensionId, "settings/settings.html");
  await expect(page.getByRole("heading", { name: "No lock" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recovery key" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add a password" }).click();
  await page.getByRole("button", { name: "Use my own password" }).click();
  await page.getByLabel("Your password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("The same password again").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("I have stored my password").check();
  await page.getByRole("button", { name: "Add this password" }).click();
  await expect(page.getByText("Your vault now has a password.")).toBeVisible();
  await expect(page.getByText("anyone at this computer can see and copy")).toBeVisible();
  await lock(page);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  // And back again, after the same warning.
  await page.getByRole("button", { name: "Remove password" }).click();
  await page.getByLabel("Your password now").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel(/^I understand/).check();
  await go.click();
  await expect(page.getByText("2FA Chest has no lock now.")).toBeVisible();
});

test("Touch ID alone, with a recovery key as the way back", async ({ context, extensionId }) => {
  const page = await openSetup(context, extensionId);
  await page.getByRole("button", { name: "Use Touch ID" }).click();
  await page.getByRole("button", { name: "Make the passkey" }).click();
  await storeKey(page, "Continue");
  await page.getByRole("button", { name: "Create the vault" }).click();
  await expect(page.getByRole("heading", { name: "Your vault is ready" })).toBeVisible();
  await expect(page.getByText("keep another way into each of them")).toBeVisible();

  await openPage(page, extensionId, "settings/settings.html");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await lock(page);
  await page.getByRole("button", { name: "Unlock with Touch ID" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  // Touch ID confirms what a password would.
  await page.getByLabel("Lock after this time without use").selectOption("30");
  await page.getByRole("button", { name: "Lock after 30 minutes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn it off" })).toHaveCount(1);

  await lock(page);
  await expect(page.getByLabel("Password")).toHaveCount(0);
  const opening = context.waitForEvent("page");
  await page.getByRole("button", { name: "Use your recovery key" }).click();
  await expect((await opening).getByLabel("Recovery key")).toBeVisible();
});

test("turn on Touch ID for a vault without a lock", async ({ context, extensionId }) => {
  const page = await openSetup(context, extensionId);
  await page.getByLabel(/^I understand/).check();
  await page.getByRole("button", { name: "Use it without a lock" }).click();
  await expect(page.getByRole("heading", { name: "Your vault is ready" })).toBeVisible();
  await openPage(page, extensionId, "settings/settings.html");
  await page.getByRole("button", { name: "Turn on Touch ID" }).click();
  await page.getByRole("button", { name: "Make the passkey" }).click();
  await storeKey(page, "Save this key");
  await expect(page.getByText("You can now unlock with Touch ID.")).toBeVisible();
  await lock(page);
  await page.getByRole("button", { name: "Unlock with Touch ID" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});
