import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type Page, test as plain } from "@playwright/test";
import type { NewAccount } from "../../src/core/account";
import { fromBase64 } from "../../src/core/bytes";
import { totp } from "../../src/core/otp";
import { codeField } from "../../src/fill/code-field";
import { serveTestLogin, TestLogin } from "../../test-login/server.mjs";
import { newAccount, PASSWORD } from "../support/vault";
import { expect, openRealPopup, test } from "./extension";

const CODE = "012345";
const boxes = (count: number, more = "") =>
  Array.from({ length: count }, () => `<input maxlength="1" size="1" ${more}>`).join("");

plain.describe("Finding the field for the code", () => {
  /** Runs the function alone, as Chrome does in a page. */
  const run = async (page: Page, html: string, code: string | null) => {
    await page.goto("about:blank");
    await page.setContent(html);
    // Chrome does this by itself, but not always before the next line.
    await page.evaluate(() => document.querySelector<HTMLElement>("[autofocus]")?.focus());
    const answer = await page.evaluate(
      `window.chrome = { dom: { openOrClosedShadowRoot: (e) => {
         if (!(e instanceof HTMLElement)) throw new TypeError(); return e.shadowRoot; } } };
       (${codeField.toString()})(self.origin, 6, ${JSON.stringify(code)})`,
    );
    const values = await page.evaluate(() => {
      const root = document.querySelector("#host")?.shadowRoot ?? document;
      return [...root.querySelectorAll("input")].map(({ value }) => value);
    });
    return { answer, values };
  };

  for (const [name, html, at] of [
    ["one that says so", `<input name="q"><input autocomplete="one-time-code">`, 1],
    [
      "a user name before it",
      `<input name="user" autofocus><input type="password"><input name="user[otp_attempt]">`,
      2,
    ],
    ["only a label", `<input id="a"><label>Verification code <input id="b"></label>`, 1],
    ["a Polish label", `<label>Kod weryfikacyjny <input></label><input name="email">`, 0],
    ["a password field for the code", `<input type="password" name="totpPin">`, 0],
    ["a postal code beside it", `<input name="postal_code"><input name="code">`, 1],
    ["a recovery code beside it", `<input name="recovery_code"><input name="code">`, 1],
    ["a hidden one", `<input name="otp" style="display:none"><input name="otp">`, 1],
    ["a locked one", `<input name="otp" disabled><input name="otp" readonly><input name="otp">`, 2],
    ["two alike, and the user is in one", `<input name="code"><input name="code" autofocus>`, 1],
    ["no words at all, but the user is in it", `<input><input autofocus>`, 1],
    ["a drawing beside it", `<svg><path /></svg><input name="otp">`, 0],
    ["a number field", `<input type="number" name="code">`, 0],
  ] as const) {
    plain(name, async ({ page }) => {
      const { answer, values } = await run(page, html, CODE);
      expect(answer).toEqual({ kind: "filled" });
      expect(values).toEqual(values.map((_, index) => (index === at ? CODE : "")));
    });
  }

  for (const [name, html] of [
    ["two alike", `<input name="code"><input name="code">`],
    ["only a user name and a password", `<input name="login" autofocus><input type="password">`],
    ["a search field", `<input name="q" aria-label="Search" autofocus>`],
    ["a discount code", `<label>Discount code <input autofocus></label>`],
    ["too short", `<input name="code" maxlength="4" autofocus>`],
    ["too few boxes", boxes(5)],
    ["too many boxes", boxes(7)],
    ["nothing", `<p>Hello</p>`],
  ] as const) {
    plain(`not in: ${name}`, async ({ page }) => {
      const { answer, values } = await run(page, html, CODE);
      expect(answer).toEqual({ kind: "none", other: null });
      expect(values.join("")).toBe("");
    });
  }

  plain("one box for each digit", async ({ page }) => {
    const { answer, values } = await run(
      page,
      `<input name="email"><br><div>${boxes(6)}</div><br><input name="other">`,
      CODE,
    );
    expect(answer).toEqual({ kind: "filled" });
    expect(values).toEqual(["", ...CODE, ""]);
  });

  plain("inside a component", async ({ page }) => {
    const { answer, values } = await run(
      page,
      `<div id="host"><template shadowrootmode="open"><input name="otp"></template></div>
       <script>host.attachShadow({mode: "open"}).innerHTML = '<input name="otp">'</script>`,
      CODE,
    );
    expect(answer).toEqual({ kind: "filled" });
    expect(values).toEqual([CODE]);
  });

  plain("looking alone changes nothing", async ({ page }) => {
    const { answer, values } = await run(page, `<input name="otp">`, null);
    expect(answer).toEqual({ kind: "found", isSure: true });
    expect(values).toEqual([""]);
  });

  plain("the page hears it as typing, and the form is not sent", async ({ page }) => {
    const { values } = await run(
      page,
      `<form><input name="otp"><button>Log in</button></form><script>
         window.heard = [];
         for (const kind of ["input", "change", "submit"])
           document.addEventListener(kind, (e) => window.heard.push(e.type + ":" + (e.target.value ?? "")));
       </script>`,
      CODE,
    );
    expect(values).toEqual([CODE]);
    expect(await page.evaluate("window.heard")).toEqual([`input:${CODE}`, `change:${CODE}`]);
  });

  plain("a page that changes the code is reported", async ({ page }) => {
    const html = `<input name="otp" oninput="this.value = this.value.slice(1)">`;
    expect((await run(page, html, CODE)).answer).toEqual({ kind: "not-kept" });
  });

  plain("another address is refused", async ({ page }) => {
    await page.setContent(`<input name="otp">`);
    const answer = await page.evaluate(
      `(${codeField.toString()})("https://github.example", 6, "${CODE}")`,
    );
    expect(answer).toEqual({ kind: "moved" });
    await expect(page.locator("input")).toHaveValue("");
  });
});

test.describe("The Fill button", () => {
  let server: Server;
  let other: Server;
  let login: TestLogin;
  let origin = "";
  const portOf = (each: Server) => (each.address() as AddressInfo).port;

  test.beforeEach(async () => {
    login = new TestLogin();
    server = serveTestLogin(login);
    other = createServer((request, response) => {
      response.setHeader("Content-Type", "text/html");
      const frame = `<iframe width="400" height="200" src="http://127.0.0.1:${portOf(other)}/"></iframe>`;
      const same = `<p>Hello</p><iframe src="/"></iframe>`;
      const pages: Record<string, string> = { "/framed": frame, "/same": same };
      response.end(pages[request.url ?? ""] ?? `<input name="otp">`);
    });
    for (const each of [server, other]) {
      await new Promise<void>((ready) => each.listen(0, "127.0.0.1", ready));
    }
    origin = `http://localhost:${portOf(server)}`;
  });
  test.afterEach(() => {
    for (const each of [server, other]) {
      each.closeAllConnections();
      each.close();
    }
  });

  const setUp = async (page: Page, extensionId: string, sites: string[], count = 1) => {
    await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
    const ask = (command: string, request: object) =>
      page.evaluate((message) => chrome.runtime.sendMessage({ to: "background", ...message }), {
        ...{ command, request },
      });
    await ask("setup", { password: PASSWORD });
    const { value: view } = await ask("view", {});
    const secret = Buffer.from("12345678901234567890").toString("base64");
    for (let each = 0; each < count; each++) {
      const account: NewAccount = {
        ...newAccount(view.spaces[0].id),
        ...{ digits: 6, issuer: "Test login", name: `tester-${each + 1}`, secret },
        sites: sites.map((site) => ({ origin: site, includeSubdomains: false })),
      };
      await ask("addAccount", { account, evenIfDuplicate: true });
    }
    return { settings: { secret: fromBase64(secret), hash: "SHA-1", digits: 6 } as const };
  };

  test("logs in to the test login, with one field and with boxes", async ({
    context,
    extensionId,
  }) => {
    test.setTimeout(90_000);
    const setup = await context.newPage();
    await setup.goto(`chrome-extension://${extensionId}/setup/setup.html`);
    await setup.evaluate(
      (password) =>
        chrome.runtime.sendMessage({ to: "background", command: "setup", request: { password } }),
      PASSWORD,
    );
    login.setOptions({ faults: ["reuse"] });
    const site = await context.newPage();
    await site.goto(origin);
    const popup = await openRealPopup(context, extensionId, site);
    await popup.click("Add account");
    await popup.click("Scan the QR code on this page");
    await popup.click("Save");
    await popup.click("Fill the code for Test login, tester");
    const field = site.getByLabel("Verification code");
    // Near the end of a code, it waits for the next one.
    await expect(field).toHaveValue(/^\d{6}$/, { timeout: 15_000 });
    // Sending the form is left to the user.
    await expect(site.locator("#result")).toHaveCount(0);
    await site.getByRole("button", { name: "Log in" }).click();
    await expect(site.locator("#result")).toContainText("Accepted");

    login.setOptions({ boxes: true });
    await site.reload();
    const again = await openRealPopup(context, extensionId, site);
    await again.click("Fill the code for Test login, tester");
    await expect(site.getByLabel("Digit 6")).toHaveValue(/^\d$/, { timeout: 15_000 });
    await site.getByRole("button", { name: "Log in" }).click();
    await expect(site.locator("#result")).toContainText("Accepted");
  });

  test("several accounts, frames, and pages without a field", async ({ context, extensionId }) => {
    test.setTimeout(90_000);
    const site = `http://localhost:${portOf(other)}`;
    const setup = await context.newPage();
    const { settings } = await setUp(setup, extensionId, [site], 2);
    const page = await context.newPage();

    await page.goto(`${site}/framed`);
    let popup = await openRealPopup(context, extensionId, page);
    await popup.click("Fill the code for Test login, tester-2");
    await expect
      .poll(popup.text, { timeout: 15_000 })
      .toContain(`a part of the page that comes from http://127.0.0.1:${portOf(other)}`);
    await expect(page.frameLocator("iframe").locator("input")).toHaveValue("");

    await page.goto(`${site}/same`);
    popup = await openRealPopup(context, extensionId, page);
    await popup.click("Fill the code for Test login, tester-1");
    const inFrame = page.frameLocator("iframe").locator("input");
    await expect(inFrame).toHaveValue(/^\d{6}$/, { timeout: 15_000 });
    const now = Date.now();
    const codes = [now, now - 30_000].map((at) => totp({ ...settings, periodSeconds: 30 }, at));
    expect(await Promise.all(codes)).toContain(await inFrame.inputValue());

    // On a site that no account allows, there is no such button.
    await page.goto(`http://127.0.0.1:${portOf(other)}/`);
    popup = await openRealPopup(context, extensionId, page);
    await expect.poll(popup.text).toContain("No account for http://127.0.0.1");
    expect(await popup.text()).not.toContain("Fill");
  });

  test("a page that changes under the open popup gets no code", async ({
    context,
    extensionId,
  }) => {
    const site = `http://localhost:${portOf(other)}`;
    const setup = await context.newPage();
    await setUp(setup, extensionId, [site]);
    const page = await context.newPage();
    await page.goto(site);
    const popup = await openRealPopup(context, extensionId, page);
    await expect.poll(popup.text).toContain("Fill");
    await page.evaluate(
      (to) => {
        location.href = to;
      },
      `http://127.0.0.1:${portOf(other)}/`,
    );
    await expect(page).toHaveURL(/127/);
    await popup.click("Fill the code for Test login, tester-1");
    await expect.poll(popup.text, { timeout: 15_000 }).toContain("nothing was filled");
    await expect(page.locator("input")).toHaveValue("");
  });
});
