import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32199";
const fixture = "http://127.0.0.1:32200";

// The drawing gesture suite uses the built app on 32199 and the c4-shapes fixture injected through
// hosted-fixture.mjs on 32200. The fixture keeps the System context
// deterministic (live placements plus the two arrows attached to the focal
// system) while the app talks to its real same-origin model-worker API — no
// deployed service.
export default defineConfig({
  testDir: __dirname,
  testMatch: "canvas-gestures.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-58/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32199",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32199 32200 tests/acceptance/c4-shapes.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
