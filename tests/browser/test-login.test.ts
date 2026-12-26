import type { AddressInfo } from "node:net";
import { fromBase64 } from "../../src/core/bytes";
import { totp } from "../../src/core/otp";
import { readSetupLink } from "../../src/core/setup-link";
import { serveTestLogin, TestLogin } from "../../test-login/server.mjs";
import { PASSWORD } from "../support/vault";
import { expect, openRealPopup, test } from "./extension";

test("set up from the test login's QR code, and log in with the code", async ({
  context,
  extensionId,
}) => {
  const login = new TestLogin();
  const server = serveTestLogin(login);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const { port } = server.address() as AddressInfo;
  try {
    const setup = await context.newPage();
    await setup.goto(`chrome-extension://${extensionId}/setup/setup.html`);
    await setup.evaluate(
      (password) =>
        chrome.runtime.sendMessage({ to: "background", command: "setup", request: { password } }),
      PASSWORD,
    );
    const site = await context.newPage();
    await site.goto(`http://localhost:${port}/`);
    const popup = await openRealPopup(context, extensionId, site);
    await popup.click("Add account");
    await popup.click("Scan the QR code on this page");
    await popup.click("Save");
    // The list shows six digits with a space in the middle.
    const shown = /\b\d{3}\s\d{3}\b/;
    await expect.poll(popup.text).toMatch(/Test login\s+tester\s+\d{3} \d{3}/);
    const code = shown.exec(await popup.text())?.[0].replace(/\s/, "") ?? "";

    await site.getByLabel("Verification code").fill(code);
    await site.getByRole("button", { name: "Log in" }).click();
    await expect(site.locator("#result")).toContainText("Accepted");
    await site.getByLabel("Verification code").fill(code);
    await site.getByRole("button", { name: "Log in" }).click();
    await expect(site.locator("#result")).toContainText("was used already");

    await site.getByLabel("One box for each digit").check();
    await site.getByLabel("Accepts the same code twice").check();
    await site.getByRole("button", { name: "Use these" }).click();
    const { secret, hash, digits, periodSeconds = 30 } = readSetupLink(login.link);
    const settings = { secret: fromBase64(secret), hash, digits, periodSeconds };
    await site.getByLabel("Digit 1").focus();
    await site.keyboard.type(await totp(settings, Date.now()));
    await site.getByRole("button", { name: "Log in" }).click();
    await expect(site.locator("#result")).toContainText("Accepted");
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
