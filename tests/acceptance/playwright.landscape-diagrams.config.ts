import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32214";
const fixture = "http://127.0.0.1:32215";

// Ticket #13 (create and maintain scoped landscapes) — web surface.
// Mirrors playwright.hierarchy-navigation.config.ts: the built app on 32214, the
// landscapes-systems fixture injected through hosted-fixture.mjs on 32215.
export default defineConfig({
  testDir: __dirname,
  testMatch: "landscape-diagrams.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-13/rendered"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32214",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32214 32215 tests/acceptance/landscapes-systems.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
