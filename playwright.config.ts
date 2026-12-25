import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  // Every test has its own browser profile, so they do not disturb each other.
  fullyParallel: true,
  workers: 3,
  forbidOnly: Boolean(process.env.CI),
  timeout: 15_000,
  reporter: process.env.CI ? "github" : "list",
  use: { trace: "off" },
});
