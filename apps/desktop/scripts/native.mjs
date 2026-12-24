import { mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(desktop, "dist");
mkdirSync(output, { recursive: true });
const windows = process.platform === "win32";
const target = resolve(output, windows ? "archie-files.exe" : "archie-files");
const source = resolve(desktop, "native/file-publication/publication.c");
const args = windows
  ? ["/nologo", "/W4", "/O2", source, "/Fe:" + target]
  : ["-std=c11", "-Wall", "-Wextra", "-Werror", "-O2", source, "-o", target];
const result = spawnSync(windows ? "cl" : process.env.CC || "cc", args, {
  stdio: "inherit",
  cwd: output,
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
