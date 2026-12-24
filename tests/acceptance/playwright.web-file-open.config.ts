import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const baseURL = "http://127.0.0.1:32887";

export default defineConfig({
  testDir: __dirname,
  testMatch: "web-file-open.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-85"),
  retries: 0,
  workers: 1,
  use: {
    baseURL,
    browserName: "chromium",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm --filter @archie/web run dev --hostname 127.0.0.1 --port 32887",
    cwd: root,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 90_000,
  },
});
