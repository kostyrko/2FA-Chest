import type { AccountChanges } from "../../src/core/account";
import type { PageCommands } from "../../src/shared/messages";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

test("Workbench adds labels and a filter, and turning it off loses nothing", async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  const url = (path: string) => `chrome-extension://${extensionId}/${path}`;
  const ask = (command: keyof PageCommands, request: object) =>
    page.evaluate((message) => chrome.runtime.sendMessage({ to: "background", ...message }), {
      ...{ command, request },
    });
  await page.goto(url("setup/setup.html"));
  await ask("setup", { password: PASSWORD });
  const { value: view } = await ask("view", {});
  const add = async (issuer: string, name: string, changes: AccountChanges) => {
    const account = { ...newAccount(view.spaces[0].id), issuer, name };
    const { value } = await ask("addAccount", { account, evenIfDuplicate: true });
    await ask("editAccount", { id: value.added, changes });
  };
  await add("Bank", "me", {});
  await add("Shop login", "admin-01", { environment: "Staging", role: "Admin" });
  await add("Shop login", "buyer-02", { environment: "Production", role: "Buyer" });
  await add("Shop login", "buyer-01", { environment: "staging", role: "Buyer" });

  await page.setViewportSize({ width: 380, height: 560 });
  await page.goto(url("popup/popup.html"));
  const names = page.locator(".accounts .who > .quiet");
  await expect(names).toHaveCount(4);
  await expect(page.locator(".tag")).toHaveCount(0);
  await expect(page.getByLabel("Environment")).toHaveCount(0);

  await page.goto(url("settings/settings.html"));
  await page.getByLabel("Use Workbench").check();
  await expect(page.getByText("Workbench is on.")).toBeVisible();

  await page.goto(url("popup/popup.html"));
  await expect(page.locator(".lid").getByText("Workbench")).toBeVisible();
  await expect(page.locator(".accounts .tag")).toHaveCount(6);
  await page.getByLabel("Environment").selectOption({ index: 2 });
  await expect(names).toHaveText(["buyer-01", "admin-01"]);
  await expect(page.getByLabel("Environment")).toBeFocused();
  await page.getByLabel("Role").selectOption("Buyer");
  await expect(names).toHaveText(["buyer-01"]);
  // The popup closes all the time, so the filter must survive that.
  await page.reload();
  await expect(names).toHaveText(["buyer-01"]);
  await page.getByLabel("Environment").selectOption("");
  await page.getByLabel("Role").selectOption("");
  await page.getByRole("searchbox").fill("prod buyer");
  await expect(names).toHaveText(["buyer-02"]);

  const opening = context.waitForEvent("page");
  await page.getByRole("button", { name: "Edit Shop login, buyer-02" }).click();
  const editor = await opening;
  await expect(editor.getByLabel("Environment")).toHaveValue("Production");
  // Testers need these often, so nothing has to be opened first.
  await expect(editor.getByLabel("Hash")).toBeVisible();
  await editor.getByLabel("Environment").fill("Pre-release");
  await editor.getByLabel("Role").fill("");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByText("Saved.")).toBeVisible();

  await editor.goto(url("settings/settings.html"));
  await editor.getByLabel("Use Workbench").uncheck();
  await expect(editor.getByText("Workbench is off.")).toBeVisible();
  await editor.goto(url("popup/popup.html"));
  await expect(editor.locator(".tag")).toHaveCount(0);
  await editor.goto(url("settings/settings.html"));
  await editor.getByLabel("Use Workbench").check();
  await editor.goto(url("popup/popup.html"));
  await expect(editor.locator(".accounts .tag").getByText("Pre-release")).toBeVisible();
  await expect(editor.locator(".accounts .tag")).toHaveCount(5);
});
