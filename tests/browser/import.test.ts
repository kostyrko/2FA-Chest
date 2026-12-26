import { writeFile } from "node:fs/promises";
import type { BrowserContext } from "@playwright/test";
import { encodeQR } from "qr";
import { exportLink } from "../support/export";
import { PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

const parts = [0, 1].map((index) =>
  exportLink(
    [
      { secret: `an invented secret ${index}`, name: `person${index}`, issuer: `Site ${index}` },
      { secret: "x", name: `old${index}`, issuer: "Unusual", algorithm: 4 },
    ],
    { size: 2, index },
  ),
);

/** A picture of a QR code, as a screenshot would be. */
async function picture(context: BrowserContext, name: string, content: string) {
  const page = await context.newPage();
  await page.setContent(
    `<body style="margin:0"><div id="code" style="width:420px">${encodeQR(content, "svg")}</div>`,
  );
  const path = test.info().outputPath(name);
  await writeFile(path, await page.locator("#code").screenshot());
  await page.close();
  return path;
}

async function openVault(context: BrowserContext, extensionId: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await page.evaluate(
    (password) =>
      chrome.runtime.sendMessage({ to: "background", command: "setup", request: { password } }),
    PASSWORD,
  );
  return page;
}

test("import an export of Google Authenticator from several pictures", async ({
  context,
  extensionId,
}) => {
  const files = [
    await picture(context, "second.png", parts[1] ?? ""),
    await picture(context, "first.png", parts[0] ?? ""),
  ];
  const single = await picture(
    context,
    "single.png",
    "otpauth://totp/Alone:me?secret=GEZDGNBVGY3TQOJQ",
  );
  const other = await picture(context, "other.png", "https://example.org");
  const text = test.info().outputPath("notes.png");
  await writeFile(text, "not a picture");

  const page = await openVault(context, extensionId);
  await page.goto(`chrome-extension://${extensionId}/settings/settings.html`);
  await page.getByRole("button", { name: "Import accounts" }).click();
  const input = page.locator("input[type=file]");
  await input.setInputFiles([files[0] ?? "", other, text]);
  await expect(page.getByText("1 of 2 QR codes of this export read.")).toBeVisible();
  await expect(page.getByText("Number 1 is missing.")).toBeVisible();
  await expect(page.getByRole("alert").first()).toContainText("other.png is for something else");
  await expect(page.getByRole("alert").first()).toContainText("notes.png is not a picture");
  await expect(page.getByText("Unusual, old1: its codes use MD5")).toBeVisible();

  await input.setInputFiles([files[1] ?? "", single]);
  await expect(page.getByRole("heading", { name: "3 accounts found" })).toBeVisible();
  await expect(page.getByText("is missing.")).toBeHidden();
  await page.getByLabel("Alone, me").uncheck();
  await page.getByRole("button", { name: "Import 2 accounts" }).click();
  await expect(page.getByText("2 accounts were added.")).toBeVisible();
  await expect(page.getByText("Delete the pictures afterwards.")).toBeVisible();

  await page.getByRole("button", { name: "Import more" }).click();
  await page.locator("input[type=file]").setInputFiles(files);
  await expect(page.getByText("Already in your vault: Site 0, person0")).toBeVisible();
  await expect(page.getByLabel("Site 0, person0")).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Import 0 accounts" })).toBeDisabled();

  await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await expect(page.locator(".accounts .who strong")).toHaveText(["Site 0", "Site 1"]);
});

test("a photo of a phone, larger than the reader takes, tilted and a little blurred", async ({
  context,
  extensionId,
}) => {
  const accounts = Array.from({ length: 10 }, (_, index) => ({
    ...{ secret: `an invented secret ${index}`, issuer: `Company number ${index}` },
    name: `someone.with.a.long.name${index}@example.org`,
  }));
  const camera = await context.newPage();
  await camera.setViewportSize({ width: 3000, height: 4000 });
  await camera.setContent(`
    <body style="margin: 0; height: 4000px; background: #765; perspective: 5000px">
      <div style="position: absolute; left: 300px; top: 500px; width: 2400px; background: #eee;
        filter: blur(2px) brightness(0.85); transform: rotateZ(8deg) rotateY(15deg)">
        <h1 style="margin: 200px; font-size: 90px">Export accounts</h1>
        <div style="width: 1600px; margin: 200px auto">${encodeQR(exportLink(accounts), "svg")}</div>
      </div>`);
  const photo = test.info().outputPath("photo.jpg");
  await writeFile(photo, await camera.screenshot({ type: "jpeg", quality: 85 }));

  const page = await openVault(context, extensionId);
  await page.goto(`chrome-extension://${extensionId}/import/import.html`);
  await page.locator("input[type=file]").setInputFiles(photo);
  await expect(page.getByRole("heading", { name: "10 accounts found" })).toBeVisible();
});

test("an export pasted into the popup goes on in a tab", async ({ context, extensionId }) => {
  const page = await openVault(context, extensionId);
  await page.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByLabel("Secret or setup link").fill(parts[0] ?? "");
  const opening = context.waitForEvent("page");
  await page.getByRole("button", { name: "Continue" }).click();
  const tab = await opening;
  await expect(tab.getByRole("heading", { name: "1 account found" })).toBeVisible();
  await tab.getByLabel("Or paste a picture or a link here").fill(parts[1] ?? "");
  await tab.getByRole("button", { name: "Add", exact: true }).click();
  await expect(tab.getByRole("heading", { name: "2 accounts found" })).toBeVisible();
  await tab.evaluate(() =>
    chrome.runtime.sendMessage({ to: "background", command: "lock", request: {} }),
  );
  await expect(tab.getByText("2FA Chest is locked")).toBeVisible();
  await expect(tab.locator("body")).not.toContainText("person0");
});
