import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "test",
  testMatch: "**/*.spec.ts",
  timeout: 30_000,
  workers: 1,
  use: { browserName: "chromium" },
});
