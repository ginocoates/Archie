"use client";

import { useEffect, useState } from "react";
import { useHostedProof } from "./HostedViewerGate";
import { readOwnedDraft } from "./journal";
import { prepareOfflineShell } from "./shell";
import type { Journal } from "./contract";
import DraftPicker from "./DraftPicker";
import HostedWorkspace from "./HostedWorkspace";

export default function VerifiedDraft({ id }: { id: string }) {
  const proof = useHostedProof();
  const [found, setFound] = useState<Journal | null | undefined>(undefined);
  const [chosen, setChosen] = useState<Journal | null>(null);
  const [cached, setCached] = useState(false);
  useEffect(() => {
    let mounted = true;
    void Promise.all([readOwnedDraft(proof, id), prepareOfflineShell()]).then(
      ([record, ready]) => {
        if (mounted) {
          setCached(ready);
          setFound(record);
        }
      },
      () => {
        if (mounted) setFound(null);
      },
    );
    return () => {
      mounted = false;
    };
  }, [id, proof]);
  if (chosen)
    return (
      <HostedWorkspace
        initial={{ id: chosen.modelId, revision: chosen.baseRevision, model: chosen.base }}
        proof={proof}
        cached={cached}
        recovered={chosen}
      />
    );
  return (
    <main className="hosted-account">
      {found ? (
        <DraftPicker drafts={[found]} proof={proof} onChoose={setChosen} />
      ) : found === undefined ? (
        <p role="status">Looking for the browser draft…</p>
      ) : (
        <>
          <p>That browser draft is not available.</p>
          <a href="/">Open library</a>
        </>
      )}
    </main>
  );
}
