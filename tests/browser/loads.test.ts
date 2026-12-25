import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "./extension";

test("the setup page opens without errors", async ({ context, extensionId }) => {
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
  await expect(page.getByRole("heading", { name: "Choose a password" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("the hidden keeper page is open, and only once", async ({ context, extensionId }) => {
  expect(extensionId).toBeTruthy();
  const worker = context.serviceWorkers()[0];
  if (!worker) throw new Error("No service worker");
  await expect
    .poll(() =>
      worker.evaluate(async () => {
        const pages = await chrome.runtime.getContexts({
          contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
        });
        return pages.length;
      }),
    )
    .toBe(1);
});

test("extension pages cannot reach the network", async ({ context, extensionId }) => {
  const reached: string[] = [];
  const server = createServer((request, response) => {
    // The browser itself asks for the control page's icon, which is not the extension's doing.
    if (request.url !== "/favicon.ico") reached.push(request.url ?? "");
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.end("ok");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    // Without this check, a broken server would make the test pass for the wrong reason.
    const website = await context.newPage();
    await website.goto(`${origin}/control`);
    expect(reached).toContain("/control");
    reached.length = 0;

    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/setup/setup.html`);
    const results = await page.evaluate(async (target) => {
      const attempt = (start: (done: (result: string) => void) => void) =>
        new Promise<string>((done) => {
          setTimeout(() => done("timeout"), 2000);
          try {
            start(done);
          } catch {
            done("blocked");
          }
        });
      return {
        fetch: await attempt((done) => {
          fetch(`${target}/fetch`).then(
            () => done("sent"),
            () => done("blocked"),
          );
        }),
        image: await attempt((done) => {
          const image = new Image();
          image.onload = () => done("sent");
          image.onerror = () => done("blocked");
          image.src = `${target}/image`;
        }),
        socket: await attempt((done) => {
          const socket = new WebSocket(`${target.replace("http", "ws")}/socket`);
          socket.onopen = () => done("sent");
          socket.onerror = () => done("blocked");
        }),
        beacon: await attempt((done) => {
          navigator.sendBeacon(`${target}/beacon`, "x");
          setTimeout(() => done("blocked"), 500);
        }),
      };
    }, origin);
    expect(results).toEqual({
      fetch: "blocked",
      image: "blocked",
      socket: "blocked",
      beacon: "blocked",
    });
    expect(reached).toEqual([]);
  } finally {
    server.close();
  }
});
