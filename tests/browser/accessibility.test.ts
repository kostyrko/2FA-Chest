import type { Page } from "@playwright/test";
import axe from "axe-core";
import { newRecoveryKey } from "../../src/core/recovery-key";
import type { PageCommands } from "../../src/shared/messages";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

type Found = { id: string; nodes: { html: string; target: unknown; failureSummary?: string }[] }[];

/** What an automatic check can find. It says nothing about how a page is to use. */
async function problems(page: Page): Promise<string[]> {
  // Run by the debugger, because the pages allow no foreign scripts.
  const found = (await page.evaluate(
    `${axe.source}; axe.run(document, { resultTypes: ["violations"] }).then((r) => r.violations)`,
  )) as Found;
  return found.flatMap(({ id, nodes }) =>
    // The button around a code names the account, and gives the code as its description. In the
    // name itself, the code would be read out again whenever it changes.
    nodes
      .filter(({ html }) => id !== "label-content-name-mismatch" || !/class="copy/.test(html))
      .map(({ target, failureSummary }) => `${id}: ${target} ${failureSummary}`),
  );
}

/** Goes through the page with the Tab key, and names every control that it misses. */
async function outOfReach(page: Page): Promise<string[]> {
  const count = await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    const isMeant = (each: HTMLElement) =>
      each.tabIndex >= 0 && !each.matches(":disabled") && each.checkVisibility();
    const all = [...document.querySelectorAll<HTMLElement>("button, input, select, a, summary")];
    const controls = all.filter(isMeant);
    for (const each of controls) each.dataset.missed = "";
    return controls.length;
  });
  for (let press = 0; press < count + 3; press++) {
    await page.keyboard.press("Tab");
    await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      // Without a line around it, nobody sees where the focus is.
      if (element && getComputedStyle(element).outlineStyle !== "none") {
        delete element.dataset.missed;
      }
    });
  }
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-missed]")].map((each) => {
      delete each.dataset.missed;
      return each.outerHTML.slice(0, 120);
    }),
  );
}

test("no page has a problem that an automatic check can find", async ({ context, extensionId }) => {
  test.setTimeout(180_000);
  const page = await context.newPage();
  await page.addInitScript(() => {
    const at = new URLSearchParams(location.search).get("on");
    if (at) chrome.tabs.query = (async () => [{ id: 1, url: at }]) as never;
  });
  const url = (path: string) => `chrome-extension://${extensionId}/${path}`;
  const ask = async (command: keyof PageCommands, request: object) => {
    const message = { to: "background", command, request };
    return (await page.evaluate((each) => chrome.runtime.sendMessage(each), message)).value;
  };
  const all: string[] = [];
  const check = async (name: string) => {
    all.push(...(await outOfReach(page)).map((each) => `${name}, not reached by Tab: ${each}`));
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const found = await problems(page);
      all.push(...found.map((each) => `${name} (${colorScheme}): ${each}`));
    }
  };
  const click = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
  const open = async (path: string, seen: string) => {
    await page.goto("about:blank");
    await page.goto(url(path));
    await expect(page.getByText(seen).first()).toBeVisible();
    await check(path);
  };

  await open("setup/setup.html", "Suggested passphrase");
  await click("Use my own password");
  await check("own password");
  await page.reload();
  await click("Continue");
  await check("recovery key");
  await click("Continue without a recovery key");
  await check("good to know");

  await ask("setup", { password: PASSWORD, recoveryKey: await newRecoveryKey() });
  await page.goto(url("popup/popup.html"));
  await expect(page.getByText("No accounts yet.")).toBeVisible();
  await check("empty popup");
  await click("Add account");
  await check("add account");

  await ask("changeSpaces", { change: { kind: "add", name: "Work", color: "#2f6fdb" } });
  await ask("setWorkbench", { on: true });
  await ask("changeHistory", { kind: "switch", isOn: true });
  const { spaces } = await ask("view", {});
  const sites = [{ origin: "https://github.example", includeSubdomains: false }];
  const ids: string[] = [];
  for (const type of ["totp", "totp", "hotp"] as const) {
    const { periodSeconds, ...others } = newAccount(spaces[0].id);
    const account = {
      ...{ ...others, type, sites, name: `me-${ids.length}` },
      ...(type === "hotp" ? { counter: 1 } : { periodSeconds }),
    };
    ids.push((await ask("addAccount", { account, evenIfDuplicate: true })).added);
  }
  await ask("editAccount", { id: ids[0], changes: { environment: "Staging", role: "Admin" } });
  await ask("recordUse", { id: ids[0], action: "copied", site: "https://github.example" });

  await open("popup/popup.html", "me-0");
  await open("popup/popup.html?on=https://github.example/", "On github.example");
  await open("popup/popup.html?on=https://shop.example/", "No account for shop.example.");
  await click("Allow one here");
  await check("choose an account");
  await page.locator(".body button").first().click();
  await check("allow a site");
  await open("popup/popup.html?on=https://glthub.example/", "This is not github.example");
  await open("popup/popup.html?on=https://github.example/", "On github.example");
  await page
    .getByRole("button", { name: /^Test the login of/ })
    .first()
    .click();
  await check("code tests");
  await page.getByRole("button", { name: /^Far future/ }).click();
  await click("Accepted");
  await expect(page.getByText("Servers differ")).toBeVisible();
  await check("one code test");

  const tested = (await ask("view", {})).testing;
  await open(`report/report.html#${tested}`, "As observed by the tester");
  await open(`account/account.html#${ids[0]}`, "Allowed sites");
  await click("Show secret or QR code");
  await check("password for a secret");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page.getByText("Scan this")).toBeVisible();
  await check("secret");
  for (const [path, seen] of [
    ["settings/settings.html", "Workbench"],
    ["backup/backup.html", "Back up"],
    ["backup/restore.html", "Restore"],
    ["undo/undo.html", "Earlier versions"],
    ["history/history.html", "Copied while on"],
    ["import/import.html", "Import"],
  ] as const) {
    await open(path, seen);
  }
  await open("spaces/spaces.html", "Work");
  await click("Edit Personal");
  await click("Change the order");
  await expect(page.getByText("Order of accounts")).toBeVisible();
  await check("order of accounts");
  await ask("lock", {});
  await open("popup/popup.html", "2FA Chest is locked");
  await open("recovery/recovery.html", "Enter the key");
  await open("recovery/recovery.html#damaged", "Go back to an earlier version");
  await click("Start again…");
  await check("start again");
  expect(all).toEqual([]);
});
