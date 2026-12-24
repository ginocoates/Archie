import { applyIntent, type Model } from "@archie/model/context";
import { digestJson, hostedEnvelope, hostedPost } from "../model-client";
import {
  canonicalJson,
  isUuid,
  maxBatch,
  maxForwardBody,
  maxHostedBody,
  type CopyOutcome,
  type CopyPayload,
  type ModelAction,
  type SavePayload,
  type SaveRecoveryOutcome,
} from "../model-contract";
import type { Flight, FrozenCopy, Journal } from "./contract";
import { RecoveryFenceError } from "./journal";

const applySaveAction = (before: Model, action: ModelAction) =>
  action.kind === "intent" ? applyIntent(before, action.intent) : action.model;

export const applyPrefix = (model: Model, actions: ModelAction[]) =>
  actions.reduce(applySaveAction, model);

export function traceSaveActions(base: Model, actions: ModelAction[]) {
  let before = base;
  return actions.map((action) => {
    const after = applySaveAction(before, action);
    const change = { action, before, after };
    before = after;
    return change;
  });
}
export function sameFlight(before: Journal, flight: Flight) {
  return (
    before.flight?.envelope.requestId === flight.envelope.requestId &&
    before.flight.envelope.payloadHash === flight.envelope.payloadHash &&
    before.flight.count === flight.count &&
    (flight.first === undefined || flight.first === (before.acknowledged ?? 0) + 1) &&
    canonicalJson(before.actions.slice(0, flight.count)) ===
      canonicalJson(flight.envelope.payload.actions)
  );
}

/** Advance only the durably frozen head of the journal; leave newer local edits in order. */
export function settleSaveFlight(
  before: Journal,
  flight: Flight,
  result: { kind: "saved"; revision: number; model: Model } | { kind: "conflict" },
): Partial<Journal> {
  const { payload } = flight.envelope;
  if (
    !sameFlight(before, flight) ||
    before.baseRevision !== payload.baseRevision ||
    flight.count < 1 ||
    flight.count !== payload.actions.length
  )
    throw new RecoveryFenceError();
  if (result.kind === "conflict") return { conflict: true, flight: null };
  if (result.revision !== before.baseRevision + flight.count) throw new RecoveryFenceError();

  const actions = before.actions.slice(flight.count);
  return {
    baseRevision: result.revision,
    acknowledged: (before.acknowledged ?? 0) + flight.count,
    base: result.model,
    working: actions.length ? before.working : result.model,
    actions,
    flight: null,
  };
}

export async function planPrefix(before: Journal, branchId: string): Promise<Flight> {
  const restore = before.actions[0]?.kind !== "intent";
  const nextRestore = before.actions.findIndex(({ kind }) => kind !== "intent");
  let actions = before.actions.slice(
    0,
    restore ? 1 : nextRestore < 0 ? maxBatch : Math.min(maxBatch, nextRestore),
  );
  const limit = restore ? maxHostedBody : maxForwardBody;
  const prefix = (list: ModelAction[]): SavePayload => ({
    version: 1,
    baseRevision: before.baseRevision,
    branchId,
    actions: list,
  });
  // Leave headroom for both the envelope and the fresh outer recovery grant.
  while (
    actions.length &&
    new TextEncoder().encode(canonicalJson(prefix(actions))).length > limit - 512
  )
    actions = actions.slice(0, -1);
  if (!actions.length)
    throw Error("This edit is too large to reconnect. Export or save a recovered copy.");
  return {
    envelope: await hostedEnvelope(prefix(actions)),
    count: actions.length,
    first: (before.acknowledged ?? 0) + 1,
    afterHash: await digestJson(applyPrefix(before.base, actions)),
  };
}

export async function recoverPrefix(
  modelId: string,
  csrf: string,
  flight: Flight,
  expected: Model,
  beforeDispatch: () => Promise<void>,
) {
  const url = "/api/models/" + modelId;
  const { branchId: grant } = await hostedPost<{ branchId: string }>(url + "/branch", csrf);
  if (!isUuid(grant)) throw Error("The recovery authorization could not be confirmed.");
  await beforeDispatch();
  const response = await hostedPost<SaveRecoveryOutcome>(
    url + "/recover",
    csrf,
    { grant, request: flight.envelope },
    false,
    false,
  );
  const { requestId, payloadHash, payload } = flight.envelope;
  if (
    response?.id !== modelId ||
    response.requestId !== requestId ||
    response.payloadHash !== payloadHash ||
    response.branchId !== payload.branchId ||
    !Number.isSafeInteger(response.revision) ||
    response.revision < 0 ||
    (response.kind !== "saved" && response.kind !== "conflict")
  )
    throw Error("The save result did not match this edit. Retry to check the same request.");
  if (
    response.kind === "saved" &&
    (response.revision !== payload.baseRevision + flight.count ||
      response.afterHash !== (flight.afterHash ?? (await digestJson(expected))))
  )
    throw Error("The save result did not match this edit. Retry to check the same request.");
  return response;
}

export async function planCopy(before: Journal, name: string): Promise<FrozenCopy> {
  const model = { ...before.working, name };
  const payload: CopyPayload = {
    version: 1,
    sourceId: before.localOnly ? null : before.modelId,
    branchId: before.id,
    copiedThrough: before.sequence,
    destinationId: crypto.randomUUID(),
    model,
  };
  return { envelope: await hostedEnvelope(payload), afterHash: await digestJson(model) };
}
export async function recoverCopy(csrf: string, copy: FrozenCopy) {
  const response = await hostedPost<CopyOutcome>(
    "/api/models/recovered-copy",
    csrf,
    copy.envelope,
    false,
    false,
  );
  const { requestId, payloadHash, payload } = copy.envelope;
  if (
    response?.requestId !== requestId ||
    response.payloadHash !== payloadHash ||
    response.id !== payload.destinationId ||
    response.branchId !== payload.branchId ||
    response.sourceId !== payload.sourceId ||
    response.copiedThrough !== payload.copiedThrough ||
    response.afterHash !== copy.afterHash ||
    !["copied", "deleted", "stopped"].includes(response.kind)
  )
    throw Error("The copy result did not match this drawing. Retry to check the same request.");
  return response;
}
