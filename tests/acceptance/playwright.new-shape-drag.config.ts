import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32224";
const fixture = "http://127.0.0.1:32225";

// Ticket #77 (shapes placed on the canvas are not immediately draggable) — web
// surface pin. Mirrors playwright.canvas-gestures.config.ts: the built app on 32224,
// the identity fixture injected through hosted-fixture.mjs on 32225. The
// fixture keeps the System context deterministic (System A placed) and an
// empty Second drawing for the Place existing… route, while the app talks to
// its real same-origin model-worker API — no deployed service.
export default defineConfig({
  testDir: __dirname,
  testMatch: "new-shape-drag.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-77/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32224",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command: "node tests/acceptance/hosted-fixture.mjs 32224 32225",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
