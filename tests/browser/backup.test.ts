import { readFile, writeFile } from "node:fs/promises";
import type { BrowserContext, Page } from "@playwright/test";
import { backupContent } from "../../src/core/backup";
import { newRecoveryKey, readRecoveryKey } from "../../src/core/recovery-key";
import { makeBackupFile } from "../../src/vault/backup-file";
import { backupKeyFrom } from "../../src/vault/encryption";
import { argon2id, newAccount, PASSWORD, QUICK_COST } from "../support/vault";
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

const OTHER_PASSPHRASE = "invented backup passphrase";

/** A file from another computer, with one counter-based and two time-based accounts. */
async function otherFile(recoveryKey: string) {
  const spaces = [{ id: "a", name: "Personal", color: "#2E8B62" }];
  const saved = { sites: [], pinned: false, createdAt: "2026-12-26T19:00:00.000Z" };
  const account = (id: string, order: number, changes: object) => ({
    ...{ ...newAccount("a"), ...saved, id, order },
    ...changes,
  });
  const accounts = [
    account("1", 1, { name: "from the backup" }),
    account("2", 2, { issuer: "Yak Mail", secret: "MTIz" }),
    account("3", 3, { issuer: "Xylo Post", type: "hotp", secret: "MTIzNDU=" }),
  ];
  const content = backupContent({ spaces, accounts }, { "3": 7 }, null);
  const backupKey = await backupKeyFrom((await readRecoveryKey(recoveryKey)) as never);
  const backup = { content, createdAt: saved.createdAt, passphrase: OTHER_PASSPHRASE, backupKey };
  const path = test.info().outputPath("other.json");
  await writeFile(path, await makeBackupFile(backup, argon2id, QUICK_COST));
  return path;
}

test("restore on a new computer, at the end of setup, with the recovery key", async ({
  context,
  extensionId,
}) => {
  const recoveryKey = await newRecoveryKey();
  const path = await otherFile(recoveryKey);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue without a recovery key" }).click();
  await page.getByLabel("I have stored my password").check();
  await page.getByRole("button", { name: "Create the vault" }).click();
  await page.getByRole("button", { name: "Restore from a backup" }).click();

  await page.getByLabel("Backup file").setInputFiles(path);
  await page.getByRole("button", { name: "Use my recovery key instead" }).click();
  const key = page.getByLabel("Recovery key");
  const open = page.getByRole("button", { name: "Open the file" });
  await key.fill(recoveryKey.slice(1));
  await open.click();
  await expect(page.getByText("Something is mistyped.")).toBeVisible();
  await key.fill(await newRecoveryKey());
  await open.click();
  await expect(page.getByText("This key doesn't open the file.")).toBeVisible();
  await key.fill(recoveryKey);
  await open.click();
  await expect(page.getByRole("heading", { name: "New: 3" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Replace everything" })).toBeHidden();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText("3 accounts were added.")).toBeVisible();
  await expect(page.getByText("ask for another one")).toBeVisible();

  await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await expect(page.locator(".accounts li")).toHaveCount(3);
  await expect(page.getByText("not in a checked backup")).toBeHidden();
});

test("merge with a changed account, then replace everything", async ({ context, extensionId }) => {
  const path = await otherFile(await newRecoveryKey());
  const page = await openSettings(context, extensionId);
  const { value } = await ask(page, "view", {});
  const extra = { ...newAccount(value.spaces[0].id), secret: "MTIzNA==", issuer: "Extra" };
  await ask(page, "addAccount", { account: extra });
  const open = async () => {
    await page.goto(`chrome-extension://${extensionId}/settings/settings.html`);
    await page.getByRole("button", { name: "Restore" }).click();
    await page.getByLabel("Backup file").setInputFiles(path);
    await page.getByLabel("Passphrase of the file").fill(OTHER_PASSPHRASE);
    await page.getByRole("button", { name: "Open the file" }).click();
    await expect(page.getByRole("heading", { name: "What is in this backup" })).toBeVisible();
  };
  await open();
  await expect(page.getByRole("heading", { name: "New: 2" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Changed: 1" })).toBeVisible();
  await expect(page.getByLabel("In your vault")).toBeChecked();
  await page.getByLabel("In the backup").check();
  await page.getByRole("button", { name: "Merge" }).click();
  await expect(page.getByText("2 accounts were added. 1 account was taken")).toBeVisible();

  await open();
  await expect(page.getByRole("heading", { name: "The same: 3" })).toBeVisible();
  await page.getByRole("button", { name: "Replace everything" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("This account will be deleted:");
  await expect(dialog).toContainText("Extra, tester-one");
  await dialog.getByRole("button", { name: "Keep my vault" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Replace everything" }).click();
  await dialog.getByRole("button", { name: "Replace", exact: true }).click();
  await expect(page.getByText("Your accounts are now as they were")).toBeVisible();
  await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await expect(page.locator(".accounts li")).toHaveCount(3);
  await expect(page.getByText("Extra")).toBeHidden();
});

test("a lock closes the opened backup", async ({ context, extensionId }) => {
  const path = await otherFile(await newRecoveryKey());
  const page = await openSettings(context, extensionId);
  await page.getByRole("button", { name: "Restore" }).click();
  await page.getByLabel("Backup file").setInputFiles(path);
  await page.getByLabel("Passphrase of the file").fill(OTHER_PASSPHRASE);
  await page.getByRole("button", { name: "Open the file" }).click();
  await expect(page.getByText("Yak Mail")).toBeVisible();
  await ask(page, "lock", {});
  await expect(page.getByText("2FA Chest is locked")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Yak Mail");
});
