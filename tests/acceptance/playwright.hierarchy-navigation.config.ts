import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32212";
const fixture = "http://127.0.0.1:32213";

// Ticket #11 (navigate and collapse the structural hierarchy) — web surface.
// Mirrors playwright.hierarchy.config.ts: the built app on 32212, the
// hierarchy-systems fixture injected through hosted-fixture.mjs on 32213.
// The fresh port pair keeps this suite from colliding with #8's 32206/32207.
export default defineConfig({
  testDir: __dirname,
  testMatch: "hierarchy-navigation.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-11/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32212",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32212 32213 tests/acceptance/hierarchy-systems.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
