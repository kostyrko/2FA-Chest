import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  // Every test has its own browser profile, so they do not disturb each other.
  fullyParallel: true,
  // More at once than there are processors only makes each of them slower.
  workers: process.env.CI ? 2 : 3,
  forbidOnly: Boolean(process.env.CI),
  // Each password step takes about a second by design, and several on a busy machine.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? "github" : "list",
  use: { trace: "off" },
});
