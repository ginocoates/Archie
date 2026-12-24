import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { webSuites } from "../tests/acceptance/support/web-suites.mjs";

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      "max-failures": { type: "string" },
      grep: { type: "string" },
    },
  });
  if (values.help) {
    console.log("pnpm run verify:web <suite> [suite …] [--max-failures 1] [--grep <pattern>]");
    console.log("Suites: " + Object.keys(webSuites).join(", "));
    return 0;
  }

  const suites = [...new Set(positionals)];
  if (suites.length === 0 || suites.some((name) => !Object.hasOwn(webSuites, name))) {
    throw new Error("Choose one or more web suites: " + Object.keys(webSuites).join(", "));
  }
  const maxFailures = values["max-failures"];
  if (maxFailures !== undefined && !/^[1-9]\d*$/.test(maxFailures)) {
    throw new Error("--max-failures must be a positive integer");
  }
  for (const name of suites) {
    const { spec, fixture } = webSuites[name];
    for (const file of [spec, fixture].filter(Boolean)) {
      if (!existsSync(new URL(`../tests/acceptance/${file}`, import.meta.url))) {
        throw new Error(`Missing verification input for ${name}: ${file}`);
      }
    }
  }
  const port = process.env.ARCHIE_VERIFY_PORT ?? "33686";
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) + suites.length > 65535) {
    throw new Error("ARCHIE_VERIFY_PORT must leave room for the app and its loopback fixtures");
  }

  const cwd = fileURLToPath(new URL("../", import.meta.url));
  const env = { ...process.env, ARCHIE_VERIFY_PORT: port, ARCHIE_VERIFY_SUITES: suites.join(",") };
  const started = performance.now();
  const elapsed = (since) => ((performance.now() - since) / 1000).toFixed(1) + "s";
  const run = (command, args) => {
    const result = spawnSync(command, args, {
      cwd,
      env,
      stdio: "inherit",
      // Resolve pnpm.cmd on Windows. The pnpm command below has fixed arguments.
      shell: command === "pnpm" && process.platform === "win32",
    });
    if (result.error) throw result.error;
    return result.status ?? 1;
  };

  const build = run("pnpm", ["--filter", "@archie/web", "run", "build"]);
  console.log("Production build: " + (build ? "FAIL" : "PASS") + " (" + elapsed(started) + ")");
  if (build) return build;

  const playwright = fileURLToPath(
    new URL("../node_modules/@playwright/test/cli.js", import.meta.url),
  );
  const args = [playwright, "test", "--config", "tests/acceptance/playwright.verify-web.config.ts"];
  if (maxFailures !== undefined) args.push("--max-failures=" + maxFailures);
  if (values.grep !== undefined) args.push("--grep=" + values.grep);
  if (values.grep !== undefined || maxFailures !== undefined)
    console.log("Debug run (not full verification)");
  const result = run(process.execPath, args);
  console.log(
    "Web verification: " + (result ? "FAIL" : "PASS") + " (" + elapsed(started) + " total)",
  );
  return result;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
