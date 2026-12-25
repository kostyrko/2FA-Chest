// Usage: node trials/keeper/run.mjs [minutes] [check every N minutes]
// Starts Chromium without a debugger, because an attached one stops Chrome from ending idle workers.
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "vite";

const minutes = Number(process.argv[2] ?? 62);
const everyMinutes = Number(process.argv[3] ?? 2);
const here = import.meta.dirname;
const work = await mkdtemp(join(tmpdir(), "keeper-trial-"));
const extension = join(work, "extension");
await cp(join(here, "extension"), extension, { recursive: true });
await build({
  configFile: false,
  publicDir: false,
  logLevel: "error",
  build: {
    outDir: extension,
    emptyOutDir: false,
    lib: {
      entry: join(here, "argon2-worker.ts"),
      formats: ["es"],
      fileName: () => "argon2-worker.js",
    },
  },
});

const reports = [];
const server = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  response.end();
  if (request.url !== "/report") return;
  const report = { at: new Date().toISOString(), ...JSON.parse(body) };
  reports.push(report);
  console.log(JSON.stringify(report));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const settings = { port: server.address().port, everyMinutes };
await writeFile(join(extension, "settings.js"), `self.settings = ${JSON.stringify(settings)};\n`);

const browser = spawn(
  chromium.executablePath(),
  [
    "--headless=new",
    "--no-first-run",
    ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
    `--user-data-dir=${join(work, "profile")}`,
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const started = Date.now();
await new Promise((done) => setTimeout(done, (minutes + 0.25) * 60_000));
const stillRunning = browser.exitCode === null;
browser.kill();
await new Promise((done) => (browser.exitCode === null ? browser.once("exit", done) : done()));
server.close();

const checks = reports.filter((report) => report.event === "alarm");
const passed =
  stillRunning &&
  checks.length >= Math.floor(minutes / everyMinutes) - 1 &&
  checks.length > 0 &&
  reports.every((r) => r.keeper?.opensSample && !r.keeper.keyCanBeExported) &&
  new Set(reports.map((r) => r.keeper?.pageId)).size === 1;
const summary = {
  passed,
  ranMinutes: Math.round((Date.now() - started) / 6000) / 10,
  checks: checks.length,
  workerStarts: reports.at(-1)?.starts ?? 0,
  oldestKeyMinutes: reports.at(-1)?.keeper?.ageMinutes ?? 0,
};
console.log(JSON.stringify(summary));
await mkdir(join(here, "out"), { recursive: true });
await writeFile(
  join(here, "out", `${minutes}min-every-${everyMinutes}.json`),
  JSON.stringify({ summary, reports }, null, 2),
);
await rm(work, { recursive: true, force: true });
process.exit(passed ? 0 : 1);
