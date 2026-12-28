import type { Page } from "@playwright/test";
import type { PageCommands } from "../../src/shared/messages";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

const url = (id: string, path: string) => `chrome-extension://${id}/${path}`;

async function vaultWithAccount(page: Page, id: string) {
  await page.goto(url(id, "setup/setup.html"));
  const ask = async (command: keyof PageCommands, request: object = {}) => {
    const message = { to: "background", command, request };
    return (await page.evaluate((each) => chrome.runtime.sendMessage(each), message)).value;
  };
  await ask("setup", { password: PASSWORD });
  const { spaces } = await ask("view");
  const account = { ...newAccount(spaces[0].id), issuer: "GitHub" };
  const { added } = await ask("addAccount", { account });
  await ask("editAccount", { id: added, changes: { issuer: "Renamed" } });
  await ask("lock");
}

test("a vault that can't be read goes back to an earlier version", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await vaultWithAccount(page, extensionId);
  // The newest version is still there, but no longer what was saved.
  await page.evaluate(async () => {
    const { pointer } = (await chrome.storage.local.get("pointer")) as {
      pointer: { current: { vault: number } };
    };
    const key = `record:vault:${pointer.current.vault}`;
    const record = (await chrome.storage.local.get(key))[key] as { data: string };
    await chrome.storage.local.set({
      [key]: { ...record, data: `AAAA${record.data.slice(4)}` },
    });
  });

  // This shows only once the password has opened the lock.
  await page.goto(url(extensionId, "popup/popup.html"));
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Password").press("Enter");
  await expect(page.getByText("Your vault could not be read")).toBeVisible();
  const opening = context.waitForEvent("page");
  await page.getByRole("button", { name: "See what you can do" }).click();
  const help = await opening;
  await expect(help.getByRole("heading", { name: "Go back to an earlier version" })).toBeVisible();
  await help.getByLabel("Password").fill("not the password");
  await help.getByRole("button", { name: "Go back" }).click();
  await expect(help.getByText("That password didn't work.")).toBeVisible();
  await help.getByLabel("Password").fill(PASSWORD);
  await help.getByRole("button", { name: "Go back" }).click();
  await expect(help.getByRole("heading", { name: "Your vault is open again" })).toBeVisible();
  await help.goto(url(extensionId, "popup/popup.html"));
  await expect(help.getByText("GitHub")).toBeVisible();
});

test("someone without a password and a recovery key can start again", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await vaultWithAccount(page, extensionId);
  await page.goto(url(extensionId, "recovery/recovery.html"));
  await expect(page.getByText("This vault has no recovery key")).toBeVisible();
  await page.getByRole("button", { name: "Start again…" }).click();
  await expect(page.getByText("This deletes the vault on this computer for good.")).toBeVisible();
  const word = page.getByLabel("Type DELETE to confirm");
  const before = await page.evaluate(() => chrome.storage.local.get(null));
  await word.fill("delete");
  await word.press("Enter");
  await expect(page.getByText("Type the word DELETE in capital letters.")).toBeVisible();
  expect(await page.evaluate(() => chrome.storage.local.get(null))).toEqual(before);
  await word.fill("DELETE");
  await page.getByRole("button", { name: "Delete the vault" }).click();
  await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
  expect(await page.evaluate(() => chrome.storage.local.get(null))).toEqual({});
});
