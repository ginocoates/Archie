import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32216";
const fixture = "http://127.0.0.1:32217";

// Archie #64 visual evidence pass — same servers as the archie-13 suite,
// screenshots only (testMatch pins the screenshot spec).
export default defineConfig({
  testDir: __dirname,
  testMatch: "navigator-entry-menu-screenshots.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-64/rendered"),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: fixture,
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    screenshot: "off",
    trace: "off",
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
        "node tests/acceptance/hosted-fixture.mjs 32216 32217 tests/acceptance/landscapes-systems.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
