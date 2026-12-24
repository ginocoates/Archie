import type { Intent, Model, SuppliedTheme } from "@archie/model/context";

export const modelWriteVersion = 1;
export const maxHostedBody = 5 * 1024 * 1024;
export const maxForwardBody = 512 * 1024;
export const maxBatch = 32;
export type HostedSnapshot = { id: string; revision: number; model: Model };
export type HostedReceipt = { id: string; requestId: string; revision: number; afterHash: string };
export type RecordAction = { kind: "intent"; intent: Intent };
export type RestoreAction = {
  kind: "undo" | "redo";
  sourceReceipt: string;
  sourceAction?: number;
  model: Model;
};
export type ModelAction = RecordAction | RestoreAction;
export type CreationPayload = { version: 1; name: string; theme?: SuppliedTheme };
export type SavePayload = {
  version: 1;
  baseRevision: number;
  branchId: string;
  actions: ModelAction[];
};
export type Envelope<T> = { requestId: string; payloadHash: string; payload: T };
export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(value);
export const isSha = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
export const keysOnly = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

/** Encode the same JSON value in browser and server regardless of member order.
 * Limit nesting before model/schema traversal and never assign untrusted keys. */
export function canonicalJson(value: unknown, depth = 0): string {
  if (depth > 48) throw Error("The edit is too deeply nested.");
  if (Array.isArray(value))
    return "[" + value.map((item) => canonicalJson(item, depth + 1)).join(",") + "]";
  if (isRecord(value))
    return (
      "{" +
      Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key], depth + 1))
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}

export type SaveRecoveryOutcome = {
  kind: "saved" | "conflict";
  id: string;
  requestId: string;
  payloadHash: string;
  branchId: string;
  revision: number;
  afterHash?: string;
};
export type CopyPayload = {
  version: 1;
  sourceId: string | null;
  branchId: string;
  copiedThrough: number;
  destinationId: string;
  model: Model;
};
export type CopyOutcome = {
  kind: "copied" | "stopped" | "deleted";
  sourceId: string | null;
  branchId: string;
  copiedThrough: number;
  id: string;
  requestId: string;
  payloadHash: string;
  afterHash: string;
};
