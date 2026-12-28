import type { BrowserContext, Page } from "@playwright/test";
import decodeQR from "qr/decode.js";
import { fromBase64 } from "../../src/core/bytes";
import { totp } from "../../src/core/otp";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

const SECRET = "GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ";
const link = (name: string, extra = "") =>
  `otpauth://totp/${name}?secret=${SECRET.replaceAll(" ", "")}${extra}`;

/** An independent look at the code: calculated here, not read from the extension. */
async function codesAround(periodSeconds: number) {
  const settings = {
    secret: fromBase64(newAccount("").secret),
    hash: "SHA-1",
    digits: 6,
    periodSeconds,
  } as const;
  const times = [-periodSeconds, 0, periodSeconds].map((shift) => Date.now() + shift * 1000);
  return Promise.all(times.map((time) => totp(settings, time)));
}

/** Creates the vault directly, because setup has its own tests. */
async function openPopup(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await page.evaluate(
    (password) =>
      chrome.runtime.sendMessage({ to: "background", command: "setup", request: { password } }),
    PASSWORD,
  );
  await page.setViewportSize({ width: 380, height: 600 });
  await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await expect(page.getByText("No accounts yet.")).toBeVisible();
  return page;
}

async function addByLink(page: Page, address: string) {
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByLabel("Secret or setup link").fill(address);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Save" }).click();
}

test("add by link, copy the code, search, and warn about a duplicate", async ({
  context,
  extensionId,
}) => {
  const page = await openPopup(context, extensionId);
  await addByLink(page, link("GitHub:mikolaj"));
  await expect(page.locator(".accounts li")).toHaveCount(1);
  await page.getByRole("button", { name: "Copy the code for GitHub, mikolaj" }).click();
  await expect(page.locator(".accounts .below")).toHaveText("Copied");
  const search = page.getByLabel("Search accounts");
  const paste = async () => {
    await search.fill("");
    await search.press("ControlOrMeta+V");
    return search.inputValue();
  };
  expect(await codesAround(30)).toContain(await paste());

  await addByLink(page, link("Second"));
  await expect(page.getByText("already in your vault: GitHub, mikolaj, in Personal")).toBeVisible();
  const opening = context.waitForEvent("page");
  await page.evaluate(() => {
    // The real popup closes, but this is the only page of the test.
    window.close = () => {};
  });
  await page.getByRole("button", { name: "Open it" }).click();
  const editor = await opening;
  await expect(editor.getByLabel("Site or company")).toHaveValue("GitHub");
  await editor.close();
  await page.getByRole("button", { name: "Add it anyway" }).click();
  await expect(page.locator(".accounts li strong")).toHaveText(["Second", "GitHub"]);

  await search.fill("MIKO git");
  await expect(page.locator(".accounts li strong")).toHaveText(["GitHub"]);
  await page.evaluate(() => navigator.clipboard.writeText("before"));
  await search.press("Enter");
  await expect.poll(paste).toMatch(/^\d{6}$/);
  await search.fill("gti");
  await expect(page.getByText("Nothing found for “gti”.")).toBeVisible();
});

test("add by hand, with problems explained and nothing lost on the way back", async ({
  context,
  extensionId,
}) => {
  const page = await openPopup(context, extensionId);
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByRole("button", { name: "Enter by hand" }).click();
  const next = page.getByRole("button", { name: "Continue" });
  await next.click();
  await expect(page.getByText("Enter a site or an account name.")).toBeVisible();
  await expect(page.getByText(/part of it is missing/)).toBeVisible();

  await page.getByLabel("Site or company").fill('<img src="x"> Bank');
  await page.getByLabel("Secret").fill(SECRET.toLowerCase());
  await page.getByText("Advanced").click();
  await page.getByLabel("Seconds per code").fill("2");
  await next.click();
  await expect(page.getByText("SHA-1, 6 digits, 2 s")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Secret")).toHaveValue(SECRET.toLowerCase());
  await next.click();
  await page.getByRole("button", { name: "Save" }).click();

  // A name that looks like markup is shown as text.
  await expect(page.locator(".accounts strong")).toHaveText('<img src="x"> Bank');
  // The code on screen follows the time without reopening the popup.
  const shown = page.locator(".accounts .code");
  const seen = new Set<string>();
  await expect
    .poll(
      async () => {
        const code = ((await shown.textContent()) ?? "").replace(" ", "");
        expect(await codesAround(2)).toContain(code);
        return seen.add(code).size;
      },
      { timeout: 12_000, intervals: [500] },
    )
    .toBeGreaterThan(2);
});

test("paste a secret alone, or a web address by mistake", async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId);
  await page.getByRole("button", { name: "Add account" }).click();
  const input = page.getByLabel("Secret or setup link");
  await input.fill("https://example.org/setup");
  await input.press("Enter");
  await expect(page.getByText("This is the address of a web page.")).toBeVisible();
  await input.fill(`Secret: ${SECRET}`);
  await input.press("Enter");
  await expect(page.getByRole("heading", { name: "Enter by hand" })).toBeVisible();
  await expect(page.getByLabel("Secret")).toHaveValue(SECRET);
  await expect(page.getByLabel("Site or company")).toBeFocused();
  await page.keyboard.type("Example");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".accounts strong")).toHaveText("Example");
});

test("every code shows its time left, and clicking the code copies it", async ({
  context,
  extensionId,
}) => {
  const page = await openPopup(context, extensionId);
  const clipboard = async (from: Page) => {
    const search = from.getByLabel("Search accounts");
    await search.fill("");
    await search.press("ControlOrMeta+v");
    const pasted = await search.inputValue();
    await search.fill("");
    return pasted;
  };
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByLabel("Secret or setup link").fill(link("GitHub:mikolaj", "&period=3600"));
  await page.getByRole("button", { name: "Continue" }).click();
  // Setting up a site needs a code before the account is saved.
  await expect(page.getByRole("img", { name: /^\d+ seconds? left$/ })).toBeVisible();
  await page.getByRole("button", { name: "Copy this code" }).click();
  await expect(page.getByRole("status")).toHaveText("Copied");
  await page.getByRole("button", { name: "Save" }).click();
  expect(await codesAround(3600)).toContain(await clipboard(page));
  await expect(page.locator(".accounts .ring text")).toHaveText(/^\d+$/);

  const editor = await openEditor(context, page, "GitHub, mikolaj");
  await expect(editor.getByRole("img", { name: /^\d+ seconds? left$/ })).toBeVisible();
  await editor.getByLabel("Keep at the top of the list").check();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByText("Saved.")).toBeVisible();

  // The popup closed itself when the editor opened.
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await expect(popup.locator(".pinned .ring text")).toHaveText(/^\d+$/);
  await popup.evaluate(() => navigator.clipboard.writeText("nothing"));
  await popup.locator(".pinned .code").click();
  await expect(popup.locator(".pinned .below")).toHaveText("Copied");
  expect(await codesAround(3600)).toContain(await clipboard(popup));
});

test("a link with an unknown setting adds nothing", async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId);
  await page.getByRole("button", { name: "Add account" }).click();
  const input = page.getByLabel("Secret or setup link");
  await input.fill(link("a", "&algorithm=MD5"));
  await input.press("Enter");
  await expect(page.getByText("a hash we don't support (MD5). Nothing was added.")).toBeVisible();
  await expect(input).toHaveAttribute("spellcheck", "false");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText("No accounts yet.")).toBeVisible();
});

test("locking clears codes and a half-filled form at once", async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId);
  await addByLink(page, link("GitHub:mikolaj"));
  const other = await context.newPage();
  await other.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await other.getByRole("button", { name: "Add account" }).click();
  await other.getByRole("button", { name: "Enter by hand" }).click();
  await other.getByLabel("Secret").fill(SECRET);
  await page.getByRole("button", { name: "Lock" }).click();
  for (const each of [page, other]) {
    await expect(each.getByRole("heading", { name: "2FA Chest is locked" })).toBeVisible();
    await expect(each.locator(".code")).toHaveCount(0);
    await expect(each.getByLabel("Secret")).toHaveCount(0);
  }
});

/** The popup opens the editor in a new tab. */
async function openEditor(context: BrowserContext, page: Page, account: string): Promise<Page> {
  const opening = context.waitForEvent("page");
  await page.getByRole("button", { name: `Edit ${account}` }).click();
  const editor = await opening;
  await editor.setViewportSize({ width: 900, height: 900 });
  await expect(editor.getByRole("heading", { name: "Edit account" })).toBeVisible();
  return editor;
}

test("edit an account, check the new code first, and lock with the form open", async ({
  context,
  extensionId,
}) => {
  const page = await openPopup(context, extensionId);
  await addByLink(page, link("GitHub:mikolaj"));
  const editor = await openEditor(context, page, "GitHub, mikolaj");
  await editor.getByLabel("Account name").fill("work");
  await editor.getByLabel("Keep at the top of the list").check();
  const code = editor.locator(".code");
  await expect(code).toHaveText(/^\d{3} \d{3}$/);
  await editor.getByText("Code settings").click();
  await editor.getByLabel("Digits").selectOption("8");
  await expect(code).toHaveText(/^\d{4} \d{4}$/);
  await expect(editor.getByText(/You changed the code settings/)).toBeVisible();
  await editor.getByLabel("Seconds per code").fill("0");
  await expect(code).toHaveText("");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByText("Use a whole number of seconds, from 1.")).toBeVisible();
  await editor.getByLabel("Seconds per code").fill("60");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByText("Saved.")).toBeVisible();

  await editor.getByLabel("Account name").fill("not saved");
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  // The pinned account is on the lid, with copying as the main action, and not in the list too.
  await expect(popup.locator(".pinned")).toContainText("GitHubwork");
  await expect(popup.locator(".pinned .code")).toHaveText(/^\d{4} \d{4}$/);
  await expect(popup.locator(".accounts li")).toHaveCount(0);
  await popup.getByRole("button", { name: "Copy code for GitHub, work" }).click();
  await expect(popup.getByRole("status")).toHaveText("Copied");
  // A search looks through all accounts alike.
  await popup.getByLabel("Search accounts").fill("git");
  await expect(popup.locator(".pinned")).toHaveCount(0);
  await expect(popup.locator(".accounts .who")).toHaveText("GitHubwork");

  await popup.getByRole("button", { name: "Lock" }).click();
  await expect(editor.getByRole("heading", { name: "2FA Chest is locked" })).toBeVisible();
  await expect(editor.locator("#app")).not.toContainText("GitHub");
  await editor.getByLabel("Password").fill(PASSWORD);
  await editor.getByRole("button", { name: "Unlock" }).click();
  await expect(editor.getByLabel("Account name")).toHaveValue("work");
});

test("delete an account after a warning, or keep it", async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId);
  await addByLink(page, link("GitHub:mikolaj"));
  const editor = await openEditor(context, page, "GitHub, mikolaj");
  const dialog = editor.getByRole("dialog", { name: "Delete GitHub, mikolaj?" });
  await editor.getByRole("button", { name: "Delete account" }).click();
  await expect(dialog).toContainText("The site may still ask for this code");
  await expect(dialog.getByRole("button", { name: "Keep it" })).toBeFocused();
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toHaveCount(0);
  await editor.getByRole("button", { name: "Delete account" }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(editor.getByText("GitHub, mikolaj was deleted.")).toBeVisible();
  await editor.reload();
  await expect(editor.getByText("no longer in your vault")).toBeVisible();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await expect(popup.getByText("No accounts yet.")).toBeVisible();
});

test("counter-based codes come one at a time, in the list and on the lid", async ({
  context,
  extensionId,
}) => {
  const page = await openPopup(context, extensionId);
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByRole("button", { name: "Enter by hand" }).click();
  await page.getByLabel("Site or company").fill("Bank");
  await page.getByLabel("Secret").fill(SECRET);
  await page.getByText("Advanced").click();
  await page.getByLabel("The code changes").selectOption("When I ask for a new one");
  await expect(page.getByLabel("Seconds per code")).toBeHidden();
  await page.getByLabel("Counter to start with").fill("");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Use a whole number for the counter, from 0.")).toBeVisible();
  await page.getByLabel("Counter to start with").fill("1");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("SHA-1, 6 digits, counter 1")).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();

  // The published codes of RFC 4226 for the counters 1, 2 and 3.
  const code = page.locator(".code");
  await expect(code).toHaveText("");
  await page.getByRole("button", { name: "New code for Bank" }).click();
  await expect(code).toHaveText("287 082");
  await page.getByRole("button", { name: "Copy the code for Bank" }).click();
  await expect(page.getByRole("status")).toHaveText("Copied");
  await expect(code).toHaveText("287 082");
  await page.getByRole("button", { name: "New code for Bank" }).click();
  await expect(code).toHaveText("359 152");

  // The popup closes when the user goes to the site, so the code is still there afterwards.
  await page.reload();
  await expect(code).toHaveText("359 152");
  const editor = await openEditor(context, page, "Bank");
  await expect(editor.locator(".code")).toHaveCount(0);
  await editor.getByLabel("Keep at the top of the list").check();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByText("Saved.")).toBeVisible();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await popup.getByRole("button", { name: "New code for Bank" }).click();
  await expect(popup.locator(".pinned .code")).toHaveText("969 429");
  await expect(popup.getByRole("button", { name: "Copy code for Bank" })).toBeVisible();
});

/** Paints the code as a picture and reads it, as another app's camera would. */
async function readQr(page: Page): Promise<string> {
  const code = page.getByRole("img", { name: "QR code with the secret" });
  const modules = Number((await code.getAttribute("viewBox"))?.split(" ")[2]);
  const shapes = (await code.locator("path").getAttribute("d")) ?? "";
  const scale = 6;
  const size = modules * scale;
  const data = new Uint8Array(size * size * 4).fill(255);
  for (const [, x, y] of shapes.matchAll(/M(\d+) (\d+)/g)) {
    for (let pixel = 0; pixel < scale * scale; pixel++) {
      const row = Number(y) * scale + Math.floor(pixel / scale);
      const start = (row * size + Number(x) * scale + (pixel % scale)) * 4;
      data.fill(0, start, start + 3);
    }
  }
  return decodeQR({ width: size, height: size, data });
}

test("show the secret after the password, and hide it again", async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId);
  await addByLink(page, link("GitHub:mikolaj"));
  const editor = await openEditor(context, page, "GitHub, mikolaj");
  await editor.clock.install();
  await editor.reload();
  await editor.getByLabel("Account name").fill("half typed");

  const secret = editor.getByText(SECRET);
  const givePassword = async (password: string) => {
    await editor.getByLabel("Your password now").fill(password);
    await editor.getByRole("button", { name: "Show", exact: true }).click();
  };
  await editor.getByRole("button", { name: "Show secret or QR code" }).click();
  await givePassword("not the password");
  await expect(editor.getByText("That password didn't work.")).toBeVisible();
  await givePassword(PASSWORD);
  await expect(secret).toBeVisible();
  expect(await readQr(editor)).toBe(
    `otpauth://totp/GitHub:mikolaj?secret=${SECRET.replaceAll(" ", "")}&issuer=GitHub&algorithm=SHA1&digits=6&period=30`,
  );

  await editor.clock.runFor(31_000);
  await expect(secret).toHaveCount(0);
  await expect(editor.getByLabel("Account name")).toHaveValue("half typed");

  await editor.getByRole("button", { name: "Show secret or QR code" }).click();
  await givePassword(PASSWORD);
  await expect(secret).toBeVisible();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await popup.getByRole("button", { name: "Lock" }).click();
  await expect(editor.getByRole("heading", { name: "2FA Chest is locked" })).toBeVisible();
  await expect(secret).toHaveCount(0);
  await editor.clock.runFor(31_000);
  await expect(editor.getByRole("heading", { name: "2FA Chest is locked" })).toBeVisible();
});
