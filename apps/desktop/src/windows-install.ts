import { execFileSync } from "node:child_process";
import { resolve, dirname } from "node:path";
// Squirrel installs an unversioned executable stub next to its version directories.
export function handleWindowsInstall(args: string[], executable: string) {
  if (process.platform !== "win32") return false;
  const event = args[1];
  if (
    ![
      "--squirrel-install",
      "--squirrel-updated",
      "--squirrel-uninstall",
      "--squirrel-obsolete",
    ].includes(event)
  )
    return false;
  const root = "HKCU\\Software\\Classes",
    id = "Archie.Model";
  const registry = (...args: string[]) =>
    execFileSync("reg.exe", args, { windowsHide: true, stdio: "ignore" });
  if (event === "--squirrel-install" || event === "--squirrel-updated") {
    const app = resolve(dirname(executable), "..", "Archie.exe");
    registry("add", root + "\\" + id, "/ve", "/d", "Archie model", "/f");
    registry(
      "add",
      root + "\\" + id + "\\shell\\open\\command",
      "/ve",
      "/d",
      '"' + app + '" "%1"',
      "/f",
    );
    for (const extension of [".yaml", ".yml", ".archie"])
      registry(
        "add",
        root + "\\" + extension + "\\OpenWithProgids",
        "/v",
        id,
        "/t",
        "REG_NONE",
        "/f",
      );
  } else if (event === "--squirrel-uninstall") {
    for (const extension of [".yaml", ".yml", ".archie"]) {
      try {
        registry("delete", root + "\\" + extension + "\\OpenWithProgids", "/v", id, "/f");
      } catch {}
    }
    try {
      registry("delete", root + "\\" + id, "/f");
    } catch {}
  }
  return true;
}
