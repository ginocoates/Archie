import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

export default defineConfig({
  testDir: __dirname,
  testMatch: "private-accounts.spec.ts",
  globalSetup: "./support/hosted-accounts-setup.ts",
  outputDir: resolve(__dirname, "../../.scratch/verification/archie-39/hosted"),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: { trace: "off", screenshot: "off" },
});
