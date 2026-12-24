import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");

// Ticket #8 (hierarchy containers) — desktop surface. No webServer: the spec
// launches the real Electron main process (apps/desktop/dist/main.cjs) on a
// private copy of the hierarchy fixture and drives it with actual UI events,
// so the built desktop bundle is exercised end to end including the
// author → autosave → quit → relaunch persistence path.
export default defineConfig({
  testDir: __dirname,
  testMatch: "hierarchy-expansion-desktop.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-8/desktop-hierarchy"),
  retries: 0,
  workers: 1,
  reporter: "list",
  // Same staging rationale as playwright.history-desktop.config.ts: the test
  // launches the real app twice (author session + reopened session) and
  // drives real UI events plus an autosave settle; stage budgets inside the
  // spec (30 s launch, 5–15 s per poll, 5 s bounded close with a child-scoped
  // kill fallback) fit well inside this ceiling.
  timeout: 180000,
  expect: { timeout: 10000 },
});
