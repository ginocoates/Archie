import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

// Diagnostic probe config: launches the real desktop app for visual inspection.
export default defineConfig({
  testDir: __dirname,
  testMatch: "component-alignment-probe.spec.ts",
  outputDir: resolve(__dirname, "../..", ".scratch/verification/probe"),
  retries: 0,
  workers: 1,
  reporter: "list",
  timeout: 180000,
  expect: { timeout: 10000 },
});
