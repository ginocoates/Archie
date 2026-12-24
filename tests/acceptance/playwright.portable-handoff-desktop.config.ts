import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
export default defineConfig({
  testDir: __dirname,
  testMatch: "portable-handoff-desktop.spec.ts",
  outputDir: resolve(__dirname, "../../.scratch/verification/archie-44/desktop"),
  retries: 0,
  workers: 1,
  reporter: "list",
});
