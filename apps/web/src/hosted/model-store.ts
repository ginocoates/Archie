import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { applyIntent, newModel, type Model } from "@archie/model/context";
import { encodeModel } from "@archie/model/portable";
import { validateModel } from "@archie/model/schema";
import { hostedDb, sameSecret, sessionTokenHash, validSecret, viewerBinding } from "./accounts";
import type {
  CopyOutcome,
  CopyPayload,
  CreationPayload,
  Envelope,
  HostedReceipt,
  SavePayload,
  SaveRecoveryOutcome,
} from "./model-contract";
import { invalidEdit, ModelFault, payloadHash, unavailable } from "./model-input";

const createScope = "00000000-0000-0000-0000-000000000000";
export type ModelRow = { id: string; revision: string; snapshot: Model };
type ReceiptRow = {
  model_id: string;
  request_id: string;
  revision: string;
  payload_hash: string;
  branch_id: string | null;
  before_hash: string | null;
  after_hash: string;
  action_hashes?: { before: string; after: string }[] | null;
};
export type HostedWriteAuth = { hash: string; csrf: string };
type Owner = { owner_id: string; csrf_token: string };

export async function readHostedModel(token: string | undefined, id: string) {
  if (!validSecret(token)) return null;
  const { rows } = await hostedDb().query<ModelRow & { csrf_token: string; owner_id: string }>(
    `SELECT m.id,m.revision,m.snapshot,s.csrf_token,s.owner_id
     FROM archie_hosted_models m JOIN archie_web_sessions s ON s.owner_id=m.owner_id
     WHERE m.id=$1 AND s.token_hash=$2 AND s.expires_at>clock_timestamp()`,
    [id, sessionTokenHash(token)],
  );
  const row = rows[0];
  return row
    ? {
        id: row.id,
        revision: Number(row.revision),
        model: validateModel(row.snapshot),
        csrf: row.csrf_token,
        viewer: viewerBinding(token, row.owner_id),
      }
    : null;
}

export async function hostedTransaction<T>(work: (client: PoolClient) => Promise<T>) {
  const db = await hostedDb().connect();
  try {
    await db.query("BEGIN");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (cause) {
    await db.query("ROLLBACK");
    throw cause;
  } finally {
    db.release();
  }
}

export async function hostedOwner(db: PoolClient, auth: HostedWriteAuth, lock: boolean) {
  const { rows } = await db.query<Owner>(
    `SELECT owner_id,csrf_token FROM archie_web_sessions
     WHERE token_hash=$1 AND expires_at>clock_timestamp()` + (lock ? " FOR SHARE" : ""),
    [auth.hash],
  );
  if (!rows[0]) throw unavailable();
  if (!sameSecret(auth.csrf, rows[0].csrf_token)) throw new ModelFault(403, "Not allowed.");
  return rows[0].owner_id;
}
export async function lockHostedModel(db: PoolClient, id: string, ownerId: string) {
  const { rows } = await db.query<ModelRow>(
    "SELECT id,revision,snapshot FROM archie_hosted_models WHERE id=$1 AND owner_id=$2 FOR UPDATE",
    [id, ownerId],
  );
  return rows[0] ?? null;
}
async function ownedModel(db: PoolClient, id: string, ownerId: string) {
  const model = await lockHostedModel(db, id, ownerId);
  if (!model) throw unavailable();
  return model;
}
const receiptFrom = (row: ReceiptRow): HostedReceipt => ({
  id: row.model_id,
  requestId: row.request_id,
  revision: Number(row.revision),
  afterHash: row.after_hash,
});
async function findReceipt(
  db: PoolClient,
  ownerId: string,
  operation: "create" | "save",
  scope: string,
  requestId: string,
) {
  const { rows } = await db.query<ReceiptRow>(
    `SELECT model_id,request_id,revision,payload_hash,branch_id,before_hash,after_hash,action_hashes
     FROM archie_model_receipts WHERE owner_id=$1 AND operation=$2 AND scope_id=$3 AND request_id=$4`,
    [ownerId, operation, scope, requestId],
  );
  return rows[0];
}
const replay = (row: ReceiptRow, digest: string) => {
  if (row.payload_hash !== digest)
    throw new ModelFault(409, "This request ID was already used for different changes.");
  return receiptFrom(row);
};
/** Shared by creation and future copied-destination replay. A receipt
 * never mints or reveals an absent destination. */
export async function replayHostedDestination(
  db: PoolClient,
  auth: HostedWriteAuth,
  ownerId: string,
  old: ReceiptRow,
  digest: string,
) {
  await ownedModel(db, old.model_id, ownerId);
  if ((await hostedOwner(db, auth, true)) !== ownerId) throw unavailable();
  return replay(old, digest);
}

async function recordReceipt(
  db: PoolClient,
  ownerId: string,
  operation: "create" | "save",
  scope: string,
  row: ReceiptRow,
) {
  await db.query(
    `INSERT INTO archie_model_receipts
     (owner_id,operation,scope_id,request_id,payload_hash,model_id,revision,branch_id,before_hash,after_hash,action_hashes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      ownerId,
      operation,
      scope,
      row.request_id,
      row.payload_hash,
      row.model_id,
      row.revision,
      row.branch_id,
      row.before_hash,
      row.after_hash,
      row.action_hashes ? JSON.stringify(row.action_hashes) : null,
    ],
  );
  return receiptFrom(row);
}

export function createHostedModel(auth: HostedWriteAuth, envelope: Envelope<CreationPayload>) {
  return hostedTransaction(async (db) => {
    const ownerId = await hostedOwner(db, auth, false);
    // Lock in the same order as account rotation (owner, then login session).
    await db.query("SELECT id FROM archie_owners WHERE id=$1 FOR UPDATE", [ownerId]);
    const old = await findReceipt(db, ownerId, "create", createScope, envelope.requestId);
    if (old) return replayHostedDestination(db, auth, ownerId, old, envelope.payloadHash);
    if ((await hostedOwner(db, auth, true)) !== ownerId) throw unavailable();
    const model = newModel(envelope.payload.name, envelope.payload.theme);
    const id = randomUUID();
    await db.query(
      "INSERT INTO archie_hosted_models (id,owner_id,name,snapshot) VALUES ($1,$2,$3,$4)",
      [id, ownerId, model.name, JSON.stringify(model)],
    );
    return recordReceipt(db, ownerId, "create", createScope, {
      model_id: id,
      request_id: envelope.requestId,
      payload_hash: envelope.payloadHash,
      revision: "0",
      branch_id: null,
      before_hash: null,
      after_hash: payloadHash(model),
    });
  });
}

export function openHostedBranch(auth: HostedWriteAuth, id: string) {
  return hostedTransaction(async (db) => {
    const ownerId = await hostedOwner(db, auth, false);
    await ownedModel(db, id, ownerId);
    if ((await hostedOwner(db, auth, true)) !== ownerId) throw unavailable();
    const branchId = randomUUID();
    await db.query(
      "INSERT INTO archie_editor_branches (id,session_hash,model_id) VALUES ($1,$2,$3)",
      [branchId, auth.hash, id],
    );
    return { branchId };
  });
}

export function saveHostedModel(
  auth: HostedWriteAuth,
  id: string,
  envelope: Envelope<SavePayload>,
) {
  return storeSave(auth, id, envelope).then((result) => {
    if (result.kind !== "saved" || !result.afterHash)
      throw new ModelFault(409, "Revision conflict. Reopen the model to get the saved drawing.");
    return {
      id: result.id,
      requestId: result.requestId,
      revision: result.revision,
      afterHash: result.afterHash,
    };
  });
}

export const recoverHostedSave = (
  auth: HostedWriteAuth,
  id: string,
  envelope: Envelope<SavePayload>,
  grant: string,
) => storeSave(auth, id, envelope, grant);

function storeSave(
  auth: HostedWriteAuth,
  id: string,
  envelope: Envelope<SavePayload>,
  grant?: string,
) {
  return hostedTransaction<SaveRecoveryOutcome>(async (db) => {
    const ownerId = await hostedOwner(db, auth, false);
    const row = await ownedModel(db, id, ownerId);
    if ((await hostedOwner(db, auth, true)) !== ownerId) throw unavailable();
    const { branchId, baseRevision, actions } = envelope.payload;
    const identity = {
      id,
      requestId: envelope.requestId,
      payloadHash: envelope.payloadHash,
      branchId,
    };
    const admitsBranch = async (branch: string) =>
      (
        await db.query(
          "SELECT id FROM archie_editor_branches WHERE id=$1 AND model_id=$2 AND session_hash=$3",
          [branch, id, auth.hash],
        )
      ).rowCount === 1;
    if (grant && !(await admitsBranch(grant))) throw unavailable();
    const old = await findReceipt(db, ownerId, "save", id, envelope.requestId);
    if (old) return { ...identity, ...replay(old, envelope.payloadHash), kind: "saved" };
    const { rows: stops } = await db.query<{
      payload_hash: string;
      branch_id: string;
      observed_revision: string;
    }>(
      "SELECT payload_hash,branch_id,observed_revision FROM archie_recovery_save_stops WHERE owner_id=$1 AND model_id=$2 AND request_id=$3",
      [ownerId, id, envelope.requestId],
    );
    if (stops[0]) {
      if (stops[0].payload_hash !== envelope.payloadHash || stops[0].branch_id !== branchId)
        throw new ModelFault(409, "This request ID was already used for different changes.");
      return { ...identity, kind: "conflict", revision: Number(stops[0].observed_revision) };
    }
    if (!grant && !(await admitsBranch(branchId)))
      throw new ModelFault(409, "This editor has expired. Reopen the model.");
    const revision = Number(row.revision);
    if (revision !== baseRevision || (grant && actions[0].kind !== "intent")) {
      if (!grant)
        throw new ModelFault(409, "Revision conflict. Reopen the model to get the saved drawing.");
      await db.query(
        "INSERT INTO archie_recovery_save_stops (owner_id,model_id,request_id,payload_hash,branch_id,observed_revision) VALUES ($1,$2,$3,$4,$5,$6)",
        [ownerId, id, envelope.requestId, envelope.payloadHash, branchId, revision],
      );
      return { ...identity, kind: "conflict", revision };
    }
    const original = validateModel(row.snapshot);
    let model = original;
    const first = actions[0];
    let beforeHash: string | null = null;
    const actionHashes = actions.length > 1 ? ([] as { before: string; after: string }[]) : null;
    let afterHash: string;
    if (first.kind === "intent") {
      try {
        let preceding = payloadHash(original);
        if (!actionHashes) beforeHash = preceding;
        for (const action of actions) {
          if (action.kind !== "intent") throw invalidEdit();
          model = applyIntent(model, action.intent);
          const after = payloadHash(model);
          actionHashes?.push({ before: preceding, after });
          preceding = after;
        }
        afterHash = preceding;
      } catch {
        throw invalidEdit();
      }
    } else {
      const source = await findReceipt(db, ownerId, "save", id, first.sourceReceipt);
      if (!source || source.branch_id !== branchId) throw invalidEdit();
      const pair =
        first.sourceAction === undefined
          ? { before: source.before_hash, after: source.after_hash }
          : source.action_hashes?.[first.sourceAction];
      if (!pair?.before || !pair.after) throw invalidEdit();
      const wanted = first.kind === "undo" ? pair.before : pair.after;
      const complement = first.kind === "undo" ? pair.after : pair.before;
      try {
        model = validateModel(first.model);
        afterHash = payloadHash(model);
        if (afterHash !== wanted || payloadHash(original) !== complement) throw invalidEdit();
      } catch {
        throw invalidEdit();
      }
    }
    try {
      encodeModel(model);
    } catch {
      throw invalidEdit();
    }
    const next = revision + actions.length;
    if (!Number.isSafeInteger(next)) throw invalidEdit();
    if ((await hostedOwner(db, auth, true)) !== ownerId) throw unavailable();
    const saved = await db.query(
      `UPDATE archie_hosted_models SET revision=$1,snapshot=$2,name=$3
       WHERE id=$4 AND owner_id=$5 AND revision=$6`,
      [next, JSON.stringify(model), model.name, id, ownerId, revision],
    );
    if (saved.rowCount !== 1) throw new ModelFault(409, "Revision conflict. Reopen the model.");
    const receipt = await recordReceipt(db, ownerId, "save", id, {
      model_id: id,
      request_id: envelope.requestId,
      payload_hash: envelope.payloadHash,
      revision: String(next),
      branch_id: branchId,
      before_hash: beforeHash,
      after_hash: afterHash,
      action_hashes: actionHashes,
    });
    return { ...identity, ...receipt, kind: "saved" };
  });
}

type CopyRow = {
  payload_hash: string;
  source_id: string | null;
  branch_id: string;
  copied_through: string;
  destination_id: string;
  after_hash: string;
  outcome: "created" | "stopped";
};

export function copyHostedRecovery(auth: HostedWriteAuth, envelope: Envelope<CopyPayload>) {
  return hostedTransaction<CopyOutcome>(async (db) => {
    const ownerId = await hostedOwner(db, auth, false);
    const { requestId, payloadHash: digest, payload } = envelope;
    const { sourceId, branchId, copiedThrough, destinationId, model } = payload;
    // Separate the request and destination locks from the owner row. A replay
    // can wait for an ordinary writer on the destination while that writer
    // records a receipt referencing the same account.
    const lock = (key: string) =>
      db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [key]);
    await lock("archie-copy-request:" + ownerId + ":" + requestId);
    await lock("archie-copy-destination:" + destinationId);
    const { rows: outcomes } = await db.query<CopyRow>(
      "SELECT payload_hash,source_id,branch_id,copied_through,destination_id,after_hash,outcome FROM archie_recovery_copy_outcomes WHERE owner_id=$1 AND request_id=$2",
      [ownerId, requestId],
    );
    const old = outcomes[0];
    // Destination -> session order matches existing hosted save/deletion.
    const present =
      old?.outcome === "created" ? await lockHostedModel(db, old.destination_id, ownerId) : null;
    if ((await hostedOwner(db, auth, true)) !== ownerId) throw unavailable();
    const identity = {
      sourceId,
      branchId,
      copiedThrough,
      id: destinationId,
      requestId,
      payloadHash: digest,
      afterHash: payloadHash(model),
    };
    if (old) {
      if (
        old.payload_hash !== digest ||
        old.source_id !== sourceId ||
        old.branch_id !== branchId ||
        Number(old.copied_through) !== copiedThrough ||
        old.destination_id !== destinationId ||
        old.after_hash !== identity.afterHash
      )
        throw new ModelFault(409, "This request ID was already used for a different copy.");
      return {
        ...identity,
        kind: old.outcome === "stopped" ? "stopped" : present ? "copied" : "deleted",
      };
    }
    const reserved = await db.query(
      `SELECT 1 FROM archie_recovery_copy_outcomes WHERE destination_id=$1 AND outcome='created'
       UNION ALL SELECT 1 FROM archie_model_receipts WHERE model_id=$1 AND operation='create' LIMIT 1`,
      [destinationId],
    );
    let created = false;
    if (!reserved.rowCount) {
      const inserted = await db.query(
        "INSERT INTO archie_hosted_models (id,owner_id,name,snapshot) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING",
        [destinationId, ownerId, model.name, JSON.stringify(model)],
      );
      created = inserted.rowCount === 1;
    }
    await db.query(
      `INSERT INTO archie_recovery_copy_outcomes
       (owner_id,request_id,payload_hash,source_id,branch_id,copied_through,destination_id,after_hash,outcome)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        ownerId,
        requestId,
        digest,
        sourceId,
        branchId,
        copiedThrough,
        destinationId,
        identity.afterHash,
        created ? "created" : "stopped",
      ],
    );
    return { ...identity, kind: created ? "copied" : "stopped" };
  });
}
