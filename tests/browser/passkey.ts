import type { BrowserContext, Page } from "@playwright/test";
import { PASSWORD } from "../support/vault";
import { expect } from "./extension";

type System = "macOS" | "Windows" | "Linux";

/** Makes every page think that it runs on this system. */
export const pretend = (context: BrowserContext, system: System) =>
  context.addInitScript((platform) => {
    Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform } });
  }, system);

/** A page on a computer with this system and a simulated fingerprint reader. */
export async function openSettings(
  context: BrowserContext,
  extensionId: string,
  { system = "macOS" as System, hasPrf = true } = {},
) {
  await pretend(context, system);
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

export async function addReader(context: BrowserContext, page: Page, hasPrf = true) {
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

export async function startTurningOn(page: Page, name: string) {
  await page.getByRole("button", { name: `Turn on ${name}` }).click();
  await page.getByLabel("Your password now").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Make the passkey" }).click();
}

export const lock = (page: Page) =>
  page.evaluate(() =>
    chrome.runtime.sendMessage({ to: "background", command: "lock", request: {} }),
  );
