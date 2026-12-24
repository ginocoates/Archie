import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promises as fs } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { MAX_BYTES } from "@archie/model/portable";

const digest = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");
const helper = () =>
  join(
    basename(__dirname) === "src" ? resolve(__dirname, "../dist") : __dirname,
    "archie-files" + (process.platform === "win32" ? ".exe" : ""),
  );
export const filePathKey = (path: string) =>
  process.platform === "linux" ? path : path.normalize("NFC").toLowerCase();
export type Fingerprint = { identity: string; digest: string };
export const sameFile = (a: Fingerprint | null, b: Fingerprint | null) =>
  a?.identity === b?.identity && a?.digest === b?.digest;
const isMissing = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";
export async function readBound(path: string, maximumBytes = MAX_BYTES) {
  const first = await fs.lstat(path, { bigint: true });
  if (!first.isFile() || first.size > BigInt(maximumBytes))
    throw Error(`Expected a local Archie file of at most ${maximumBytes / 1024 ** 2} MiB.`);
  const h = await fs.open(path, "r");
  try {
    const before = await h.stat({ bigint: true });
    if (before.dev !== first.dev || before.ino !== first.ino || before.size !== first.size)
      throw Error("File changed during open.");
    const bytes = Buffer.alloc(Number(before.size));
    let pos = 0;
    while (pos < bytes.length) {
      const n = await h.read(bytes, pos, bytes.length - pos, pos);
      if (!n.bytesRead) throw Error("File changed during read.");
      pos += n.bytesRead;
    }
    const end = await fs.lstat(path, { bigint: true });
    if (
      end.dev !== before.dev ||
      end.ino !== before.ino ||
      end.mtimeNs !== before.mtimeNs ||
      end.size !== before.size ||
      end.ctimeNs !== before.ctimeNs
    )
      throw Error("File changed during read.");
    return {
      bytes,
      fingerprint: { identity: String(end.dev) + ":" + String(end.ino), digest: digest(bytes) },
    };
  } finally {
    await h.close();
  }
}
export async function inspect(path: string, maximumBytes = MAX_BYTES): Promise<Fingerprint | null> {
  try {
    return (await readBound(path, maximumBytes)).fingerprint;
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
}
async function syncDirectory(path: string) {
  if (process.platform === "win32") return;
  const fd = await fs.open(path, "r");
  try {
    await fd.sync();
  } finally {
    await fd.close();
  }
}
type Install = () => Promise<void>;
async function locked<T>(
  folder: string,
  keys: string[],
  paths: string[],
  run: (install: Install) => Promise<T>,
): Promise<T> {
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  const locks = keys.map((key) => join(folder, digest(key) + ".lock"));
  const child = spawn(helper(), [...paths, locks[0], locks[1] ?? ""], {
    stdio: ["pipe", "pipe", "ignore"],
  });
  child.stdin.on("error", () => {
    /* write callbacks and child exit carry the failure */
  });
  const finish = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(Error("File publisher stopped.")),
    );
  });
  void finish.catch(() => {});
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const replies = lines[Symbol.asyncIterator]();
  async function receive() {
    const result = await Promise.race([
      replies.next(),
      finish.then(() => {
        throw Error("File publisher stopped.");
      }),
    ]);
    if (result.done) throw Error("File publisher stopped.");
    return result.value;
  }
  try {
    if ((await receive()) !== "locked") throw Error("File lock unavailable.");
    return await run(async () => {
      await new Promise<void>((ok, bad) => child.stdin.write("P", (e) => (e ? bad(e) : ok())));
      const outcome = await receive();
      if (outcome === "collision")
        throw Object.assign(Error("File already exists."), { code: "EEXIST" });
      if (outcome !== "installed") throw Error("Native publication failed.");
    });
  } finally {
    child.stdin.end();
    lines.close();
    await finish.catch(() => {});
  }
}
export type Checkpoint =
  "stage" | "write" | "flush" | "before" | "installed" | "verified" | "synced";
export type SaveRequest = {
  target: string;
  bytes: string | Uint8Array;
  maximumBytes?: number;
  baseline: Fingerprint | null;
  locks: string;
  current: () => boolean;
  onCommit: () => void;
  beforeInstall?: () => Promise<void>;
  checkpoint?: (point: Checkpoint) => Promise<void>;
};
/** Revalidate a reviewed disk version and adopt it while both native locks are held. */
export async function adoptBound<T>(
  path: string,
  locks: string,
  expected: Fingerprint,
  adopt: (bytes: Uint8Array, fingerprint: Fingerprint) => T,
) {
  return locked(
    locks,
    ["path:" + filePathKey(path), "identity:" + expected.identity],
    ["read", path, "", ""],
    async () => {
      const current = await readBound(path);
      if (!sameFile(current.fingerprint, expected))
        throw new ChangedBoundFile(
          "The file changed again before loading. Review it and try again.",
        );
      return adopt(current.bytes, current.fingerprint);
    },
  );
}

export class ChangedBoundFile extends Error {
  constructor(
    message = "The selected file already exists or has changed. Choose another location.",
  ) {
    super(message);
  }
}

export class SaveCancelled extends Error {
  constructor() {
    super("This save was cancelled.");
  }
}
export class UncertainSave extends Error {
  constructor(
    public target: string,
    public recovery: string,
    public installed: Fingerprint,
    public prior: Fingerprint | null,
    public stage: string,
    public backup: string,
    public maximumBytes = MAX_BYTES,
  ) {
    super("Could not verify the save. Your drawing is still open. Recovery files: " + recovery);
  }
}
// The two OS exchange APIs retain the actual displaced bytes at different names.
export async function reconcile(err: UncertainSave): Promise<Fingerprint> {
  const installed = await inspect(err.target, err.maximumBytes);
  if (!installed || !sameFile(installed, err.installed)) throw err;
  if (err.prior && !sameFile(await inspect(err.backup, err.maximumBytes), err.prior)) throw err;
  await syncDirectory(err.recovery);
  await syncDirectory(dirname(err.target));
  if (
    !sameFile(await inspect(err.target, err.maximumBytes), installed) ||
    (err.prior && !sameFile(await inspect(err.backup, err.maximumBytes), err.prior))
  )
    throw err;
  return installed;
}
export async function publish(job: SaveRequest): Promise<Fingerprint> {
  const maximumBytes = job.maximumBytes ?? MAX_BYTES;
  const parent = await fs.realpath(dirname(resolve(job.target)));
  const target = join(parent, basename(job.target));
  const pathKey = filePathKey(target);
  const recovery = join(parent, ".archie-save-" + randomUUID());
  const stage = join(recovery, "candidate.yaml");
  const backup = process.platform === "win32" ? join(recovery, "previous.yaml") : stage;
  const work = async (install: Install) => {
    if (!job.current()) throw new SaveCancelled();
    const actual = await inspect(target, maximumBytes);
    if (!sameFile(actual, job.baseline)) {
      if (job.baseline) throw new ChangedBoundFile();
      throw Error("The selected file already exists or has changed. Choose another location.");
    }
    await fs.mkdir(recovery, { mode: 0o700 });
    let entered = false;
    try {
      await job.checkpoint?.("stage");
      const fd = await fs.open(stage, "wx", 0o600);
      try {
        const data = Buffer.from(job.bytes);
        if (data.length > maximumBytes) throw Error("The drawing exceeds the file size limit.");
        const half = Math.floor(data.length / 2);
        await fd.writeFile(data.subarray(0, half));
        await job.checkpoint?.("write");
        await fd.writeFile(data.subarray(half));
        await job.checkpoint?.("flush");
        await fd.sync();
      } finally {
        await fd.close();
      }
      const candidate = await inspect(stage, maximumBytes);
      if (!candidate || candidate.digest !== digest(job.bytes))
        throw Error("Could not stage the whole drawing.");
      await syncDirectory(recovery);
      await job.checkpoint?.("before");
      await job.beforeInstall?.();
      if (!job.current()) throw new SaveCancelled();
      job.onCommit();
      entered = true;
      const uncertain = new UncertainSave(
        target,
        recovery,
        candidate,
        job.baseline,
        stage,
        backup,
        maximumBytes,
      );
      try {
        await install();
      } catch (e) {
        if (!job.baseline && (e as NodeJS.ErrnoException).code === "EEXIST") {
          entered = false;
          throw Error("Another file occupies this location.");
        }
        // A native error may be returned after a physical change. Preserve all variants.
        throw uncertain;
      }
      try {
        await job.checkpoint?.("installed");
        const verified = await reconcile(uncertain);
        await job.checkpoint?.("verified");
        await job.checkpoint?.("synced");
        // Restrict cleanup to private, identified files. Ambiguous outcomes retain recovery.
        await fs.unlink(job.baseline ? backup : stage).catch(() => {});
        await fs.rmdir(recovery).catch(() => {});
        return verified;
      } catch {
        throw uncertain;
      }
    } catch (e) {
      if (!entered) {
        await fs.unlink(stage).catch(() => {});
        await fs.rmdir(recovery).catch(() => {});
      }
      throw e;
    }
  };
  const keys = ["path:" + pathKey];
  if (job.baseline) keys.push("identity:" + job.baseline.identity);
  return locked(
    job.locks,
    keys,
    [job.baseline ? "replace" : "create", target, stage, backup],
    work,
  );
}
