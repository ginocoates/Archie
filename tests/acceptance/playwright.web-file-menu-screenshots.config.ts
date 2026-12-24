import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32218";
const fixture = "http://127.0.0.1:32219";

// Archie #73 visual evidence pass — same servers as the archie-5 suite,
// screenshots only (testMatch pins the screenshot spec).
export default defineConfig({
  testDir: __dirname,
  testMatch: "web-file-menu-screenshots.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-73/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32218",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command: "node tests/acceptance/hosted-fixture.mjs 32218 32219",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
