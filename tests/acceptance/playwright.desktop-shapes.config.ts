import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");

// Ticket #54 (C4 container silhouettes) — desktop surface. No webServer: the
// spec launches the real Electron main process (apps/desktop/dist/main.cjs)
// with the c4-shapes fixture, so the built desktop bundle is exercised
// end to end.
export default defineConfig({
  testDir: __dirname,
  testMatch: "c4-shapes-desktop.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-54/desktop"),
  retries: 0,
  workers: 1,
  reporter: "list",
});
