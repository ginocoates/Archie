"use client";

import { useRef, useState, type FormEvent } from "react";
import { lockViewer } from "./binding";
import { useHostedProof } from "./HostedViewerGate";
import { listJournals } from "./journal";

export default function HostedSignOut({ csrf }: { csrf: string }) {
  const proof = useHostedProof();
  const submitting = useRef(false);
  const [fault, setFault] = useState("");
  async function signOut(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    submitting.current = true;
    try {
      const pending = await listJournals(proof);
      if (
        pending.length &&
        !window.confirm("Keep pending drafts locked to this account and sign out?")
      )
        return;
      await lockViewer(proof);
      HTMLFormElement.prototype.submit.call(form);
    } catch {
      setFault("Could not lock recovery. This browser has not signed out.");
    } finally {
      submitting.current = false;
    }
  }
  return (
    <form method="post" action="/auth/logout" onSubmit={(event) => void signOut(event)}>
      <input type="hidden" name="csrf" value={csrf} />
      <button>Sign out</button>
      {fault && <p role="alert">{fault}</p>}
    </form>
  );
}
