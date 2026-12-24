"use client";

import { useEffect, useState } from "react";
import { ContextEditor } from "@archie/editor/context";
import { HostedAuthority } from "../hosted-authority";
import type { HostedSnapshot } from "../model-contract";
import type { Journal, LoginProof } from "./contract";
import { watchViewer } from "./binding";
import RecoveryPanel from "./RecoveryPanel";

export default function HostedWorkspace({
  initial,
  proof,
  cached,
  recovered,
}: {
  initial: HostedSnapshot & { csrf?: string };
  proof: LoginProof;
  cached: boolean;
  recovered: Journal | null;
}) {
  const [newDraft, setNewDraft] = useState<Journal | null>(null);
  const current = newDraft ?? recovered;
  return (
    <WorkspaceSession
      key={current?.id ?? initial.id}
      initial={
        current?.localOnly ? { id: current.modelId, revision: 0, model: current.base } : initial
      }
      proof={proof}
      cached={cached}
      recovered={current}
      onDraft={(draft) => {
        window.history.replaceState(
          window.history.state,
          "",
          "/archie-offline/v1#draft-" + draft.id,
        );
        setNewDraft(draft);
      }}
    />
  );
}

function WorkspaceSession({
  initial,
  proof,
  cached,
  recovered,
  onDraft,
}: {
  initial: HostedSnapshot & { csrf?: string };
  proof: LoginProof;
  cached: boolean;
  recovered: Journal | null;
  onDraft(draft: Journal): void;
}) {
  const [port] = useState(() => new HostedAuthority(initial, proof, cached, recovered));
  const [locked, setLocked] = useState(false);
  const [notice, setNotice] = useState(() => port.recoveryNotice);
  const [checkpointReady, setCheckpointReady] = useState(!!recovered);
  useEffect(() => {
    let mounted = true;
    const warn = (event: BeforeUnloadEvent) => {
      if (port.hasUndurableWork) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const stop = watchViewer(proof, () => {
      port.detach();
      setLocked(true);
    });
    const check = () => void port.reconnect();
    const unsubscribe = port.subscribe(() => {
      if (mounted) setNotice(port.recoveryNotice);
    });
    const timer = window.setInterval(check, 3000);
    window.addEventListener("online", check);
    window.addEventListener("beforeunload", warn);
    void port.start().then(
      () => {
        if (mounted) {
          setCheckpointReady(true);
          check();
        }
      },
      () => {
        /* An edit visibly reports any storage failure. */
      },
    );
    return () => {
      mounted = false;
      window.clearInterval(timer);
      window.removeEventListener("online", check);
      window.removeEventListener("beforeunload", warn);
      unsubscribe();
      stop();
    };
  }, [proof, port]);
  if (locked)
    return (
      <main className="hosted-account">
        <p role="alert">This browser’s sign-in changed. Reopen the library.</p>
        <a href="/">Open library</a>
      </main>
    );
  return (
    <>
      {cached && checkpointReady && (
        <span className="sr-only" role="status">
          Offline recovery ready
        </span>
      )}
      <ContextEditor port={port} />
      {notice && <RecoveryPanel notice={notice} port={port} onDraft={onDraft} />}
    </>
  );
}
