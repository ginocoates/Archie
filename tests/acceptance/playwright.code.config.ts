import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const root = resolve(__dirname, "../..");
const app = "http://127.0.0.1:32210";
const fixture = "http://127.0.0.1:32211";

// Ticket #10 (design code constructs inside a component) — web surface.
// Mirrors playwright.components.config.ts: the built app on 32210, the
// code-design fixture injected through hosted-fixture.mjs on 32211. The
// fixture is a one-system hierarchy whose five components each own their
// single code diagram; Component G's code view ships empty (the tests author
// an interface, a class and their implements relationship there live) and sits
// between the other four, so its code view's ghosts straddle the empty
// boundary's footprint (ADR 0015 displacement at the code level); the app
// talks to its real same-origin model-worker API — no deployed service.
export default defineConfig({
  testDir: __dirname,
  testMatch: "code.spec.ts",
  outputDir: resolve(root, ".scratch/verification/archie-10/rendered-code"),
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
      command: "pnpm --filter @archie/web run start --hostname 127.0.0.1 --port 32210",
      cwd: root,
      url: app,
      reuseExistingServer: false,
    },
    {
      command:
        "node tests/acceptance/hosted-fixture.mjs 32210 32211 tests/acceptance/code-design.yaml",
      cwd: root,
      url: fixture,
      reuseExistingServer: false,
    },
  ],
});
