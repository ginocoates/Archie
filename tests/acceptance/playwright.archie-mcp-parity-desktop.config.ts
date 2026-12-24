import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: __dirname,
  testMatch: "archie-mcp-parity-desktop.spec.ts",
  outputDir: "../../.scratch/verification/mcp-parity/desktop",
  retries: 0,
  workers: 1,
  reporter: "list",
});
