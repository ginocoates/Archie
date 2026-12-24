import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32206";
const fixture = "http://127.0.0.1:32207";

// The hierarchy suite uses the built app on 32206 and the
// hierarchy-systems fixture injected through hosted-fixture.mjs on 32207.
// The fixture is a complete two-level hierarchy (System context → System A
// containers → Application A components → empty Component A/B code views)
// while the app talks to its real same-origin model-worker API — no deployed
// service.
export default defineConfig({
  testDir: __dirname,
  testMatch: "hierarchy-expansion.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-8/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32206",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32206 32207 tests/acceptance/hierarchy-systems.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
