"use client";

import { useEffect, useState } from "react";
import { useHostedProof } from "./HostedViewerGate";
import { listJournals, listPendingDeletions, type DeletionReservation } from "./journal";
import type { Journal } from "./contract";
import { resolvePendingDeletion } from "./deletion-client";

export default function LocalDrafts({ csrf }: { csrf: string }) {
  const proof = useHostedProof();
  const [drafts, setDrafts] = useState<Journal[]>([]);
  const [deletions, setDeletions] = useState<DeletionReservation[]>([]);
  const [checking, setChecking] = useState<string | null>(null);
  const [notices, setNotices] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void Promise.all([listJournals(proof), listPendingDeletions(proof)]).then(
        ([records, pending]) => {
          if (active) {
            setDrafts(records);
            setDeletions(pending);
          }
        },
        () => {
          if (active) {
            setDrafts([]);
            setDeletions([]);
          }
        },
      );
    };
    refresh();
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [proof]);
  const draftRows = (local: boolean) =>
    drafts
      .filter((draft) => !!draft.localOnly === local)
      .map(({ id, working, imported }) => (
        <li key={id}>
          <a href={(imported ? "/drafts/" : "/archie-offline/v1#draft-") + id}>{working.name}</a>
        </li>
      ));
  async function resolve(entry: DeletionReservation) {
    setChecking(entry.id);
    try {
      const found = await resolvePendingDeletion(proof, csrf, entry);
      setDeletions((records) => records.filter(({ id }) => id !== entry.id));
      const message =
        found.outcome === "deleted"
          ? "Deletion confirmed for " + entry.name + "."
          : entry.name + " was kept. The previous deletion can no longer run.";
      setNotices((messages) => ({ ...messages, [entry.id]: message }));
    } catch {
      setNotices((messages) => ({
        ...messages,
        [entry.id]:
          "The deletion could not be verified. You can still export a browser draft or continue it separately.",
      }));
    } finally {
      setChecking(null);
    }
  }
  const local = draftRows(true),
    pending = draftRows(false);
  return (
    <>
      {local.length > 0 && (
        <section aria-label="Local drafts">
          <h2>Local drafts</h2>
          <ul>{local}</ul>
        </section>
      )}
      {pending.length > 0 && (
        <section aria-label="Pending browser drafts">
          <h2>Pending browser drafts</h2>
          <ul>{pending}</ul>
        </section>
      )}
      {(deletions.length > 0 || Object.keys(notices).length > 0) && (
        <section aria-label="Pending deletions">
          <h2>Pending deletions</h2>
          <ul>
            {deletions.map((entry) => (
              <li key={entry.id}>
                {entry.name}{" "}
                <button type="button" disabled={!!checking} onClick={() => void resolve(entry)}>
                  Check deletion; keep if still present
                </button>
              </li>
            ))}
          </ul>
          {Object.entries(notices).map(([id, message]) => (
            <p key={id} role="status">
              {message}
            </p>
          ))}
        </section>
      )}
    </>
  );
}
