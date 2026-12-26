import { newAccount, PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

test("undo a deletion at once, go back later, and remove an account for good", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  const open = (path: string) => page.goto(`chrome-extension://${extensionId}/${path}`);
  const ask = (command: string, request: object) =>
    page.evaluate((message) => chrome.runtime.sendMessage({ to: "background", ...message }), {
      command,
      request,
    });
  await open("setup/setup.html");
  await ask("setup", { password: PASSWORD });
  const { value } = await ask("view", {});
  const added = await ask("addAccount", { account: newAccount(value.spaces[0].id) });

  await open(`account/account.html#${added.value.added}`);
  const deleteIt = async () => {
    await page.getByRole("button", { name: "Delete account" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText("Zebra Bank, tester-one was deleted.")).toBeVisible();
  };
  await deleteIt();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText("Undone.")).toBeVisible();
  await page.reload();
  await deleteIt();

  await page.getByRole("button", { name: "See earlier versions" }).click();
  const rows = page.locator(".changes").first().locator("li");
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText("Deleted Zebra Bank, tester-one");
  await expect(rows.nth(1)).toContainText("Went back to");
  await page
    .getByRole("button", { name: "Go back to before this: Deleted Zebra Bank, tester-one" })
    .first()
    .click();
  await expect(page.getByText("Your vault is as it was before.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deleted accounts" })).toBeHidden();
  await page
    .getByRole("button", { name: /^Go back to before this: Went back to/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Deleted accounts" })).toBeVisible();

  await page.getByRole("button", { name: "Remove Zebra Bank, tester-one for good" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove for good" }).click();
  await expect(page.getByText("tester-one was removed for good.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deleted accounts" })).toBeHidden();
});
