import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
export default defineConfig({
  testDir: __dirname,
  testMatch: "hosted-reconnect-copy.spec.ts",
  globalSetup: "./support/hosted-accounts-setup.ts",
  outputDir: resolve(__dirname, "../../.scratch/verification/archie-43/hosted"),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: { serviceWorkers: "allow", trace: "off", screenshot: "off", acceptDownloads: true },
});
