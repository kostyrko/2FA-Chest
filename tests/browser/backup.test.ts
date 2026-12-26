import { readFile, writeFile } from "node:fs/promises";
import type { BrowserContext, Page } from "@playwright/test";
import { newRecoveryKey } from "../../src/core/recovery-key";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

const ask = (page: Page, command: string, request: object) =>
  page.evaluate((message) => chrome.runtime.sendMessage({ to: "background", ...message }), {
    command,
    request,
  });

/** A vault with one account, and Settings on screen. */
async function openSettings(context: BrowserContext, extensionId: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await ask(page, "setup", { password: PASSWORD, recoveryKey: await newRecoveryKey() });
  const { value } = await ask(page, "view", {});
  await ask(page, "addAccount", { account: newAccount(value.spaces[0].id) });
  await page.goto(`chrome-extension://${extensionId}/settings/settings.html`);
  return page;
}

async function makeFile(page: Page) {
  await page.getByRole("button", { name: "Back up", exact: true }).click();
  await expect(page.getByLabel("My recovery key opens this file too")).toBeChecked();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Your password now").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByRole("heading", { name: "Choose a passphrase for the file" }),
  ).toBeVisible();
  const passphrase = (await page.locator(".passphrase").textContent()) ?? "";
  await page.getByRole("button", { name: "Continue" }).click();
  const save = page.getByRole("button", { name: "Save the file" });
  await expect(save).toBeDisabled();
  await page.getByLabel("I have stored the passphrase").check();
  const downloading = page.waitForEvent("download");
  await save.click();
  const download = await downloading;
  await expect(page.getByText("Not checked yet")).toBeVisible();
  return { passphrase, name: download.suggestedFilename(), path: await download.path() };
}

const check = async (page: Page, file: string, passphrase: string) => {
  await page.getByLabel("Backup file").setInputFiles(file);
  await page.getByLabel("Passphrase of the file").fill(passphrase);
  await page.getByRole("button", { name: "Check", exact: true }).click();
};

test("save a backup, and check the file that was really saved", async ({
  context,
  extensionId,
}) => {
  const page = await openSettings(context, extensionId);
  await expect(page.getByText("You have no checked backup.")).toBeVisible();
  const { passphrase, name, path } = await makeFile(page);
  expect(name).toMatch(/^2fa-chest-backup-\d{4}-\d\d-\d\d\.json$/);
  const file = await readFile(path, "utf8");
  for (const text of ["Zebra Bank", "tester-one", newAccount("").secret, passphrase]) {
    expect(file).not.toContain(text);
  }
  await expect(page.locator("#app")).not.toContainText(passphrase);

  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByText("Choose the file first.")).toBeVisible();
  await check(page, path, "not the passphrase");
  await expect(page.getByText("This file could not be opened.")).toBeVisible();
  const damaged = test.info().outputPath("damaged.json");
  await writeFile(damaged, file.replace(/.(?="}}$)/, "?"));
  await check(page, damaged, passphrase);
  await expect(page.getByText("This file could not be opened.")).toBeVisible();
  await writeFile(damaged, "something else");
  await check(page, damaged, passphrase);
  await expect(page.getByText("This is not a 2FA Chest backup")).toBeVisible();

  await check(page, path, passphrase);
  await expect(page.getByRole("heading", { name: "Backup checked" })).toBeVisible();
  await expect(page.getByText("Your account matches.")).toBeVisible();
  await page.getByRole("button", { name: "Go to Settings" }).click();
  await expect(page.getByText("You last checked a backup on")).toBeVisible();
});

test("after a lock, the check goes on where it was", async ({ context, extensionId }) => {
  const page = await openSettings(context, extensionId);
  const { passphrase, path } = await makeFile(page);
  await ask(page, "lock", {});
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Not checked yet")).toBeVisible();
  await check(page, path, passphrase);
  await expect(page.getByRole("heading", { name: "Backup checked" })).toBeVisible();
});

test("the popup reminds of accounts without a checked backup until told not to", async ({
  context,
  extensionId,
}) => {
  const page = await openSettings(context, extensionId);
  const popup = `chrome-extension://${extensionId}/popup/popup.html`;
  await page.goto(popup);
  await expect(page.getByText("1 account is not in a checked backup.")).toBeVisible();
  await page.getByRole("button", { name: "Hide this reminder" }).click();
  await expect(page.getByText("not in a checked backup")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: "Add account" })).toBeVisible();
  await expect(page.getByText("not in a checked backup")).toBeHidden();

  const { value } = await ask(page, "view", {});
  const account = { ...newAccount(value.spaces[0].id), secret: "MTIz", name: "another" };
  await ask(page, "addAccount", { account });
  await page.reload();
  await expect(page.getByText("2 accounts are not in a checked backup.")).toBeVisible();
  const opening = context.waitForEvent("page");
  await page.getByRole("button", { name: "Back up" }).click();
  await expect(
    (await opening).getByRole("heading", { name: "Back up your accounts" }),
  ).toBeVisible();
});
