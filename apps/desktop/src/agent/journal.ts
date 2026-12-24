import { createHash } from "node:crypto";

const idPattern = /^[a-zA-Z0-9._:-]{1,96}$/u;
function canonical(value: unknown, depth = 0): string {
  if (depth > 32) throw Error("The mutation arguments are too deeply nested.");
  if (Array.isArray(value))
    return "[" + value.map((item) => canonical(item, depth + 1)).join(",") + "]";
  if (value && typeof value === "object") {
    const data = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(data)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonical(data[key], depth + 1))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value) ?? "null";
}

export function mutationInput(name: string, raw: unknown, rpcId: number | string) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Expected mutation arguments.");
  const { requestId, inspectionId, ...args } = raw as Record<string, unknown>;
  if (requestId !== undefined && (typeof requestId !== "string" || !idPattern.test(requestId)))
    throw Error("Use a request ID of 1 to 96 letters, digits or separators.");
  // A fallback RPC identifier is not in the application's explicit-ID namespace.
  const key = requestId === undefined ? "rpc:" + JSON.stringify(rpcId) : "app:" + requestId;
  const digest = createHash("sha256")
    .update(canonical([name, inspectionId ?? null, args]))
    .digest("hex");
  return { key, digest, inspectionId, args };
}

type Entry<T> = { digest: string; result: Promise<T> };

/** Bound per live grant. Never evict a refusal while its envelope could become valid again. */
export class MutationJournal<T> {
  private readonly entries = new Map<string, Entry<T>>();
  constructor(private readonly maximum = 2048) {}

  reserve(key: string, digest: string, run: () => Promise<T>) {
    const old = this.entries.get(key);
    if (old) {
      if (old.digest !== digest)
        throw Error("This request ID already identifies a different mutation.");
      return { replay: true, result: old.result };
    }
    if (this.entries.size >= this.maximum)
      throw Error("This agent reached its editing limit. Reconnect and inspect the model again.");
    // Store the promise before running any authority call; this also serializes
    // identical concurrent submissions onto the same in-flight receipt.
    const result = Promise.resolve().then(run);
    this.entries.set(key, { digest, result });
    return { replay: false, result };
  }
}
