import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32226";
const fixture = "http://127.0.0.1:32227";

// Ticket #78 (arrows follow the parent shape while drilled down) — web
// surface. Mirrors playwright.relationship-tracing.config.ts: the built app on 32226, the
// relationships-tracing fixture injected through hosted-fixture.mjs on 32227.
export default defineConfig({
  testDir: __dirname,
  testMatch: "parent-shape-arrow-geometry.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-78/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32226",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32226 32227 tests/acceptance/relationships-tracing.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
