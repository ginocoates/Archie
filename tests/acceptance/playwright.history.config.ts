import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32204";
const fixture = "http://127.0.0.1:32205";

// Ticket #7 (undo/redo of completed edits) — web surface. Mirrors
// playwright.canvas-gestures.config.ts: the built app on 32204, the c4-shapes
// fixture injected through hosted-fixture.mjs on 32205. The fresh port pair
// keeps this suite from colliding with the #58 suite's 32199/32200.
export default defineConfig({
  testDir: __dirname,
  testMatch: "history.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-7/rendered"),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: fixture,
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32204",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32204 32205 tests/acceptance/c4-shapes.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
