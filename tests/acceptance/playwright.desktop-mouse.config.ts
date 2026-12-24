import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");

// Ticket #58 (mouse interactions on the drawing canvas) — desktop surface.
// No webServer: the spec launches the real Electron main process
// (apps/desktop/dist/main.cjs) on a private copy of the c4-shapes fixture and
// drives it with actual pointer events, so the built desktop bundle is
// exercised end to end.
export default defineConfig({
  testDir: __dirname,
  testMatch: "canvas-gestures-desktop.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-58/desktop-mouse"),
  retries: 0,
  workers: 1,
  reporter: "list",
  // The R7 walkthrough launches two Electron apps and drives real pointer
  // events; the default 30 s budget cut the run off mid-drag and the hung
  // unsaved-changes teardown then masked the primary failure. Stage budgets
  // inside the spec (30 s launch, 5–10 s per action, 5 s bounded close with a
  // child-scoped kill fallback) fit well inside this ceiling.
  timeout: 180000,
  expect: { timeout: 10000 },
});
