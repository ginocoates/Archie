import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");

export default defineConfig({
  testDir: __dirname,
  testMatch: "external-file-desktop.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-30/desktop"),
  retries: 0,
  workers: 1,
  reporter: "list",
});
