import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
const root = resolve(__dirname, "../..");
export default defineConfig({
  testDir: __dirname,
  testMatch: "new-shape-drag-probe.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-77/probe"),
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:32223",
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    screenshot: "off",
    trace: "off",
  },
  webServer: [
    {
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32222",
      cwd: root,
      url: "http://127.0.0.1:32222",
      reuseExistingServer: false,
    },
    {
      command: "node tests/acceptance/hosted-fixture.mjs 32222 32223",
      cwd: root,
      url: "http://127.0.0.1:32223",
      reuseExistingServer: false,
    },
  ],
});
