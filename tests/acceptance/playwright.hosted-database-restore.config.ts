import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

process.env.ARCHIE_49_REHEARSAL = "1";

export default defineConfig({
  testDir: __dirname,
  testMatch: "hosted-database-restore.spec.ts",
  globalSetup: "./support/hosted-accounts-setup.ts",
  outputDir: resolve(__dirname, "../../.scratch/verification/archie-49/hosted"),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: { trace: "off", screenshot: "off" },
});
