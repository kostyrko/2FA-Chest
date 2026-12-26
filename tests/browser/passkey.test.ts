import type { BrowserContext, Page } from "@playwright/test";
import { PASSWORD } from "../support/vault";
import { expect, openRealPopup, test } from "./extension";

type System = "macOS" | "Windows" | "Linux";

/** A page on a computer with this system and a simulated fingerprint reader. */
async function openSettings(
  context: BrowserContext,
  extensionId: string,
  { system = "macOS" as System, hasPrf = true } = {},
) {
  await context.addInitScript((platform) => {
    Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform } });
  }, system);
  const page = await context.newPage();
  const reader = await addReader(context, page, hasPrf);
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await page.evaluate(
    (password) =>
      chrome.runtime.sendMessage({ to: "background", command: "setup", request: { password } }),
    PASSWORD,
  );
  await page.goto(`chrome-extension://${extensionId}/settings/settings.html`);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  return { page, reader };
}

async function addReader(context: BrowserContext, page: Page, hasPrf = true) {
  const devtools = await context.newCDPSession(page);
  await devtools.send("WebAuthn.enable");
  const { authenticatorId } = await devtools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      ctap2Version: "ctap2_1",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf,
    },
  });
  return {
    count: async () =>
      (await devtools.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length,
  };
}

async function startTurningOn(page: Page, name: string) {
  await page.getByRole("button", { name: `Turn on ${name}` }).click();
  await page.getByLabel("Your password now").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Make the passkey" }).click();
}

const lock = (page: Page) =>
  page.evaluate(() =>
    chrome.runtime.sendMessage({ to: "background", command: "lock", request: {} }),
  );

test("turn on Touch ID, unlock with it, and turn it off", async ({ context, extensionId }) => {
  const { page, reader } = await openSettings(context, extensionId);
  await startTurningOn(page, "Touch ID");
  await expect(page.getByText("You can now unlock with Touch ID.")).toBeVisible();
  expect(await reader.count()).toBe(1);

  await lock(page);
  const unlock = page.getByRole("button", { name: "Unlock with Touch ID" });
  await unlock.click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  // The password works beside it.
  await lock(page);
  await expect(unlock).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  await page.getByRole("button", { name: "Turn it off" }).click();
  await page.getByLabel("Your password now").fill(PASSWORD);
  await page.getByRole("button", { name: "Turn it off" }).click();
  await expect(page.getByText("Only your password unlocks 2FA Chest now.")).toBeVisible();
  await lock(page);
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(unlock).toHaveCount(0);
});

test("a refused fingerprint leaves the password and another try", async ({
  context,
  extensionId,
}) => {
  const { page } = await openSettings(context, extensionId);
  await startTurningOn(page, "Touch ID");
  await expect(page.getByText("You can now unlock with Touch ID.")).toBeVisible();
  await lock(page);
  // As if the user cancelled the system's prompt, once. The simulated reader can't do that.
  await page.evaluate(() => {
    const refused = new DOMException("Cancelled", "NotAllowedError");
    navigator.credentials.get = () => {
      Reflect.deleteProperty(navigator.credentials, "get");
      return Promise.reject(refused);
    };
  });
  const unlock = page.getByRole("button", { name: "Unlock with Touch ID" });
  await unlock.click();
  await expect(page.getByText("That didn't unlock it.")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeFocused();
  await unlock.click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("the small window asks at once and closes itself", async ({ context, extensionId }) => {
  const { page } = await openSettings(context, extensionId);
  await startTurningOn(page, "Touch ID");
  await expect(page.getByText("You can now unlock with Touch ID.")).toBeVisible();
  await lock(page);
  // In the same tab, because the simulated reader belongs to it.
  await page.goto(`chrome-extension://${extensionId}/unlock/unlock.html`);
  await expect(page.getByRole("heading", { name: "Unlocked" })).toBeVisible();
});

test("the popup opens the small window for it", async ({ context, extensionId }) => {
  const { page } = await openSettings(context, extensionId);
  await startTurningOn(page, "Touch ID");
  await expect(page.getByText("You can now unlock with Touch ID.")).toBeVisible();
  await lock(page);
  const site = await context.newPage();
  await site.goto(`chrome-extension://${extensionId}/icons/32.png`);
  const popup = await openRealPopup(context, extensionId, site);
  const opening = context.waitForEvent("page");
  await popup.click("Unlock with your passkey");
  const opened = await opening;
  await expect(opened).toHaveURL(/unlock\/unlock\.html$/);
  await expect(opened.getByRole("heading", { name: "2FA Chest" })).toBeVisible();
});

test("a passkey that can't open a vault is not accepted", async ({ context, extensionId }) => {
  const { page } = await openSettings(context, extensionId, { hasPrf: false });
  await startTurningOn(page, "Touch ID");
  await expect(page.getByText("This passkey can't open your vault.")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("button", { name: "Turn on Touch ID" })).toBeVisible();
});

test("Windows Hello is a beta, and Linux has no such option", async ({ context, extensionId }) => {
  const { page } = await openSettings(context, extensionId, { system: "Windows" });
  await expect(page.getByRole("button", { name: "Turn on Windows Hello" })).toBeVisible();
  await expect(page.getByText("Beta: we have not tested this")).toBeVisible();
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: { platform: "Linux" },
    });
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Turn on/ })).toHaveCount(0);
});
