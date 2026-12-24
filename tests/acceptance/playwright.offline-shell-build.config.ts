import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: __dirname,
  testMatch: "offline-shell-upgrade.spec.ts",
  outputDir: "../../.scratch/verification/archie-193",
  retries: 0,
  workers: 1,
  reporter: "list",
  use: { browserName: "chromium", serviceWorkers: "allow" },
});
