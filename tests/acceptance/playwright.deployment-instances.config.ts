import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32224";
const fixture = "http://127.0.0.1:32225";

// Ticket #17 (deployment instances) — web surface. Mirrors
// playwright.deployment-diagrams.config.ts: the built app on 32224, the instance fixture
// injected through hosted-fixture.mjs on 32225.
export default defineConfig({
  testDir: __dirname,
  testMatch: "deployment-instances.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-17/rendered"),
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
      command:
        "node tests/acceptance/hosted-fixture.mjs 32224 32225 tests/acceptance/deployment-instances.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
