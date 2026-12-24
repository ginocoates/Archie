"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { HostedDeletionResult, HostedDeletionReview } from "./deletion-contract";
import { digestText, hostedPost, HostedRequestError } from "./model-client";
import { resolvePendingDeletion } from "./recovery/deletion-client";
import { useHostedProof } from "./recovery/HostedViewerGate";
import {
  listJournals,
  pendingDeletion,
  releaseDeletion,
  reserveDeletion,
  type DeletionReservation,
} from "./recovery/journal";

export default function HostedDelete({
  modelId,
  name,
  csrf,
}: {
  modelId: string;
  name: string;
  csrf: string;
}) {
  const proof = useHostedProof();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  // Native Escape is independent of React rendering. Keep the confirmation
  // gate synchronous across the transition from in-flight to unresolved.
  const confirmationUncertain = useRef(false);
  const reservation = useRef<string | null>(null);
  const [review, setReview] = useState<HostedDeletionReview | null>(null);
  const [interrupted, setInterrupted] = useState<DeletionReservation | null>(null);
  const [working, setWorking] = useState<"preview" | "cancel" | "confirm" | "resolve" | null>(null);
  const [fault, setFault] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const endpoint = "/api/models/" + modelId + "/deletion";

  useEffect(() => {
    if (review && !dialog.current?.open) {
      dialog.current?.showModal();
      cancelButton.current?.focus();
    }
  }, [review]);
  async function checkCopyInProgress() {
    if ((await listJournals(proof, modelId)).some(({ copy }) => !!copy))
      throw Error("A recovered copy is pending. Check its result before deleting this model.");
  }
  async function preview() {
    if (busy.current || confirmationUncertain.current) return;
    busy.current = true;
    setWorking("preview");
    setFault("");
    try {
      const pending = await pendingDeletion(proof, modelId);
      if (pending) {
        setInterrupted(pending);
        return;
      }
      setInterrupted(null);
      await checkCopyInProgress();
      const examined = await hostedPost<HostedDeletionReview>(endpoint, csrf, { kind: "preview" });
      if (
        examined?.modelId !== modelId ||
        typeof examined.token !== "string" ||
        !Number.isSafeInteger(examined.revision) ||
        !Array.isArray(examined.drawings)
      )
        throw Error("Could not review that model.");
      setReview(examined);
      setNeedsReview(false);
    } catch (cause) {
      setFault(cause instanceof Error ? cause.message : "Could not review that model.");
    } finally {
      busy.current = false;
      setWorking(null);
    }
  }
  async function keepIfPending() {
    if (busy.current || !interrupted) return;
    busy.current = true;
    setWorking("resolve");
    setFault("");
    try {
      const found = await resolvePendingDeletion(proof, csrf, interrupted);
      setInterrupted(null);
      if (found.outcome === "deleted") window.location.assign("/");
      else setFault("Model kept. The previous deletion can no longer run.");
    } catch {
      setFault("The previous deletion could not be verified. Try checking again.");
    } finally {
      busy.current = false;
      setWorking(null);
    }
  }
  async function cancel() {
    if (!review || busy.current || confirmationUncertain.current) return;
    busy.current = true;
    setWorking("cancel");
    try {
      await hostedPost(endpoint, csrf, { kind: "cancel", token: review.token });
    } catch {
      /* Cancel never submits a deletion; an unretired review expires. */
    } finally {
      dialog.current?.close();
      setReview(null);
      setFault("");
      setNeedsReview(false);
      setWorking(null);
      busy.current = false;
    }
  }
  async function confirm() {
    if (!review || busy.current || needsReview) return;
    busy.current = true;
    setWorking("confirm");
    setFault("");
    const localId = (reservation.current ??= crypto.randomUUID());
    let admitted = false;
    try {
      await reserveDeletion(
        proof,
        modelId,
        localId,
        await digestText(review.token),
        review.name,
        confirmationUncertain.current,
      );
      admitted = true;
      const deleted = await hostedPost<HostedDeletionResult>(
        endpoint,
        csrf,
        { kind: "confirm", token: review.token },
        confirmationUncertain.current,
      );
      if (
        deleted?.deleted !== true ||
        deleted.modelId !== modelId ||
        deleted.revision !== review.revision
      )
        throw new HostedRequestError("Deletion not verified.", true);
      await releaseDeletion(proof, modelId, localId, true).catch(() => {});
      window.location.assign("/");
      return;
    } catch (cause) {
      const ambiguous =
        confirmationUncertain.current || (cause instanceof HostedRequestError && cause.uncertain);
      if (admitted && !ambiguous) await releaseDeletion(proof, modelId, localId).catch(() => {});
      confirmationUncertain.current = ambiguous;
      setUncertain(ambiguous);
      setNeedsReview(!ambiguous);
      setFault(
        ambiguous
          ? "Deletion has not been verified. Retry confirmation."
          : cause instanceof Error
            ? cause.message
            : "Could not delete that model.",
      );
      busy.current = false;
      setWorking(null);
    }
  }
  return (
    <>
      <button
        type="button"
        aria-label={"Delete " + name}
        disabled={working !== null}
        onClick={() => void preview()}
      >
        Delete…
      </button>
      {interrupted && (
        <div>
          <p>A previous deletion didn’t finish in this browser.</p>
          <button type="button" disabled={working !== null} onClick={() => void keepIfPending()}>
            Keep model if still present
          </button>
        </div>
      )}
      {!review && fault && <p role="alert">{fault}</p>}
      {review && (
        <dialog
          ref={dialog}
          aria-labelledby={titleId}
          onCancel={(event) => {
            event.preventDefault();
            void cancel();
          }}
        >
          <h2 id={titleId}>Delete {review.name}?</h2>
          <p>These drawings will be removed with the model:</p>
          <ul aria-label="Drawings to delete">
            {review.drawings.map(({ id, title }) => (
              <li key={id}>{title.trim() || id}</li>
            ))}
          </ul>
          {fault && <p role="alert">{fault}</p>}
          <div className="hosted-delete-actions">
            <button
              type="button"
              ref={cancelButton}
              disabled={working !== null || uncertain}
              onClick={() => void cancel()}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={working !== null || needsReview}
              onClick={() => void confirm()}
            >
              {working === "confirm"
                ? "Confirming…"
                : uncertain
                  ? "Retry confirmation"
                  : "Delete model"}
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
