import { promises as fs } from "node:fs";
import type { LibraryEntry } from "@archie/editor/authority";

import { filePathKey } from "./files";

const newestFirst = (entries: LibraryEntry[]) =>
  [...entries].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
async function read(file: string): Promise<LibraryEntry[]> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  // A power-loss zero-length or corrupt file is tolerated as empty and
  // repaired on the next write (plan R3, Review Focus 5).
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is LibraryEntry =>
        !!e &&
        typeof e === "object" &&
        typeof (e as LibraryEntry).path === "string" &&
        typeof (e as LibraryEntry).name === "string" &&
        typeof (e as LibraryEntry).savedAt === "string",
    );
  } catch {
    return [];
  }
}
// The only non-publish write in the app: tmp-file plus rename, no fsync.
async function write(file: string, entries: LibraryEntry[]) {
  await fs.writeFile(file + ".tmp", JSON.stringify(entries));
  await fs.rename(file + ".tmp", file);
}
export type LibraryStore = {
  list(): Promise<LibraryEntry[]>;
  remember(path: string, name: string): Promise<LibraryEntry[]>;
  forget(path: string): Promise<LibraryEntry[]>;
};
export function createLibraryStore(file: string): LibraryStore {
  // Serialised read-modify-write chain so concurrent IPC handlers cannot
  // interleave; a failing mutation never wedges the queue.
  let chain: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(run: () => Promise<T>) => {
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  };
  return {
    list: () => enqueue(async () => newestFirst(await read(file))),
    remember: (path: string, name: string) =>
      enqueue(async () => {
        const entries = await read(file);
        const k = filePathKey(path);
        const entry: LibraryEntry = { path, name, savedAt: new Date().toISOString() };
        const next = [entry, ...entries.filter((e) => filePathKey(e.path) !== k)];
        await write(file, next);
        return newestFirst(next);
      }),
    forget: (path: string) =>
      enqueue(async () => {
        const entries = await read(file);
        const k = filePathKey(path);
        const kept = entries.filter((e) => filePathKey(e.path) !== k);
        // Forget never touches the model file, only the library record.
        if (kept.length !== entries.length) await write(file, kept);
        return newestFirst(kept);
      }),
  };
}
