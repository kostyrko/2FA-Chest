import { type TotpSettings, totp } from "../../src/core/otp";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

const secret = new TextEncoder().encode("12345678901234567890");

test("a working code shows which setting is wrong, and the account is fixed", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  const ask = (command: string, request: object) =>
    page.evaluate((message) => chrome.runtime.sendMessage({ to: "background", ...message }), {
      ...{ command, request },
    });
  await ask("setup", { password: PASSWORD });
  const { value: view } = await ask("view", {});
  const account = { ...newAccount(view.spaces[0].id), hash: "SHA-1", digits: 6 };
  const { value: added } = await ask("addAccount", { account });
  // The next code is typed at once here. One step ahead is within the usual difference.
  const site: TotpSettings = { secret, hash: "SHA-256", digits: 8, periodSeconds: 60 };
  const siteCode = (stepsAhead: number) => totp(site, Date.now() + stepsAhead * 60_000);

  await page.goto(`chrome-extension://${extensionId}/account/account.html#${added.added}`);
  const start = async () => {
    await page.getByRole("button", { name: "Why was my code rejected?" }).click();
    await expect(page.getByLabel("A code that works right now")).toBeFocused();
  };
  await start();
  const type = async (label: string, code: string) => {
    await page.getByLabel(label).fill(code);
    await page.getByRole("button", { name: "Check" }).click();
  };
  await type("A code that works right now", "123");
  await expect(page.getByText("A code has 6, 7 or 8 digits.")).toBeVisible();

  const first = await siteCode(0);
  await type("A code that works right now", `${first.slice(0, 4)} ${first.slice(4)}`);
  await expect(
    page.getByText("This site uses SHA-256. Your account is set to SHA-1."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Fix it" })).toHaveCount(0);
  await type("The next code", first);
  await expect(page.getByText("This is the same code.")).toBeVisible();
  await type("The next code", await siteCode(1));
  await expect(page.getByText("This site uses 8 digits. Your account is set to 6.")).toBeVisible();
  await page.getByRole("button", { name: "Fix it" }).click();
  await expect(page.getByText("Fixed. Your account now gives the same codes")).toBeVisible();
  await page.getByRole("button", { name: "Back to the account" }).click();
  await expect(page.locator(".code.large")).toHaveText(/^\d{4}\s?\d{4}$/);

  await start();
  await type("A code that works right now", await siteCode(0));
  await expect(page.getByText("This code is correct")).toBeVisible();
  await page.getByRole("button", { name: "Start again" }).click();
  await type("A code that works right now", "00000000");
  await expect(page.getByText("No setting that we know gives this code.")).toBeVisible();
  await page.getByRole("button", { name: "Back to the account" }).click();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
});
