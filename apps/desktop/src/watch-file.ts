import { watch } from "node:fs";
import { basename, dirname } from "node:path";
import { filePathKey } from "./files";

/** A parent-directory watch stays attached when the target inode is replaced. */
export function watchBoundFile(path: string, changed: () => void) {
  const filename = filePathKey(basename(path));
  const watcher = watch(dirname(path), { persistent: false }, (_event, name) => {
    if (name && filePathKey(name) !== filename) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(changed, 90);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    watcher.close();
    if (timer) clearTimeout(timer);
  };
  watcher.once("error", stop);
  return stop;
}
