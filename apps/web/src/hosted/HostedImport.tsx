"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Model } from "@archie/model/context";
import { chooseLocalFile } from "../local-file-picker";
import { checkHostedImport, readImportedFile, stageHostedImport } from "./import-client";
import { prepareOfflineShell } from "./recovery/shell";
import { useHostedProof } from "./recovery/HostedViewerGate";

export default function HostedImport() {
  const proof = useHostedProof();
  useEffect(() => {
    void prepareOfflineShell();
  }, []);
  const busy = useRef(false);
  const review = useRef<HTMLDialogElement>(null);
  const alert = useRef<HTMLDialogElement>(null);
  const [model, setModel] = useState<Model | null>(null);
  const [name, setName] = useState("");
  const [working, setWorking] = useState(false);
  const [fault, setFault] = useState("");
  const [result, setResult] = useState<{
    id: string;
    title: string;
    outcome: "imported" | "pending" | "local";
  } | null>(null);
  function showFault(error: unknown) {
    setFault(error instanceof Error ? error.message : "The model could not be imported.");
    alert.current?.showModal();
  }

  async function pick() {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      const selected = await chooseLocalFile();
      if (!selected) return;
      const found = await readImportedFile(await selected.read());
      setModel(found);
      setName(found.name.slice(0, 140));
      review.current?.showModal();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) showFault(error);
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!model || busy.current) return;
    busy.current = true;
    setWorking(true);
    setResult(null);
    try {
      const draft = await stageHostedImport(proof, model, name);
      // Once the request is durable, close this confirmation. Another click
      // cannot publish this selection again, even if the response is lost.
      review.current?.close();
      setModel(null);
      setResult({ id: draft.id, title: draft.working.name, outcome: "pending" });
      const checked = await checkHostedImport(proof, draft);
      setResult({ ...checked, title: draft.working.name });
    } catch (error) {
      review.current?.close();
      setModel(null);
      showFault(error);
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  function cancel() {
    if (busy.current) return;
    review.current?.close();
    setModel(null);
  }

  return (
    <>
      <button type="button" disabled={working} onClick={() => void pick()}>
        Import editable model…
      </button>
      {result && (
        <p role="status">
          {result.outcome === "imported"
            ? "Imported: "
            : result.outcome === "local"
              ? "Import did not complete: "
              : "Import pending: "}
          {result.title}{" "}
          <a href={(result.outcome === "imported" ? "/models/" : "/drafts/") + result.id}>
            {result.outcome === "imported"
              ? "Open imported model"
              : result.outcome === "local"
                ? "Open local draft"
                : "Check import"}
          </a>
        </p>
      )}
      <dialog
        ref={review}
        aria-labelledby="hosted-import-title"
        onCancel={(event) => {
          event.preventDefault();
          cancel();
        }}
      >
        <form onSubmit={(event) => void submit(event)}>
          <h2 id="hosted-import-title">Import editable model</h2>
          <p>The original file stays unchanged.</p>
          <label>
            Imported model name
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={working}
              required
              maxLength={140}
            />
          </label>
          <div className="hosted-delete-actions">
            <button type="button" onClick={cancel} disabled={working}>
              Cancel
            </button>
            <button type="submit" disabled={working}>
              {working ? "Importing…" : "Import model"}
            </button>
          </div>
        </form>
      </dialog>
      <dialog role="alertdialog" ref={alert} aria-labelledby="hosted-import-error">
        <h2 id="hosted-import-error">Could not import model</h2>
        <p role="alert">{fault}</p>
        <button type="button" onClick={() => alert.current?.close()}>
          Close
        </button>
      </dialog>
    </>
  );
}
