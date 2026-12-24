import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32190";
const fixture = "http://127.0.0.1:32191";

export default defineConfig({
  testDir: __dirname,
  testMatch: "editor-menus-and-focus.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-5/rendered"),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: fixture,
    browserName: "chromium",
    viewport: { width: 525, height: 800 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32190",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command: "node tests/acceptance/hosted-fixture.mjs 32190 32191",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
