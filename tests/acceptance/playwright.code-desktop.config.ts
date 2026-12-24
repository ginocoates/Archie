import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");

// Ticket #10 (design code constructs inside a component) — desktop surface.
// No webServer: the spec launches the real Electron main process
// (apps/desktop/dist/main.cjs) on a private copy of the code-design fixture
// and drives it with actual UI events, so the built desktop bundle is
// exercised end to end including the author → autosave → quit → relaunch
// persistence path (code constructs authored into Component G's empty code
// view land on disk, and the render-time ghost displacement never mutates
// the authored placements).
export default defineConfig({
  testDir: __dirname,
  testMatch: "code-desktop.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-10/desktop-code"),
  retries: 0,
  workers: 1,
  reporter: "list",
  // Same staging rationale as playwright.components-desktop.config.ts: the
  // test launches the real app twice (author session + reopened session) and
  // drives real UI events plus an autosave settle; stage budgets inside the
  // spec (30 s launch, 5–15 s per poll, 5 s bounded close with a child-scoped
  // kill fallback) fit well inside this ceiling.
  timeout: 180000,
  expect: { timeout: 10000 },
});
