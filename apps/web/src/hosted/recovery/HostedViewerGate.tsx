"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { verifyViewer, watchViewer } from "./binding";
import { readProfile } from "./journal";
import { sameViewer, type LoginProof, type Viewer } from "./contract";

const ViewerContext = createContext<LoginProof | null>(null);
export function useHostedProof() {
  const proof = useContext(ViewerContext);
  if (!proof) throw Error("A browser account proof is required.");
  return proof;
}
export default function HostedViewerGate({
  candidate,
  signOutCsrf,
  children,
}: {
  candidate: Viewer;
  signOutCsrf?: string;
  children: ReactNode;
}) {
  const [proof, setProof] = useState<LoginProof | null>(null);
  const [denied, setDenied] = useState(false);
  const [locked, setLocked] = useState(false);
  const { ownerId, epoch } = candidate;
  useEffect(() => {
    let mounted = true;
    let stopWatching: (() => void) | undefined;
    const reject = () => {
      if (!mounted) return;
      setProof(null);
      setDenied(true);
      void readProfile().then(
        (profile) => {
          if (mounted) setLocked(profile.locked.includes(epoch));
        },
        () => {},
      );
    };
    void verifyViewer({ ownerId, epoch }).then((accepted) => {
      if (!mounted) return;
      stopWatching = watchViewer(accepted, reject);
      setDenied(false);
      setProof(accepted);
    }, reject);
    return () => {
      mounted = false;
      stopWatching?.();
    };
  }, [ownerId, epoch]);
  if (!proof || !sameViewer(proof, candidate)) {
    return denied ? (
      <main className="hosted-account">
        <p role="alert">This browser’s sign-in changed. Reopen your library.</p>
        {locked && signOutCsrf ? (
          <form method="post" action="/auth/logout">
            <input type="hidden" name="csrf" value={signOutCsrf} />
            <button>Finish signing out</button>
          </form>
        ) : (
          <a href="/">Open library</a>
        )}
      </main>
    ) : (
      <main className="hosted-account" aria-busy="true">
        Checking your sign-in…
      </main>
    );
  }
  return <ViewerContext.Provider value={proof}>{children}</ViewerContext.Provider>;
}
