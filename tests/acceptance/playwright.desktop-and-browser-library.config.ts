import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
// Ticket #6 (autosave, Save As, local library) — editor UI. Mirrors
// playwright.studio.config.ts, but the fixture serves the built desktop
// renderer with a stub EditorPort (window.archie) instead of the web app,
// because browser storage does not expose the desktop recent-files index.
// Serve the web app alongside it to verify that File is present there without
// the desktop-only Open Recent action.
const fixture = "http://127.0.0.1:32196";
const app = "http://127.0.0.1:32197";
const webFixture = "http://127.0.0.1:32198";

export default defineConfig({
  testDir: __dirname,
  testMatch: "desktop-and-browser-library.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-6/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32197",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command: "node tests/acceptance/hosted-fixture.mjs 32197 32198",
      cwd: root,
      url: webFixture,
      reuseExistingServer: false,
    },
    {
      command: "node tests/acceptance/desktop-library-stub-fixture.mjs 32196",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
