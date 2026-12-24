import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32218";
const fixture = "http://127.0.0.1:32219";

// Ticket #14 (numbered interactions in dynamic diagrams, ADR 0010) — web
// surface. Mirrors playwright.relationship-tracing.config.ts: the built app on 32218,
// the dynamic-numbered fixture injected through hosted-fixture.mjs on 32219.
export default defineConfig({
  testDir: __dirname,
  testMatch: "numbered-dynamic-diagrams.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-14/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32218",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32218 32219 tests/acceptance/dynamic-numbered.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
