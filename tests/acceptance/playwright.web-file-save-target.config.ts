import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const baseURL = "http://127.0.0.1:32886";

export default defineConfig({
  testDir: __dirname,
  testMatch: "web-file-save-target.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-84"),
  retries: 0,
  workers: 1,
  use: {
    baseURL,
    browserName: "chromium",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm --filter @archie/web run dev --hostname 127.0.0.1 --port 32886",
    cwd: root,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 90_000,
  },
});
