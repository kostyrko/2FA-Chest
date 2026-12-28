import type { BrowserContext } from "@playwright/test";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

/** Creates a vault with two accounts, and opens Spaces from Settings. */
async function openSpaces(context: BrowserContext, extensionId: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  const accounts = ["Bank", "Tracker"].map((issuer) => ({ ...newAccount(""), issuer, name: "me" }));
  await page.evaluate(
    async ({ password, accounts }) => {
      const send = (command: string, request: object) =>
        chrome.runtime.sendMessage({ to: "background", command, request });
      await send("setup", { password });
      const { value } = await send("view", {});
      for (const account of accounts) {
        const request = { account: { ...account, spaceId: value.spaces[0].id } };
        await send("addAccount", { ...request, evenIfDuplicate: true });
      }
    },
    { password: PASSWORD, accounts },
  );
  await page.goto(`chrome-extension://${extensionId}/settings/settings.html`);
  await page.getByRole("button", { name: "Manage spaces" }).click();
  await expect(page.getByRole("heading", { name: "Spaces" })).toBeVisible();
  const openPopup = async () => {
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 380, height: 600 });
    await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
    await expect(popup.getByRole("button", { name: "Add account" })).toBeVisible();
    return popup;
  };
  return { page, openPopup };
}

test("create a space, move an account, and switch between them", async ({
  context,
  extensionId,
}) => {
  const { page, openPopup } = await openSpaces(context, extensionId);
  let popup = await openPopup();
  await expect(popup.getByLabel("Space")).toHaveCount(0);
  await popup.close();

  await page.getByRole("button", { name: "New space" }).click();
  await page.getByLabel("Name").fill("personal");
  await page.getByRole("button", { name: "Create space" }).click();
  await expect(page.getByText("You already have a space with this name.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Personal" })).toHaveCount(0);
  await page.getByRole("button", { name: "Work" }).click();
  await page.getByRole("radio", { name: "Violet" }).check();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Work was created.")).toBeVisible();

  await page.getByRole("button", { name: "Edit Personal" }).click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("Tick the accounts that you want to move.")).toBeVisible();
  await page.getByLabel("Tracker, me").check();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("1 account was moved to Work.")).toBeVisible();
  await expect(page.locator(".spaces .who")).toHaveText(["Personal1 account", "Work1 account"]);

  await page.getByRole("button", { name: "Move Work up" }).click();
  await expect(page.locator(".spaces strong")).toHaveText(["Work", "Personal"]);

  popup = await openPopup();
  const who = popup.locator(".accounts .who");
  await expect(who).toHaveText(["TrackerWork · me", "BankPersonal · me"]);
  await popup.getByLabel("Space").selectOption("Work");
  await expect(who).toHaveText(["Trackerme"]);
  // A search still looks everywhere, and says where it found something.
  await popup.getByLabel("Search accounts").fill("bank");
  await expect(who).toHaveText(["BankPersonal · me"]);
  await popup.close();

  // The next popup opens with the same space, and adds to it.
  popup = await openPopup();
  await expect(popup.locator(".accounts .who")).toHaveText(["Trackerme"]);
  const chosen = popup.getByLabel("Space").locator("option:checked");
  await expect(chosen).toHaveText("Work");
  await popup.getByRole("button", { name: "Add account" }).click();
  await popup.getByLabel("Secret or setup link").fill("otpauth://totp/Wiki:me?secret=GEZDGNBV");
  await popup.keyboard.press("Enter");
  await expect(chosen).toHaveText("Work");
  await popup.getByRole("button", { name: "Save" }).click();
  await expect(popup.locator(".accounts .who")).toHaveText(["Wikime", "Trackerme"]);
});

test("rename a space, and delete one with or without its accounts", async ({
  context,
  extensionId,
}) => {
  const { page } = await openSpaces(context, extensionId);
  await page.getByRole("button", { name: "Edit Personal" }).click();
  await expect(page.getByText("This is your only space")).toBeVisible();
  await page.getByLabel("Name").fill("Home");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".spaces strong")).toHaveText(["Home"]);
  for (const name of ["Work", "Project"]) {
    await page.getByRole("button", { name: "New space" }).click();
    await page.getByRole("button", { name }).click();
    await page.getByRole("button", { name: "Create space" }).click();
    await expect(page.getByText(`${name} was created.`)).toBeVisible();
  }

  // Unless the user says otherwise, the accounts are kept.
  await page.getByRole("button", { name: "Edit Home" }).click();
  await page.getByRole("button", { name: "Delete space" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete Home?" });
  await expect(dialog.getByRole("button", { name: "Keep it" })).toBeFocused();
  await dialog.getByLabel("Move to", { exact: true }).selectOption("Project");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Home was deleted.")).toBeVisible();
  await expect(page.locator(".spaces .who")).toHaveText(["Work0 accounts", "Project2 accounts"]);

  await page.getByRole("button", { name: "Edit Project" }).click();
  await page.getByRole("button", { name: "Delete space" }).click();
  await page.getByLabel("Delete them too").check();
  await expect(page.getByText("The sites may still ask for these codes")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".spaces .who")).toHaveText(["Work0 accounts"]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".spaces .who")).toHaveText(["Work0 accounts", "Project2 accounts"]);
});

test("change the order of accounts, in one step", async ({ context, extensionId }) => {
  const { page, openPopup } = await openSpaces(context, extensionId);
  await page.getByRole("button", { name: "Edit Personal" }).click();
  await page.getByRole("button", { name: "Change the order" }).click();
  const names = page.locator(".spaces strong");
  await expect(names).toHaveText(["Tracker, me", "Bank, me"]);
  await expect(page.getByRole("button", { name: "Move Tracker, me up" })).toBeDisabled();
  await page.getByRole("button", { name: "Move Tracker, me down" }).click();
  await expect(names).toHaveText(["Bank, me", "Tracker, me"]);
  await expect(page.getByText("Tracker, me is now 2 of 2")).toBeAttached();
  // The keyboard stays on the account that moved.
  await expect(page.getByRole("button", { name: "Move Tracker, me up" })).toBeFocused();
  await page.getByRole("button", { name: "Save the order" }).click();
  await expect(page.getByText("The order was saved.")).toBeVisible();
  const popup = await openPopup();
  await expect(popup.locator(".accounts li strong")).toHaveText(["Bank", "Tracker"]);
});
