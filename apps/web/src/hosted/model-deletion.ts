import type { PoolClient } from "pg";
import { validateModel } from "@archie/model/schema";
import { newSecret, sessionTokenHash, validSecret } from "./accounts";
import { isRecord, isSha, keysOnly } from "./model-contract";
import { ModelFault, payloadHash, unavailable } from "./model-input";
import {
  hostedOwner,
  hostedTransaction,
  lockHostedModel,
  type HostedWriteAuth,
  type ModelRow,
} from "./model-store";
import type { HostedDeletionAction, HostedDeletionResult } from "./deletion-contract";

const lifetime = 5 * 60;
type ReviewRow = { token_hash: string; revision: string; impact_hash: string; completed: boolean };

export function parseDeletionAction(value: unknown): HostedDeletionAction {
  if (isRecord(value)) {
    if (value.kind === "preview" && keysOnly(value, ["kind"])) return { kind: "preview" };
    if (
      value.kind === "resolve-pending" &&
      keysOnly(value, ["kind", "fingerprint"]) &&
      isSha(value.fingerprint)
    )
      return { kind: "resolve-pending", fingerprint: value.fingerprint };
    if (
      (value.kind === "confirm" || value.kind === "cancel") &&
      keysOnly(value, ["kind", "token"]) &&
      validSecret(value.token)
    )
      return { kind: value.kind, token: value.token };
  }
  throw new ModelFault(400, "The deletion request is invalid.");
}
function impact(row: ModelRow) {
  const model = validateModel(row.snapshot);
  return {
    modelId: row.id,
    name: model.name,
    revision: Number(row.revision),
    drawings: model.diagrams.map(({ id, title }) => ({ id, title })),
  };
}
const done = (modelId: string, revision: string): HostedDeletionResult => ({
  deleted: true,
  modelId,
  revision: Number(revision),
});
async function lockedReview(
  db: PoolClient,
  id: string,
  auth: HostedWriteAuth,
  ownerId: string,
  token: string,
) {
  const { rows } = await db.query<ReviewRow>(
    `SELECT token_hash,revision,impact_hash,completed FROM archie_hosted_deletion_reviews
     WHERE session_hash=$1 AND owner_id=$2 AND model_id=$3 AND token_hash=$4
       AND expires_at>clock_timestamp() FOR UPDATE`,
    [auth.hash, ownerId, id, sessionTokenHash(token)],
  );
  return rows[0];
}

export function reviewHostedDeletion(
  auth: HostedWriteAuth,
  id: string,
  action: HostedDeletionAction,
) {
  return hostedTransaction(async (db) => {
    const ownerId = await hostedOwner(db, auth, false);
    const model = await lockHostedModel(db, id, ownerId);
    if ((await hostedOwner(db, auth, true)) !== ownerId) throw unavailable();
    if (action.kind === "resolve-pending") {
      const identity = { modelId: id, fingerprint: action.fingerprint };
      if (model) {
        // The same model write lock covers confirmation and this revocation.
        // After commit the exact earlier token can no longer delete this model.
        await db.query(
          "DELETE FROM archie_hosted_deletion_reviews WHERE owner_id=$1 AND model_id=$2 AND token_hash=$3 AND NOT completed",
          [ownerId, id, action.fingerprint],
        );
        return { ...identity, outcome: "kept" } as const;
      }
      const completed = await db.query(
        "SELECT 1 FROM archie_hosted_deletion_reviews WHERE owner_id=$1 AND model_id=$2 AND token_hash=$3 AND completed",
        [ownerId, id, action.fingerprint],
      );
      if (!completed.rowCount) throw unavailable();
      return { ...identity, outcome: "deleted" } as const;
    }
    if (action.kind === "preview") {
      if (!model) throw unavailable();
      const exact = impact(model);
      const token = newSecret();
      await db.query(
        `INSERT INTO archie_hosted_deletion_reviews
         (session_hash,owner_id,model_id,token_hash,revision,impact_hash,expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp()+$7*interval '1 second')
         ON CONFLICT (session_hash,model_id) DO UPDATE
         SET token_hash=EXCLUDED.token_hash, revision=EXCLUDED.revision,
             impact_hash=EXCLUDED.impact_hash, expires_at=EXCLUDED.expires_at, completed=false`,
        [
          auth.hash,
          ownerId,
          id,
          sessionTokenHash(token),
          model.revision,
          payloadHash(exact),
          lifetime,
        ],
      );
      return { ...exact, token };
    }
    if (!model && action.kind !== "confirm") throw unavailable();
    const review = await lockedReview(db, id, auth, ownerId, action.token);
    if ((await hostedOwner(db, auth, true)) !== ownerId) throw unavailable();
    if (!model) {
      if (action.kind === "confirm" && review?.completed) return done(id, review.revision);
      throw unavailable();
    }
    if (!review || review.completed)
      throw new ModelFault(409, "The deletion review expired or changed. Review the model again.");
    if (action.kind === "cancel") {
      await db.query(
        "DELETE FROM archie_hosted_deletion_reviews WHERE session_hash=$1 AND model_id=$2 AND token_hash=$3",
        [auth.hash, id, review.token_hash],
      );
      return { cancelled: true };
    }
    if (review.revision !== model.revision || review.impact_hash !== payloadHash(impact(model)))
      throw new ModelFault(409, "The model changed. Review its current drawings before deleting.");

    const deleted = await db.query(
      "DELETE FROM archie_hosted_models WHERE id=$1 AND owner_id=$2 AND revision=$3",
      [id, ownerId, review.revision],
    );
    if (deleted.rowCount !== 1) throw unavailable();
    const completed = await db.query(
      `UPDATE archie_hosted_deletion_reviews SET completed=true,
          expires_at=clock_timestamp()+$4*interval '1 second'
       WHERE session_hash=$1 AND model_id=$2 AND token_hash=$3 AND NOT completed`,
      [auth.hash, id, review.token_hash, lifetime],
    );
    if (completed.rowCount !== 1) throw unavailable();
    return done(id, review.revision);
  });
}
