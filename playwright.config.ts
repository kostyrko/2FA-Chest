import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  timeout: 15_000,
  reporter: process.env.CI ? "github" : "list",
  use: { trace: "off" },
});
