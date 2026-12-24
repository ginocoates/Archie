import type { PendingDeletionResult } from "../deletion-contract";
import { hostedPost } from "../model-client";
import type { LoginProof } from "./contract";
import { releaseDeletion, type DeletionReservation } from "./journal";

export async function resolvePendingDeletion(
  proof: LoginProof,
  csrf: string,
  entry: DeletionReservation,
) {
  const found = await hostedPost<PendingDeletionResult>(
    "/api/models/" + entry.modelId + "/deletion",
    csrf,
    { kind: "resolve-pending", fingerprint: entry.fingerprint },
  );
  if (
    found.modelId !== entry.modelId ||
    found.fingerprint !== entry.fingerprint ||
    (found.outcome !== "deleted" && found.outcome !== "kept")
  )
    throw Error("The previous deletion could not be verified.");
  await releaseDeletion(proof, entry.modelId, entry.id, found.outcome === "deleted");
  return found;
}
