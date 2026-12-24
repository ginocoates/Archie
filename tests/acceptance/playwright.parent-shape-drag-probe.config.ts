import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32226";
const fixture = "http://127.0.0.1:32227";

// Temporary probe config for archie #78 — the relationships-tracing fixture on
// 32217-style ports, built app on 32226.
export default defineConfig({
  testDir: __dirname,
  testMatch: ["parent-shape-drag-probe.spec.ts", "hierarchy-ghost-drag-trace.spec.ts"],
  outputDir: resolve(root, ".scratch/verification/archie-78/probe"),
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
