import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");

// Ticket #7 (undo/redo of completed edits) — desktop surface. No webServer:
// the spec launches the real Electron main process (apps/desktop/dist/
// main.cjs) on private copies of the c4-shapes and identity fixtures and
// drives it with actual pointer events, so the built desktop bundle is
// exercised end to end including the second-instance open and the quit/
// relaunch reopen paths.
export default defineConfig({
  testDir: __dirname,
  testMatch: "history-desktop.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-7/desktop-history"),
  retries: 0,
  workers: 1,
  reporter: "list",
  // Same staging rationale as playwright.desktop-mouse.config.ts: each test
  // launches (and scenario 44 launches twice) the real app and drives real
  // pointer events plus an autosave settle; stage budgets inside the spec
  // (30 s launch, 5–15 s per poll, 5 s bounded close with a child-scoped kill
  // fallback) fit well inside this ceiling.
  timeout: 180000,
  expect: { timeout: 10000 },
});
