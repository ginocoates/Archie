import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");

export default defineConfig({
  testDir: __dirname,
  testMatch: "agent-session-desktop.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-33/desktop"),
  retries: 0,
  workers: 1,
  reporter: "list",
});
