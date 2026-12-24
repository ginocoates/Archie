import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32216";
const fixture = "http://127.0.0.1:32217";

// Ticket #12 (relationship tracing, ADR 0004 parent grouping) — web surface.
// Mirrors playwright.landscape-diagrams.config.ts: the built app on 32216, the
// relationships-tracing fixture injected through hosted-fixture.mjs on 32217.
export default defineConfig({
  testDir: __dirname,
  testMatch: "relationship-tracing.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-12/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32216",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32216 32217 tests/acceptance/relationships-tracing.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
