"use client";

import { useRef, useState } from "react";
import type { HostedAuthority, RecoveryNotice } from "../hosted-authority";
import type { Journal } from "./contract";

export default function RecoveryPanel({
  notice,
  port,
  onDraft,
}: {
  notice: RecoveryNotice;
  port: HostedAuthority;
  onDraft(draft: Journal): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [fault, setFault] = useState("");
  const [working, setWorking] = useState(false);
  async function run(work: () => Promise<void>) {
    setFault("");
    setWorking(true);
    try {
      await work();
    } catch (error) {
      setFault(error instanceof Error ? error.message : "The action could not be completed.");
    } finally {
      setWorking(false);
    }
  }
  const { kind, detail, destination } = notice;
  const title = {
    pending: "Pending in this browser",
    checking: "Checking save result",
    retry: "Save result unconfirmed",
    unavailable: "Hosted model unavailable",
    conflict: "Reconnect conflict",
    copy: "Recovered copy pending",
    local: "Local draft",
    copied: "Recovered copy saved",
  }[kind];
  return (
    <aside className="hosted-recovery-panel" aria-label="Hosted recovery">
      <strong role="status">{title}</strong>
      {kind === "conflict" ? (
        <p>{detail || "The hosted model changed. Keep these edits as a separate model."}</p>
      ) : kind === "local" ? (
        <p>{detail || "This draft stays in this browser until you publish it."}</p>
      ) : detail ? (
        <p>{detail}</p>
      ) : null}
      <div className="hosted-recovery-actions">
        {(kind === "conflict" || kind === "local") && (
          <button type="button" onClick={() => dialog.current?.showModal()}>
            {kind === "local" ? "Publish local draft…" : "Save recovered copy…"}
          </button>
        )}
        {(kind === "retry" || kind === "unavailable" || kind === "copy") && (
          <button
            type="button"
            disabled={working}
            onClick={() => void run(() => port.reconnect(true))}
          >
            {kind === "copy" ? "Check copy" : "Retry pending save"}
          </button>
        )}
        {["copy", "conflict", "retry", "unavailable"].includes(kind) && (
          <button
            type="button"
            disabled={working}
            onClick={() =>
              void run(async () => {
                const draft = await port.independentDraft();
                onDraft(draft);
              })
            }
          >
            Continue as a local draft
          </button>
        )}
        {["conflict", "copy", "local", "retry", "unavailable"].includes(kind) && (
          <button type="button" onClick={() => void run(() => port.exportPortable())}>
            Export editable YAML
          </button>
        )}
        {kind === "copied" && destination && <a href={"/models/" + destination}>Open copy</a>}
      </div>
      {fault && <p role="alert">{fault}</p>}
      <dialog ref={dialog} aria-labelledby="recovery-copy-title">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const name = new FormData(event.currentTarget).get("name");
            if (typeof name !== "string") return;
            dialog.current?.close();
            void run(() => port.makeCopy(name));
          }}
        >
          <h2 id="recovery-copy-title">
            {kind === "local" ? "Publish local draft" : "Save recovered copy"}
          </h2>
          <label>
            Model name
            <input
              key={notice.name}
              name="name"
              required
              maxLength={140}
              defaultValue={((notice.name ?? "Model") + " Copy").slice(0, 140)}
            />
          </label>
          <div className="hosted-recovery-actions">
            <button type="button" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="submit">Save copy</button>
          </div>
        </form>
      </dialog>
    </aside>
  );
}
