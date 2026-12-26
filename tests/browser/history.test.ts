import { readFile } from "node:fs/promises";
import type { PageCommands } from "../../src/shared/messages";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, openRealPopup, test } from "./extension";

test("uses are recorded once the user asks for it, and can be noted, exported and cleared", async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  await context.route(/^https:/, (route) =>
    route.fulfill({ contentType: "text/html", body: '<input name="otp">' }),
  );
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  const url = (path: string) => `chrome-extension://${extensionId}/${path}`;
  await page.goto(url("setup/setup.html"));
  const ask = (command: keyof PageCommands, request: object) =>
    page.evaluate((message) => chrome.runtime.sendMessage({ to: "background", ...message }), {
      ...{ command, request },
    });
  await ask("setup", { password: PASSWORD });
  const { value: view } = await ask("view", {});
  const sites = [{ origin: "https://shop.example", includeSubdomains: false }];
  const account = { ...newAccount(view.spaces[0].id), issuer: "=Shop", name: "me", sites };
  await ask("addAccount", { account });
  const shop = await context.newPage();
  const fill = async () => {
    await shop.goto("https://shop.example/login?private=1");
    const popup = await openRealPopup(context, extensionId, shop);
    await popup.click("Fill the code for =Shop, me");
    await expect(shop.locator("input")).toHaveValue(/^\d{8}$/, { timeout: 15_000 });
  };
  await fill();

  await page.goto(url("settings/settings.html"));
  await page.getByRole("button", { name: "Open the usage history" }).click();
  await expect(page.getByText("can keep a list")).toBeVisible();
  await expect(page.locator(".days")).toHaveCount(0);
  await page.getByRole("button", { name: "Turn it on" }).click();
  await expect(page.getByText("Nothing yet.")).toBeVisible();

  await fill();
  // The open site is the one in the tab in front.
  await page.bringToFront();
  await page.goto(url("popup/popup.html"));
  await page.getByRole("button", { name: "Copy the code for =Shop, me" }).click();
  await expect(page.getByText("Copied").first()).toBeVisible();
  await expect.poll(async () => (await ask("history", {})).value.uses.length).toBe(2);

  await page.goto(url("history/history.html"));
  await expect(page.locator(".days li")).toHaveCount(2);
  await expect(page.locator(".days li").nth(1)).toContainText("Filled on shop.example");
  await page.getByLabel("Site", { exact: true }).selectOption("shop.example");
  await expect(page.getByText("Entries: 1 of 2")).toBeVisible();
  await page.getByLabel(/^What happened with =Shop, me at/).selectOption("Signed in");
  await page.getByRole("button", { name: "Export as CSV" }).click();
  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save the file" }).click();
  const csv = await readFile(await (await saving).path(), "utf8");
  expect(csv.trim().split("\r\n")).toHaveLength(2);
  expect(csv).toContain(`"https://shop.example","filled","","signed-in","'=Shop","me"`);
  expect(csv).not.toMatch(/private|"\d{8}"/);

  await page.reload();
  await expect(page.getByLabel(/^What happened/).nth(1)).toHaveValue("signed-in");
  await page.getByRole("button", { name: "Clear the history" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Clear the history" }).click();
  await expect(page.getByText("The history was cleared.")).toBeVisible();
  await expect(page.locator(".days")).toHaveCount(0);
});
