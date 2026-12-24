import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32208";
const fixture = "http://127.0.0.1:32209";

// Ticket #9 (component authoring and interface connections) — web surface.
// Mirrors playwright.hierarchy.config.ts: the built app on 32208, the
// component-systems fixture injected through hosted-fixture.mjs on 32209. The
// fixture is a two-system hierarchy whose Application A component view ships
// empty (the tests author components there live) while Data Store A's placement
// deliberately overlaps the empty boundary to exercise ADR 0015's ghost
// displacement; the app talks to its real same-origin model-worker API — no
// deployed service.
export default defineConfig({
  testDir: __dirname,
  testMatch: "components.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-9/rendered-components"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32208",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32208 32209 tests/acceptance/component-systems.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
