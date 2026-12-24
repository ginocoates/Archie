import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const manifestPath = require.resolve("@electron-forge/cli/package.json");
const entry = resolve(manifestPath, "..", require(manifestPath).bin["electron-forge"]);
// Invoke Forge through Node so packaging doesn't depend on a bin shim's executable bit.
const result = spawnSync(process.execPath, [entry, "make", ...process.argv.slice(2)], {
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
