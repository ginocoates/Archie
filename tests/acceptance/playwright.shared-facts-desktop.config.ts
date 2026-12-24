import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

export default defineConfig({
  testDir: __dirname,
  testMatch: "shared-facts-desktop.spec.ts",
  outputDir: resolve(__dirname, "../../.scratch/verification/archie-18/desktop"),
  retries: 0,
  workers: 1,
  reporter: "list",
  timeout: 90_000,
  expect: { timeout: 10_000 },
});
