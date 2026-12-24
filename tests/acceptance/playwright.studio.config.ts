import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32192";
const fixture = "http://127.0.0.1:32193";

export default defineConfig({
  testDir: __dirname,
  testMatch: "docked-studio.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-57/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32192",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32192 32193 tests/acceptance/order-platform.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
