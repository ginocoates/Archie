"use client";

import { useEffect, useState } from "react";
import type { HostedSnapshot } from "./model-contract";
import { useHostedProof } from "./recovery/HostedViewerGate";
import HostedWorkspace from "./recovery/HostedWorkspace";
import DraftPicker from "./recovery/DraftPicker";
import { listJournals } from "./recovery/journal";
import { prepareOfflineShell } from "./recovery/shell";
import type { Journal } from "./recovery/contract";

export default function HostedEditor({ initial }: { initial: HostedSnapshot & { csrf: string } }) {
  const proof = useHostedProof();
  const [startup, setStartup] = useState<{ cached: boolean; drafts: Journal[] } | null>(null);
  const [chosen, setChosen] = useState<Journal | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void Promise.all([prepareOfflineShell(), listJournals(proof, initial.id).catch(() => [])]).then(
      ([cached, drafts]) => {
        if (!live) return;
        setStartup({ cached, drafts });
        if (!drafts.length) setChosen(null);
      },
    );
    return () => {
      live = false;
    };
  }, [initial.id, proof]);
  if (!startup)
    return (
      <main className="hosted-account" aria-busy="true">
        Opening drawing…
      </main>
    );
  if (chosen === undefined)
    return (
      <main className="hosted-account">
        <DraftPicker
          drafts={startup.drafts}
          proof={proof}
          onChoose={setChosen}
          openSaved={() => setChosen(null)}
        />
      </main>
    );
  return (
    <HostedWorkspace initial={initial} proof={proof} cached={startup.cached} recovered={chosen} />
  );
}
