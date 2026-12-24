import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
export default defineConfig({
  testDir: __dirname,
  testMatch: "hosted-deletion.spec.ts",
  globalSetup: "./support/hosted-accounts-setup.ts",
  outputDir: resolve(__dirname, "../../.scratch/verification/archie-41/hosted"),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: { trace: "off", screenshot: "off" },
});
