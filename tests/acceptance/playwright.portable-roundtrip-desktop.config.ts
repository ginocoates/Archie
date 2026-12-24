import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
export default defineConfig({
  testDir: __dirname,
  testMatch: "portable-roundtrip-desktop.spec.ts",
  outputDir: resolve(__dirname, "../../.scratch/verification/archie-46/desktop"),
  retries: 0,
  workers: 1,
  reporter: "list",
});
