import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readSetupLink } from "../../src/core/setup-link";
import type { PageCommands, RunView } from "../../src/shared/messages";
import { serveTestLogin, TestLogin } from "../../test-login/server.mjs";
import { PASSWORD } from "../support/vault";
import { expect, openRealPopup, test } from "./extension";

let server: Server;
let login: TestLogin;
let origin = "";

test.beforeEach(async () => {
  login = new TestLogin();
  server = serveTestLogin(login);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  origin = `http://localhost:${(server.address() as AddressInfo).port}`;
});
test.afterEach(() => {
  server.closeAllConnections();
  server.close();
});

test("finds that a login accepts expired codes", async ({ context, extensionId }) => {
  test.setTimeout(120_000);
  login.setOptions({ faults: ["old"] });
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  const ask = async (command: keyof PageCommands, request: object) => {
    const message = { to: "background", command, request };
    return (await page.evaluate((each) => chrome.runtime.sendMessage(each), message)).value;
  };
  await ask("setup", { password: PASSWORD });
  await ask("setWorkbench", { on: true });
  await ask("changeHistory", { kind: "switch", isOn: true });
  const { spaces } = await ask("view", {});
  const { added: id } = await ask("addAccount", {
    account: {
      ...{ ...readSetupLink(login.link), spaceId: spaces[0].id },
      sites: [{ origin, includeSubdomains: false }],
    },
  });

  const site = await context.newPage();
  await site.goto(origin);
  let popup = await openRealPopup(context, extensionId, site);
  await popup.click("Test the login of Test login, tester");
  await expect.poll(popup.text).toContain("Not tested yet");
  await ask("codeTest", { id, kind: "open", name: "expired" });

  await ask("codeTest", { id, kind: "note", name: "expired", note: "Private words" });

  // The popup comes back to the test that was on screen.
  popup = await openRealPopup(context, extensionId, site);
  await expect.poll(popup.text).toContain("Should be rejected");
  expect(await popup.text()).toContain("TEST CODE");
  await expect.poll(popup.text, { timeout: 70_000 }).toMatch(/Expired \d+ s ago/);
  await popup.click("Fill test code");
  const field = site.getByLabel("Verification code");
  await expect(field).toHaveValue(/^\d{6}$/);
  await site.getByRole("button", { name: "Log in" }).click();
  await expect(site.locator("#result")).toContainText("Accepted");

  popup = await openRealPopup(context, extensionId, site);
  await popup.click("Accepted");
  await expect.poll(popup.text).toContain("Servers differ, so look closer");
  await popup.click("Back");
  await expect.poll(popup.text).toContain("Accepted, worth a closer look");
  const opening = context.waitForEvent("page");
  await popup.click("Report");
  const report = await opening;
  const row = report.getByRole("row", { name: "Expired", exact: false });
  await expect(row.filter({ hasText: "Accepted" })).toContainText("Should be rejected");
  await expect(report.getByLabel("Include my notes")).not.toBeChecked();
  await expect(report.getByText("Private words")).toHaveCount(0);
  await report.setViewportSize({ width: 800, height: 1100 });
  await report.getByLabel("Include my notes").check();
  await expect(report.getByText("Note: Private words")).toBeVisible();
  await expect(report.getByText("Read your notes above")).toBeVisible();
  await report.getByLabel("Include my notes").uncheck();
  const saving = report.waitForEvent("download");
  await report.getByRole("button", { name: "Save as text" }).click();
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/^2fa-chest-test-report-[\d-]+\.txt$/);
  const saved = await readFile(await file.path(), "utf8");
  expect(saved).toContain("Expired: accepted");
  expect(saved).not.toContain("Private words");
  await report.close();

  const run: RunView = await ask("codeTest", { id, kind: "view" });
  expect(run.cases.expired?.usedAt).not.toBeNull();

  await page.goto(`chrome-extension://${extensionId}/history/history.html`);
  await expect(page.getByText("Test: Expired")).toBeVisible();

  // Without Workbench there is no way to such a code.
  await ask("setWorkbench", { on: false });
  popup = await openRealPopup(context, extensionId, site);
  await expect.poll(popup.text).toContain("tester");
  expect(await popup.text()).not.toContain("Code tests");
});
