import { createHash } from "node:crypto";
import { encodeModel } from "@archie/model/portable";
import { suppliedTheme, validateModel } from "@archie/model/schema";
import {
  canonicalJson,
  isRecord,
  isSha,
  isUuid,
  keysOnly,
  maxBatch,
  maxForwardBody,
  maxHostedBody,
  type CreationPayload,
  type CopyPayload,
  type Envelope,
  type ModelAction,
  type SavePayload,
} from "./model-contract";

export class ModelFault extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 413 | 503,
    message: string,
  ) {
    super(message);
  }
}
const invalid = () => new ModelFault(400, "The model request is invalid.");
export const unavailable = () => new ModelFault(404, "That model is not available.");
export const invalidEdit = () =>
  new ModelFault(400, "No edits saved. One or more actions are invalid.");
export function payloadHash(payload: unknown) {
  return createHash("sha256").update(canonicalJson(payload)).digest("hex");
}
export async function readModelBody(request: Request, limit = maxHostedBody) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw invalid();
  const reader = request.body?.getReader();
  if (!reader) throw invalid();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new ModelFault(413, "The model request is too large.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      throw invalid();
    }
    return { parsed, size };
  } finally {
    reader.releaseLock();
  }
}
function envelope(value: unknown): Envelope<Record<string, unknown>> {
  if (
    !isRecord(value) ||
    !keysOnly(value, ["requestId", "payloadHash", "payload"]) ||
    !isUuid(value.requestId) ||
    !isSha(value.payloadHash) ||
    !isRecord(value.payload) ||
    value.payload.version !== 1
  )
    throw invalid();
  let digest: string;
  try {
    digest = payloadHash(value.payload);
  } catch {
    throw invalid();
  }
  if (digest !== value.payloadHash) throw invalid();
  return { requestId: value.requestId, payloadHash: digest, payload: value.payload };
}

export function parseCreate(value: unknown): Envelope<CreationPayload> {
  const { requestId, payloadHash, payload } = envelope(value);
  if (
    !keysOnly(payload, ["version", "name", "theme"]) ||
    typeof payload.name !== "string" ||
    !payload.name.trim() ||
    payload.name.length > 140 ||
    /[\u0000-\u001f\u007f]/u.test(payload.name)
  )
    throw invalid();
  const theme = suppliedTheme.safeParse(payload.theme);
  if (payload.theme !== undefined && !theme.success) throw invalid();
  return {
    requestId,
    payloadHash,
    payload: {
      version: 1,
      name: payload.name.trim(),
      ...(theme.success ? { theme: theme.data } : {}),
    },
  };
}
export function parseSave(value: unknown, size: number): Envelope<SavePayload> {
  const { requestId, payloadHash, payload } = envelope(value);
  const { baseRevision, branchId, actions } = payload;
  if (
    !keysOnly(payload, ["version", "baseRevision", "branchId", "actions"]) ||
    typeof baseRevision !== "number" ||
    !Number.isSafeInteger(baseRevision) ||
    baseRevision < 0 ||
    !isUuid(branchId) ||
    !Array.isArray(actions) ||
    !actions.length ||
    actions.length > maxBatch
  )
    throw invalid();
  for (const item of actions) {
    if (!isRecord(item)) throw invalid();
    if (item.kind === "intent") {
      if (!keysOnly(item, ["kind", "intent"]) || !isRecord(item.intent)) throw invalid();
    } else if (item.kind === "undo" || item.kind === "redo") {
      if (
        actions.length !== 1 ||
        !keysOnly(item, ["kind", "sourceReceipt", "sourceAction", "model"]) ||
        !isUuid(item.sourceReceipt) ||
        (item.sourceAction !== undefined &&
          (typeof item.sourceAction !== "number" ||
            !Number.isSafeInteger(item.sourceAction) ||
            item.sourceAction < 0 ||
            item.sourceAction >= maxBatch)) ||
        !isRecord(item.model)
      )
        throw invalid();
    } else throw invalid();
  }
  if (actions[0].kind === "intent" && size > maxForwardBody)
    throw new ModelFault(413, "The edit batch is too large.");
  // Intents and restored models are passed to the authoritative model validators
  // inside the writer transaction; these checks only admit an envelope shape.
  return {
    requestId,
    payloadHash,
    payload: {
      version: 1,
      baseRevision,
      branchId,
      actions: actions as ModelAction[],
    },
  };
}

export function parseRecovery(value: unknown, size: number) {
  if (!isRecord(value) || !keysOnly(value, ["grant", "request"]) || !isUuid(value.grant))
    throw invalid();
  return { grant: value.grant, request: parseSave(value.request, size) };
}

export function parseCopy(value: unknown): Envelope<CopyPayload> {
  const { requestId, payloadHash: hash, payload } = envelope(value);
  const { sourceId, branchId, copiedThrough, destinationId } = payload;
  if (
    !keysOnly(payload, [
      "version",
      "sourceId",
      "branchId",
      "copiedThrough",
      "destinationId",
      "model",
    ]) ||
    (sourceId !== null && !isUuid(sourceId)) ||
    !isUuid(branchId) ||
    !isUuid(destinationId) ||
    destinationId === sourceId ||
    typeof copiedThrough !== "number" ||
    !Number.isSafeInteger(copiedThrough) ||
    copiedThrough < 0
  )
    throw invalid();
  try {
    const model = validateModel(payload.model);
    encodeModel(model);
    const parsed: CopyPayload = {
      version: 1,
      sourceId,
      branchId,
      copiedThrough,
      destinationId,
      model,
    };
    if (payloadHash(parsed) !== hash) throw invalid();
    return { requestId, payloadHash: hash, payload: parsed };
  } catch {
    throw invalid();
  }
}
