import type { PageCommands } from "../../src/shared/messages";
import { PASSWORD } from "../support/vault";
import { expect, test } from "./extension";

const LIGHT = "rgb(255, 255, 255)";
const DARK = "rgb(16, 21, 19)";

test("the chosen look applies to every page, and About says what this is", async ({
  context,
  extensionId,
}) => {
  const url = (path: string) => `chrome-extension://${extensionId}/${path}`;
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(url("setup/setup.html"));
  await page.evaluate(
    (request) => chrome.runtime.sendMessage({ to: "background", command: "setup", request }),
    { password: PASSWORD } satisfies PageCommands["setup"]["request"],
  );
  const other = await context.newPage();
  await other.emulateMedia({ colorScheme: "light" });
  await other.goto(url("popup/popup.html"));
  await page.goto(url("settings/settings.html"));
  const color = (each: typeof page) =>
    each.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await color(page)).toBe(LIGHT);

  const look = page.getByLabel("Light or dark");
  await expect(look).toHaveValue("system");
  await look.selectOption("Dark");
  expect(await color(page)).toBe(DARK);
  // Also in pages that are open already.
  await expect.poll(() => color(other)).toBe(DARK);
  await page.reload();
  await expect(look).toHaveValue("dark");
  expect(await color(page)).toBe(DARK);
  // Paper stays white.
  await page.emulateMedia({ media: "print", colorScheme: "light" });
  expect(await color(page)).toBe(LIGHT);
  await page.emulateMedia({ media: "screen", colorScheme: "dark" });
  await look.selectOption("Light");
  expect(await color(page)).toBe(LIGHT);
  await look.selectOption("Same as the computer");
  expect(await color(page)).toBe(DARK);

  const { version } = await page.evaluate(() => chrome.runtime.getManifest());
  await expect(page.getByText(`Version ${version}`)).toBeVisible();
  const opening = context.waitForEvent("page");
  await page.getByRole("link", { name: "Included code and its licences" }).click();
  await expect((await opening).getByText("MIT").first()).toBeVisible();
  const report = page.getByRole("link", { name: "Report a security problem" });
  await expect(report).toHaveAttribute("href", "https://github.com/kostyrko/2FA-Chest/security");
  const contact = page.getByRole("link", { name: "Write to us" });
  await expect(contact).toHaveAttribute("href", /^mailto:/);
});
