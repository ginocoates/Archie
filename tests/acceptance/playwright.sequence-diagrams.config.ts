import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32220";
const fixture = "http://127.0.0.1:32221";

// Ticket #15 (sequence messages and dynamic-diagram lifecycle, ADR 0010) — web
// surface. Mirrors playwright.numbered-dynamic-diagrams.config.ts: the built app on 32220,
// the dynamic fixture injected through hosted-fixture.mjs on 32221.
export default defineConfig({
  testDir: __dirname,
  testMatch: "sequence-diagrams.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-15/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32220",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32220 32221 tests/acceptance/dynamic-numbered.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
