import type { BrowserContext, Page } from "@playwright/test";
import type { AccountChanges } from "../../src/core/account";
import type { PageCommands } from "../../src/shared/messages";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, openRealPopup, test } from "./extension";

/** A vault with some accounts, and a page that can send commands. */
async function makeVault(context: BrowserContext, extensionId: string) {
  // No page of this test comes from the network.
  await context.route(/^https:/, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Log in</title>" }),
  );
  const page = await context.newPage();
  const url = (path: string) => `chrome-extension://${extensionId}/${path}`;
  await page.goto(url("setup/setup.html"));
  const ask = (command: keyof PageCommands, request: object) =>
    page.evaluate((message) => chrome.runtime.sendMessage({ to: "background", ...message }), {
      ...{ command, request },
    });
  await ask("setup", { password: PASSWORD });
  const { value: view } = await ask("view", {});
  const add = async (issuer: string, name: string, changes: AccountChanges = {}) => {
    const account = { ...newAccount(view.spaces[0].id), issuer, name };
    const { value } = await ask("addAccount", { account, evenIfDuplicate: true });
    await ask("editAccount", { id: value.added, changes });
    return value.added as string;
  };
  return { page, url, ask, add };
}

const allow = (...origins: string[]) => ({
  sites: origins.map((origin) => ({ origin, includeSubdomains: false })),
});

async function popupOver(
  context: BrowserContext,
  extensionId: string,
  page: Page,
  address: string,
) {
  await page.goto(address);
  return openRealPopup(context, extensionId, page);
}

test("the accounts of the open site come first, from every space", async ({
  context,
  extensionId,
}) => {
  const { ask, add } = await makeVault(context, extensionId);
  await ask("changeSpaces", { change: { kind: "add", name: "Work", color: "#3B82D6" } });
  const { value: view } = await ask("view", {});
  const other = view.spaces[1]?.id;
  expect(other).toBeDefined();
  await add("GitHub", "private", allow("https://github.example"));
  await add("GitHub", "office", { ...allow("https://github.example"), spaceId: other });
  await add("Bank", "me", { pinned: true });
  await ask("setLastSpace", { id: view.spaces[0].id });
  const site = await context.newPage();

  const popup = await popupOver(context, extensionId, site, "https://github.example/login");
  await expect
    .poll(popup.text)
    .toMatch(
      /On github\.example\s+GitHub\s+Work · office[\s\S]*Also on github\.example\s+GitHub[\s\S]*private/,
    );
  expect(await popup.text()).toMatch(/Other accounts\s+Bank/);
  expect(await popup.text()).not.toContain("No account for");
});

test("an unknown site can be allowed after a look at its address", async ({
  context,
  extensionId,
}) => {
  const { ask, add } = await makeVault(context, extensionId);
  await add("Portal", "me", allow("https://portal.example"));
  await add("Bank", "me");
  const site = await context.newPage();
  // http is another address than https.
  const popup = await popupOver(context, extensionId, site, "https://login.portal.example/a?b");
  await expect.poll(popup.text).toContain("No account for login.portal.example.");
  await popup.click("Allow one here");
  await expect.poll(popup.text).toContain("Which account belongs to this address?");
  await popup.click("Bank, me");
  await expect.poll(popup.text).toContain("Only allow this if you typed the address yourself");
  expect(await popup.text()).toContain("https://login.portal.example\n");
  await popup.click("Allow");
  await expect.poll(popup.text).toMatch(/On login\.portal\.example\s+Bank/);
  const { value } = await ask("view", {});
  expect(value.accounts[0].sites).toEqual(allow("https://login.portal.example").sites);
});

test("a page that imitates an allowed site gets a warning in place of the list", async ({
  context,
  extensionId,
}) => {
  const { add } = await makeVault(context, extensionId);
  await add("GitHub", "me", allow("https://github.example"));
  const site = await context.newPage();
  // The third letter is a Cyrillic one.
  const popup = await popupOver(context, extensionId, site, "https://gіthub.example/login");
  await expect.poll(popup.text).toContain("This is not github.example");
  expect(await popup.text()).toContain("The “і” comes from the Cyrillic alphabet.");
  expect(await popup.text()).toContain("xn--gthub-n2e.example");
  expect(await popup.text()).not.toMatch(/\d{4} \d{4}/);
  await popup.click("Show my accounts");
  await expect.poll(popup.text).toMatch(/Don't type a code here[\s\S]*GitHub/);
  expect(await popup.text()).not.toContain("Allow one here");
  await popup.click("Add account");
  await popup.click("Enter by hand");

  const again = await popupOver(context, extensionId, site, "https://glthub.example/login");
  await expect.poll(again.text).toContain("https://glthub.example");
  const closing = site.waitForEvent("close");
  await again.click("Close this page");
  await closing;
});

test("allowed sites are managed on the account's page", async ({ context, extensionId }) => {
  const { page, url, ask, add } = await makeVault(context, extensionId);
  await add("GitHub", "me", allow("https://github.example"));
  const id = await add("Shop", "me");
  const sites = async () => {
    const { value } = await ask("view", {});
    return value.accounts.find((each: { id: string }) => each.id === id).sites;
  };
  await page.goto(url(`account/account.html#${id}`));
  const address = page.getByLabel("Address");
  await address.fill("not a site");
  await address.press("Enter");
  await expect(page.getByText("This is not the address of a website.")).toBeVisible();
  await address.fill("shop.example/login");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await address.fill("localhost:3000");
  await address.press("Enter");
  await expect(page.locator(".sites .address")).toHaveText([
    "https://shop.example",
    "http://localhost:3000",
  ]);
  expect(await sites()).toEqual([]);
  await page.getByLabel("Also on its subdomains").first().check();
  // Typed but not added, and too much like another account's site to be added unseen.
  await address.fill("glthub.example");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Careful, this looks like github.example")).toBeVisible();
  expect(await sites()).toEqual([]);
  await page.getByRole("button", { name: "Add anyway" }).click();
  await page.getByRole("button", { name: "Remove glthub.example" }).click();
  await address.fill("https://staging.shop.example");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  expect(await sites()).toEqual([
    { origin: "https://shop.example", includeSubdomains: true },
    { origin: "http://localhost:3000", includeSubdomains: false },
    { origin: "https://staging.shop.example", includeSubdomains: false },
  ]);
  await page.reload();
  await expect(page.locator(".sites li")).toHaveCount(3);
});
