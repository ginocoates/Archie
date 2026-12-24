import { extname, isAbsolute, resolve } from "node:path";
export function launchPath(argv: string[], cwd: string) {
  const value = argv
    .slice(1)
    .find(
      (v) => !v.startsWith("-") && [".yaml", ".yml", ".archie"].includes(extname(v).toLowerCase()),
    );
  return value ? (isAbsolute(value) ? value : resolve(cwd, value)) : undefined;
}
