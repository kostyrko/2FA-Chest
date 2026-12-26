import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { BrowserContext } from "@playwright/test";
import { encodeQR } from "qr";
import { PASSWORD } from "../support/vault";
import { attachToPopup, expect, openRealPopup, test } from "./extension";
import { lock, openSettings, startTurningOn } from "./passkey";

const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const PAGES: Record<string, string[]> = {
  "/none": [],
  "/one": [`otpauth://totp/Bank:me?secret=${SECRET}&issuer=Bank`],
  "/unnamed": [`otpauth://totp/me?secret=${SECRET}`],
  "/several": [
    `otpauth://totp/Bank:me?secret=${SECRET}`,
    "https://example.org/get-the-app",
    `otpauth://totp/Post:me?secret=${SECRET}`,
  ],
  "/other": ["https://example.org/get-the-app"],
  "/export": ["otpauth-migration://offline?data=abc"],
};

let server: Server;
let site = "";
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const codes = (PAGES[request.url ?? ""] ?? []).map((content) => encodeQR(content, "svg"));
    const pictures = codes.map((svg) => `<div style="width:220px;margin:20px">${svg}</div>`);
    response.setHeader("Content-Type", "text/html");
    response.end(
      `<title>Set up 2FA | Example Shop</title><body style="display:flex">${pictures.join("")}`,
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  site = `http://example-shop.localhost:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => server.close());

async function makeVault(context: BrowserContext, extensionId: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await page.evaluate(
    (password) =>
      chrome.runtime.sendMessage({ to: "background", command: "setup", request: { password } }),
    PASSWORD,
  );
  return page;
}

async function openAdding(context: BrowserContext, extensionId: string, path: string) {
  await makeVault(context, extensionId);
  const page = await context.newPage();
  await page.goto(site + path);
  const popup = await openRealPopup(context, extensionId, page);
  await popup.click("Add account");
  return { page, popup };
}

const SCAN = "Scan the QR code on this page";

test("scan the QR code on the open page", async ({ context, extensionId }) => {
  const { popup } = await openAdding(context, extensionId, "/one");
  await popup.click(SCAN);
  await expect.poll(popup.text).toContain("Check before saving");
  // The name in the QR code wins over the name of the site.
  expect(await popup.text()).toMatch(/\nBank\nme$/);
  expect(await popup.text()).not.toContain("Suggested");
  await popup.click("Save");
  await expect.poll(popup.text).toMatch(/Bank\s+me\s+\d{3} \d{3}/);
  // The page showed the secret, so its address was allowed too.
  expect(await popup.text()).toContain(`On ${site}`);
});

test("the name of the open site is suggested when there is no other", async ({
  context,
  extensionId,
}) => {
  const { popup } = await openAdding(context, extensionId, "/unnamed");
  await popup.click("Enter by hand");
  await expect.poll(popup.text).toContain("Suggested from the open page.");
  expect(await popup.text()).toContain("\nExample Shop\n");
  await popup.click("Back");
  await popup.click(SCAN);
  await expect.poll(popup.text).toContain("Check before saving");
  expect(await popup.text()).toMatch(/Suggested from the open page.*\nExample Shop\nme$/s);
});

test("pick one of several QR codes on a page", async ({ context, extensionId }) => {
  const { popup } = await openAdding(context, extensionId, "/several");
  await popup.click(SCAN);
  await expect.poll(popup.text).toContain("Choose an account");
  expect(await popup.text()).toContain("Bank, me");
  await popup.click("Post, me");
  await expect.poll(popup.text).toMatch(/\nPost\nme$/);
});

for (const [path, problem] of [
  ["/none", "No QR code found."],
  ["/other", "This QR code is for something else"],
  ["/export", "This export from Google Authenticator can't be read."],
] as const) {
  test(`a page with nothing to add says why: ${path}`, async ({ context, extensionId }) => {
    const { popup } = await openAdding(context, extensionId, path);
    await popup.click(SCAN);
    await expect.poll(popup.text).toContain(problem);
  });
}

test("a page closed to extensions is named as such, and a copied picture works", async ({
  context,
  extensionId,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const popup = await makeVault(context, extensionId);
  await popup.setViewportSize({ width: 380, height: 600 });
  // In a tab of its own, the popup has no access to any page.
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await popup.getByRole("button", { name: "Add account" }).click();
  await popup.getByRole("button", { name: SCAN }).click();
  await expect(popup.getByText("We can't see this page.")).toBeVisible();

  const copy = (svg: string) =>
    popup.evaluate(async (content) => {
      const picture = new Image();
      picture.src = `data:image/svg+xml,${encodeURIComponent(content)}`;
      await picture.decode();
      const canvas = new OffscreenCanvas(300, 300);
      canvas.getContext("2d")?.drawImage(picture, 0, 0, 300, 300);
      const png = await canvas.convertToBlob({ type: "image/png" });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    }, svg);
  const input = popup.getByLabel("Secret or setup link");
  await copy(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" width="9" height="9"></svg>',
  );
  await input.press("ControlOrMeta+v");
  await expect(popup.getByText("No QR code found in this picture.")).toBeVisible();
  // Copied without any empty space around it.
  await copy(encodeQR(PAGES["/one"]?.[0] ?? "", "svg", { border: 1 }));
  await input.press("ControlOrMeta+v");
  await expect(popup.getByLabel("Site or company")).toHaveValue("Bank");
});

test("after unlocking with a passkey, the popup is back and still knows the site", async ({
  context,
  extensionId,
}) => {
  const { page: settings } = await openSettings(context, extensionId);
  await startTurningOn(settings, "Touch ID");
  await expect(settings.getByText("You can now unlock with Touch ID.")).toBeVisible();
  await lock(settings);
  const page = await context.newPage();
  await page.goto(`${site}/one`);
  const popup = await openRealPopup(context, extensionId, page);
  const opening = context.waitForEvent("page");
  await popup.click("Unlock with your passkey");
  const small = await opening;
  await expect(small).toHaveURL(/unlock\/unlock\.html\?window=\d+$/);
  const [inside, around] = await small.evaluate(async () => {
    const id = Number(new URLSearchParams(location.search).get("window"));
    return [await chrome.windows.getCurrent(), await chrome.windows.get(id)];
  });
  // Playwright changes the size of new windows, so the size that was asked for counts.
  expect(inside.left).toBe((around.left ?? 0) + ((around.width ?? 0) - 420) / 2);
  expect(inside.top).toBe((around.top ?? 0) + ((around.height ?? 0) - 560) / 2);
  // The simulated passkey belongs to the other tab, so the password stands in for it here.
  // It is sent by script, because Chrome's own question for the passkey covers the window.
  await small.getByLabel("Password").fill(PASSWORD);
  const closing = small.waitForEvent("close");
  await small.evaluate(() => document.querySelector("form")?.requestSubmit());
  await closing;
  const again = await attachToPopup(context, extensionId);
  await again.click("Add account");
  await again.click(SCAN);
  await expect.poll(again.text).toContain("Check before saving");
});
