import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import axe from "axe-core";

const ROOT = resolve(import.meta.dirname, "../..");
/** Chrome gives a page on this computer the same rights as one with https. */
const AT = "http://localhost/2FA-Chest/";
const CODE_AT = "https://github.com/kostyrko/2FA-Chest";

/** Opens the website. Everything it asks for must be in its own folder. */
async function openSite(page: Page): Promise<string[]> {
  const missing: string[] = [];
  page.on("pageerror", ({ message }) => missing.push(message));
  page.on("console", (said) => said.type() === "error" && missing.push(said.text()));
  await page.route("**", async (route) => {
    const address = route.request().url().split(/[?#]/)[0] ?? "";
    const path = join(ROOT, "site", address.slice(AT.length) || "index.html");
    if (address.startsWith(AT) && existsSync(path)) return route.fulfill({ path });
    missing.push(address);
    return route.abort();
  });
  await page.goto(AT);
  return missing;
}

for (const look of ["light", "dark"] as const) {
  for (const width of [360, 1280]) {
    test(`the website, ${look} and ${width} wide`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: look, reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: 900 });
      const missing = await openSite(page);
      await page.evaluate(() => {
        for (const each of document.querySelectorAll("img")) each.loading = "eager";
        for (const each of document.querySelectorAll("details")) each.open = true;
        return Promise.all([...document.images].map((each) => each.decode()));
      });
      const wider = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(await wider()).toBe(0);
      const problems = () =>
        page.evaluate(
          `(async () => {
            if (!window.axe) { ${axe.source} }
            const { violations } = await axe.run(document, { resultTypes: ["violations"] });
            // As in the extension: the button around a code names the account, not the changing code.
            return violations.filter(({ id }) => id !== "label-content-name-mismatch").flatMap(({ id, nodes }) => nodes.map(({ target }) => id + ": " + target));
          })()`,
        );
      expect(await problems()).toEqual([]);
      await page.getByRole("button", { name: "A fake bank" }).click();
      expect(await problems()).toEqual([]);
      expect(await wider()).toBe(0);
      expect(missing).toEqual([]);
    });
  }
}

test("the demo on the website", async ({ page }) => {
  await openSite(page);
  const boxes = page.locator("#boxes");
  const code = page.getByRole("button", { name: "Copy the code for Bank" });
  await page.getByRole("button", { name: "Fill code" }).click();
  await expect(page.getByText("Filled.")).toBeVisible();
  await expect(boxes).toHaveText(/^\s*\d{6}\s*$/);
  await expect(code).toBeHidden();

  await page.getByRole("button", { name: "Open 2FA Chest again" }).click();
  await expect(boxes).toHaveText(/^\s*$/);
  await page.getByRole("button", { name: "Lock" }).click();
  await expect(code).toBeHidden();
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(code).toBeVisible();

  await page.getByRole("button", { name: "A fake bank" }).click();
  await expect(page.getByRole("heading", { name: "This is not bank.example" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fill code" })).toBeHidden();
  await page.getByRole("button", { name: "Close this page" }).click();
  await expect(code).toBeVisible();
});

test("the website offers the store only once the extension is there", async ({ page }) => {
  await openSite(page);
  const install = page.getByRole("link", { name: "Add to Chrome" });
  const notYet = page.getByText("not in the Chrome Web Store yet");
  const say = (store: string) =>
    page.evaluate((value) => {
      document.documentElement.dataset.store = value;
    }, store);
  await say("soon");
  await expect(install).toBeHidden();
  await expect(notYet).toBeVisible();
  await say("open");
  await expect(install).toBeVisible();
  await expect(notYet).toBeHidden();
  const readme = await readFile(join(ROOT, "README.md"), "utf8");
  expect(readme).toContain(`(${await install.getAttribute("href")})`);
});

test("the website's links lead somewhere", async ({ page }) => {
  await openSite(page);
  const links = await page.evaluate(() =>
    [...document.querySelectorAll("a")].map((each) => each.getAttribute("href") ?? ""),
  );
  const readme = (await readFile(join(ROOT, "README.md"), "utf8")).toLowerCase();
  for (const link of links) {
    const [address = "", part] = link.split("#");
    if (address === "") await expect(page.locator(`[id="${part}"]`), link).toHaveCount(1);
    else if (address.startsWith(`${CODE_AT}/blob/main/`)) {
      expect(existsSync(join(ROOT, address.slice(`${CODE_AT}/blob/main/`.length))), link).toBe(
        true,
      );
    } else if (address === CODE_AT && part) {
      expect(readme, link).toContain(`# ${part.replaceAll("-", " ")}\n`);
    }
  }
});

test("the website has the colours of the extension", async () => {
  const coloursIn = async (path: string) => {
    const css = await readFile(join(ROOT, path), "utf8");
    const root = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
    return new Map(
      [...root.matchAll(/(--[\w-]+): (.+);/g)].map(([, name, value]) => [name, value]),
    );
  };
  const own = await coloursIn("src/ui/base.css");
  const site = await coloursIn("site/site.css");
  for (const name of ["--background", "--text", "--action", "--danger", "--lid", "--latch"]) {
    expect(site.get(name), name).toBe(own.get(name));
  }
});
