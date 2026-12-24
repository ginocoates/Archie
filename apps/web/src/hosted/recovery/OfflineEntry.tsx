"use client";

import { useEffect, useState } from "react";
import { isUuid } from "../model-contract";
import { currentOfflineViewer, lockViewer, offlineAccess, watchViewer } from "./binding";
import type { Journal, LoginProof } from "./contract";
import { listJournals, validateProfile } from "./journal";
import DraftPicker from "./DraftPicker";
import HostedWorkspace from "./HostedWorkspace";

export default function OfflineEntry() {
  const [state, setState] = useState<{ proof: LoginProof; drafts: Journal[] } | null>(null);
  const [waiting, setWaiting] = useState(true);
  const [chosen, setChosen] = useState<Journal | null>(null);
  useEffect(() => {
    let mounted = true;
    let stop: (() => void) | undefined;
    let proof: LoginProof | null = null;
    let invalidated = false;
    let checking = false;
    const deny = () => {
      invalidated = true;
      if (mounted) {
        setChosen(null);
        setState(null);
        setWaiting(false);
      }
    };
    const recheck = async () => {
      if (!proof || checking || invalidated) return;
      checking = true;
      try {
        if ((await offlineAccess(proof)) === "denied") deny();
      } finally {
        checking = false;
      }
    };
    const check = () => void recheck();
    const timer = window.setInterval(() => {
      if (navigator.onLine) check();
    }, 3000);
    window.addEventListener("online", check);
    window.addEventListener("pageshow", check);
    void (async () => {
      try {
        const fragment = window.location.hash.slice(1);
        const local = fragment.startsWith("draft-");
        const id = local ? fragment.slice("draft-".length) : fragment;
        proof = await currentOfflineViewer();
        if (!proof || !isUuid(id)) return deny();
        stop = watchViewer(proof, deny);
        const access = await offlineAccess(proof);
        if (invalidated || !mounted) return;
        if (access === "denied" || !(await validateProfile(proof))) return deny();
        if (access === "authorized" && !local) {
          // The normal online route verifies authorization to this model.
          window.location.replace("/models/" + id);
          return;
        }
        const drafts = (await listJournals(proof, local ? undefined : id, local)).filter((draft) =>
          local ? draft.id === id : !draft.localOnly,
        );
        if (!mounted || invalidated) return;
        setState({ proof, drafts });
        setWaiting(false);
      } catch {
        deny();
      }
    })();
    return () => {
      mounted = false;
      stop?.();
      window.clearInterval(timer);
      window.removeEventListener("online", check);
      window.removeEventListener("pageshow", check);
    };
  }, []);
  if (waiting)
    return (
      <main className="hosted-account" aria-busy="true">
        Opening offline recovery…
      </main>
    );
  if (!state)
    return (
      <main className="hosted-account">
        <h1>Archie offline recovery</h1>
        <p>Sign in to this account online to recover its drafts.</p>
        <a href="/">Open library</a>
      </main>
    );
  if (chosen)
    return (
      <HostedWorkspace
        initial={{ id: chosen.modelId, revision: chosen.baseRevision, model: chosen.base }}
        proof={state.proof}
        recovered={chosen}
        cached
      />
    );
  return (
    <main className="hosted-account">
      {state.drafts.length ? (
        <DraftPicker drafts={state.drafts} proof={state.proof} onChoose={setChosen} />
      ) : (
        <p>No copy of this drawing is stored in this browser.</p>
      )}
      <button
        onClick={() => {
          if (window.confirm("Lock drafts to this account? Sign in online to unlock them.")) {
            void lockViewer(state.proof).then(
              () => setState(null),
              () => {},
            );
          }
        }}
      >
        Lock recovery
      </button>
      <p>
        <a href="/">Open library online</a>
      </p>
    </main>
  );
}
