"use client";
import { useRef, useState, type FormEvent } from "react";
import { hostedEnvelope, hostedPost, HostedRequestError, verifiedCreation } from "./model-client";
import type { CreationPayload, Envelope, HostedReceipt } from "./model-contract";

export default function HostedCreate({ csrf }: { csrf: string }) {
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const held = useRef<Envelope<CreationPayload> | null>(null);
  const uncertain = useRef(false);
  const active = useRef(false);
  async function create(event: FormEvent) {
    event.preventDefault();
    if (active.current) return;
    active.current = true;
    setPending(true);
    setFailure("");
    try {
      const title = name.trim();
      if (held.current && held.current.payload.name !== title)
        throw new HostedRequestError(
          "Retry the original model name first to confirm whether it was created.",
          true,
        );
      if (!title || title.length > 140) throw Error("Enter a model name.");
      const request = held.current ?? (await hostedEnvelope({ version: 1, name: title }));
      held.current = request;
      const saved = await hostedPost<HostedReceipt>(
        "/api/models",
        csrf,
        request,
        uncertain.current,
      );
      window.location.assign("/models/" + (await verifiedCreation(saved, request)));
    } catch (cause) {
      uncertain.current ||= cause instanceof HostedRequestError && cause.uncertain;
      if (!uncertain.current) held.current = null;
      setFailure(cause instanceof Error ? cause.message : "The model could not be created.");
      setPending(false);
      active.current = false;
    }
  }
  return (
    <form onSubmit={(event) => void create(event)} className="hosted-create">
      <label>
        Model name{" "}
        <input
          value={name}
          maxLength={140}
          required
          disabled={pending}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button disabled={pending}>{pending ? "Creating…" : "Create model"}</button>
      {failure && <p role="alert">{failure}</p>}
    </form>
  );
}
