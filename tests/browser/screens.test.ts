import type { Page } from "@playwright/test";
import { expect, test } from "./extension";

/** Invented, and strong enough for setup to accept it. */
const PASSWORD = "wobbly kettle under purple tax";

const address = (extensionId: string, page: "popup" | "setup" | "recovery") =>
  `chrome-extension://${extensionId}/${page}/${page}.html`;

/** Creates a vault through the screens, and returns its recovery key. */
async function setUp(page: Page, extensionId: string): Promise<string> {
  await page.goto(address(extensionId, "setup"));
  await page.getByRole("button", { name: "Use my own password" }).click();
  await page.getByLabel("Your password").fill(PASSWORD);
  await page.getByLabel("The same password again").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const key = (await page.locator(".recovery-key").textContent()) ?? "";
  await page.getByLabel("I have printed it").check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("I have stored my password").check();
  await page.getByRole("button", { name: "Create the vault" }).click();
  await expect(page.getByRole("heading", { name: "Your vault is ready" })).toBeVisible();
  return key;
}

test("installing opens setup, and nothing is stored before it is finished", async ({ context }) => {
  const isSetup = (page: Page) => page.url().endsWith("/setup/setup.html");
  await expect.poll(() => context.pages().some(isSetup)).toBe(true);
  const page = context.pages().find(isSetup) as Page;
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Continue without a recovery key" }).click();
  await expect(page.getByRole("heading", { name: "Good to know" })).toBeVisible();
  await expect(page.getByText("You chose no recovery key.")).toBeVisible();
  expect(await page.evaluate(() => chrome.storage.local.get(null))).toEqual({});
});

test("setup with the suggested passphrase, which then unlocks", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(address(extensionId, "setup"));
  const passphrase = page.locator(".passphrase");
  const first = await passphrase.textContent();
  await page.getByRole("button", { name: "New suggestion" }).click();
  const chosen = (await passphrase.textContent()) ?? "";
  expect(chosen).not.toBe(first);

  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(passphrase).toHaveText(chosen);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue without a recovery key" }).click();
  const create = page.getByRole("button", { name: "Create the vault" });
  await expect(create).toBeDisabled();
  await page.getByLabel("I have stored my password").check();
  await create.click();
  await expect(page.getByRole("heading", { name: "Your vault is ready" })).toBeVisible();

  const popup = await context.newPage();
  await popup.goto(address(extensionId, "popup"));
  await popup.getByRole("button", { name: "Lock" }).click();
  await popup.getByLabel("Password").fill(chosen);
  await popup.keyboard.press("Enter");
  await expect(popup.getByText("No accounts yet.")).toBeVisible();

  // Setup never offers to replace an existing vault.
  await page.reload();
  await expect(page.getByText("2FA Chest is already set up.")).toBeVisible();
});

test("setup explains why a password is refused", async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(address(extensionId, "setup"));
  await page.getByRole("button", { name: "Use my own password" }).click();
  const password = page.getByLabel("Your password");
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await password.fill("short");
  await next.click();
  await expect(page.getByText("Use at least 12 characters.")).toBeVisible();
  await password.fill("passwordpassword");
  await next.click();
  await expect(page.getByText("too easy to guess")).toBeVisible();
  await password.fill(PASSWORD);
  await next.click();
  await expect(page.getByText("The two passwords are not the same.")).toBeVisible();
});

test("wrong passwords, the wait, and locking every open popup", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await setUp(page, extensionId);
  await page.goto(address(extensionId, "popup"));
  const other = await context.newPage();
  await other.goto(address(extensionId, "popup"));
  await expect(other.getByText("No accounts yet.")).toBeVisible();
  await page.getByRole("button", { name: "Lock" }).click();
  await expect(other.getByRole("heading", { name: "2FA Chest is locked" })).toBeVisible();
  await expect(other.getByText("No accounts yet.")).toHaveCount(0);

  const password = page.getByLabel("Password");
  const unlock = page.locator("button[type=submit]");
  await expect(password).toBeFocused();
  for (let attempt = 1; attempt <= 3; attempt++) {
    await password.fill(`wrong password ${attempt}`);
    await unlock.click();
    await expect(page.getByText("That password didn't work.")).toBeVisible();
    await expect(password).toHaveValue("");
  }
  await expect(unlock).toHaveText(/Try again in \d seconds?/);
  await expect(unlock).toBeDisabled();
  await page.reload();
  await expect(unlock).toBeDisabled();
  await expect(unlock).toBeEnabled({ timeout: 8000 });
  await password.fill(PASSWORD);
  await unlock.click();
  await expect(page.getByText("No accounts yet.")).toBeVisible();
});

test("a damaged vault is reported and left alone", async ({ context, extensionId }) => {
  const page = await context.newPage();
  await setUp(page, extensionId);
  await page.evaluate(() => chrome.storage.local.set({ pointer: "damaged" }));
  const before = await page.evaluate(() => chrome.storage.local.get(null));
  await page.goto(address(extensionId, "popup"));
  await expect(page.getByText("Your vault could not be read")).toBeVisible();
  await page.goto(address(extensionId, "setup"));
  await expect(page.getByText("Your vault could not be read")).toBeVisible();
  expect(await page.evaluate(() => chrome.storage.local.get(null))).toEqual(before);
});

test("a forgotten password is replaced with the recovery key", async ({ context, extensionId }) => {
  const page = await context.newPage();
  const key = await setUp(page, extensionId);
  const popup = await context.newPage();
  await popup.goto(address(extensionId, "popup"));
  await popup.getByRole("button", { name: "Lock" }).click();
  const opening = context.waitForEvent("page");
  await popup.getByRole("button", { name: "Forgot your password?" }).click();
  const recovery = await opening;

  const field = recovery.getByLabel("Recovery key");
  const next = recovery.getByRole("button", { name: "Continue", exact: true });
  await field.fill(key.slice(0, -1));
  await next.click();
  await expect(recovery.getByText("Something is mistyped.")).toBeVisible();
  await field.fill(key.toLowerCase().replaceAll("-", " "));
  await next.click();
  await expect(recovery.getByRole("heading", { name: "Choose a password" })).toBeVisible();
  const password = (await recovery.locator(".passphrase").textContent()) ?? "";
  await next.click();
  const newKey = (await recovery.locator(".recovery-key").textContent()) ?? "";
  expect(newKey).not.toBe(key);

  // On paper, there are only the key and what it is for.
  await recovery.emulateMedia({ media: "print" });
  await expect(recovery.locator("#app > .lid, main > *").filter({ visible: true })).toHaveCount(2);
  await recovery.emulateMedia({ media: "screen" });

  await recovery.getByLabel("I have printed it").check();
  await recovery.getByRole("button", { name: "Save and unlock" }).click();
  await expect(recovery.getByRole("heading", { name: "You're back in" })).toBeVisible();
  await expect(recovery.locator("main")).not.toContainText(newKey);

  const reopened = await context.newPage();
  await reopened.goto(address(extensionId, "popup"));
  await reopened.getByRole("button", { name: "Lock" }).click();
  await reopened.getByLabel("Password").fill(password);
  await reopened.keyboard.press("Enter");
  await expect(reopened.getByText("No accounts yet.")).toBeVisible();

  await recovery.goto(address(extensionId, "recovery"));
  await field.fill(key);
  await next.click();
  await expect(recovery.getByText("replaced by a newer one")).toBeVisible();
});
