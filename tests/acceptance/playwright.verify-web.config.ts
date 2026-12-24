import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { resolve } from "node:path";
import { webSuites } from "./support/web-suites.mjs";

const root = resolve(__dirname, "../..");
const port = Number(process.env.ARCHIE_VERIFY_PORT);
const names = process.env.ARCHIE_VERIFY_SUITES?.split(",") ?? [];
if (!port || !names.length || names.some((name) => !Object.hasOwn(webSuites, name))) {
  throw new Error("Run this config via pnpm run verify:web <suite> [suite …]");
}

const url = (port: number) => `http://127.0.0.1:${port}`;
const server = (port: number, command: string) => ({
  command,
  cwd: root,
  url: url(port),
  // Share this server across projects in this run, never another worktree's build.
  reuseExistingServer: false,
});
const webServer = [
  server(port, `pnpm --filter @archie/web run start --hostname 127.0.0.1 --port ${port}`),
];
const fixtures = new Map<string, number>();
const projects: PlaywrightTestConfig["projects"] = names.map((name) => {
  const suite = webSuites[name as keyof typeof webSuites];
  let suitePort = port;
  if ("fixture" in suite) {
    const fixture = suite.fixture;
    if (!fixtures.has(fixture)) {
      const fixturePort = port + fixtures.size + 1;
      fixtures.set(fixture, fixturePort);
      webServer.push(
        server(
          fixturePort,
          `node tests/acceptance/hosted-fixture.mjs ${port} ${fixturePort} tests/acceptance/${fixture}`,
        ),
      );
    }
    suitePort = fixtures.get(fixture)!;
  }
  return {
    name,
    testMatch: suite.spec,
    metadata: { captureReviewScreenshots: false },
    use: { baseURL: url(suitePort) },
  };
});

export default defineConfig({
  testDir: __dirname,
  outputDir: resolve(root, ".scratch/verification/shared-web"),
  retries: 0,
  workers: 1,
  reporter: [["list"], ["./support/suite-summary.ts"]],
  use: {
    browserName: "chromium",
    headless: true,
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer,
  projects,
});
