import type { BrowserContext, Page } from "@playwright/test";
import { newRecoveryKey } from "../../src/core/recovery-key";
import { PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

// Each test runs the slow password step many times, which takes long on a busy machine.
test.describe.configure({ timeout: 45_000 });

/** Creates a vault with a recovery key, and opens Settings from the popup. */
async function openSettings(context: BrowserContext, extensionId: string) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  const request = { password: PASSWORD, recoveryKey: await newRecoveryKey() };
  await popup.evaluate(
    (setup) => chrome.runtime.sendMessage({ to: "background", command: "setup", request: setup }),
    request,
  );
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  const opening = context.waitForEvent("page");
  await popup.getByRole("button", { name: "Settings" }).click();
  const page = await opening;
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  return { page, popup };
}

const givePassword = async (page: Page, password: string, button: string) => {
  await page.getByLabel("Your password now").fill(password);
  await page.getByRole("button", { name: button, exact: true }).click();
};

test("change the auto-lock time, and give the password for a longer one", async ({
  context,
  extensionId,
}) => {
  const { page } = await openSettings(context, extensionId);
  const time = page.getByLabel("Lock after this time without use");
  await expect(time).toHaveValue("5");
  await time.selectOption("1");
  await expect(page.getByText("Saved.")).toBeVisible();
  await time.selectOption("30");
  await givePassword(page, "not the password", "Lock after 30 minutes");
  await expect(page.getByText("That password didn't work.")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(time).toHaveValue("1");
  await time.selectOption("30");
  await givePassword(page, PASSWORD, "Lock after 30 minutes");
  await expect(time).toHaveValue("30");
  await expect(page.getByText("Saved.")).toBeVisible();
});

test("change the password", async ({ context, extensionId }) => {
  const { page, popup } = await openSettings(context, extensionId);
  await page.getByRole("button", { name: "Change password" }).click();
  await givePassword(page, PASSWORD, "Continue");
  await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
  const chosen = (await page.locator(".passphrase").textContent()) ?? "";
  await page.getByRole("button", { name: "Continue" }).click();
  const save = page.getByRole("button", { name: "Change password" });
  await expect(save).toBeDisabled();
  await page.getByLabel("I have stored my password").check();
  await save.click();
  await expect(page.getByText("Your password was changed.")).toBeVisible();
  await expect(page.locator("#app")).not.toContainText(chosen);

  await popup.getByRole("button", { name: "Lock" }).click();
  await popup.getByLabel("Password").fill(PASSWORD);
  await popup.keyboard.press("Enter");
  await expect(popup.getByText("That password didn't work.")).toBeVisible();
  await popup.getByLabel("Password").fill(chosen);
  await popup.keyboard.press("Enter");
  await expect(popup.getByText("No accounts yet.")).toBeVisible();
});

test("replace the recovery key, turn it off, and lock halfway", async ({
  context,
  extensionId,
}) => {
  const { page, popup } = await openSettings(context, extensionId);
  const startNewKey = async (button: string) => {
    await page.getByRole("button", { name: button }).click();
    await givePassword(page, PASSWORD, "Continue");
    await expect(page.getByRole("heading", { name: "Your recovery key" })).toBeVisible();
  };
  await startNewKey("Make a new key");
  await expect(page.getByText("Your old recovery key stops working")).toBeVisible();
  await page.getByLabel("I have printed it").check();
  await page.getByRole("button", { name: "Save this key" }).click();
  await expect(page.getByText("Your new recovery key works from now on.")).toBeVisible();

  await page.getByRole("button", { name: "Turn it off" }).click();
  await givePassword(page, PASSWORD, "Turn it off");
  await expect(page.getByText("Your recovery key was turned off.")).toBeVisible();

  // Someone may have written down the key that was on screen, so the page speaks up.
  await startNewKey("Make a recovery key");
  const key = (await page.locator(".recovery-key").textContent()) ?? "";
  await popup.getByRole("button", { name: "Lock" }).click();
  await expect(page.getByRole("heading", { name: "2FA Chest is locked" })).toBeVisible();
  await expect(page.locator("#app")).not.toContainText(key);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page.getByText("2FA Chest was locked before you finished")).toBeVisible();
  await expect(page.getByText("You have no recovery key.")).toBeVisible();
});
