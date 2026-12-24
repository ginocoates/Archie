import type { Model } from "@archie/model/context";
import { MAX_BYTES } from "@archie/model/portable";
import { BrowserAuthority } from "../client";
import { HostedAuthority } from "./hosted-authority";
import { maxHostedBody } from "./model-contract";
import { shellProtocol, type Journal, type LoginProof } from "./recovery/contract";
import { storeImportedDraft, validateProfile } from "./recovery/journal";
import { planCopy } from "./recovery/reconcile";

export async function readImportedFile(file: File) {
  if (file.size > MAX_BYTES) throw Error("The selected YAML exceeds 4 MiB.");
  const port = new BrowserAuthority(
    new Worker(new URL("../model.worker.ts", import.meta.url), {
      type: "module",
    }),
  );
  try {
    await port.importPortable(new Uint8Array(await file.arrayBuffer()));
    const { model } = await port.read();
    if (!model) throw Error("The file does not contain an Archie model.");
    return model;
  } finally {
    port.close();
  }
}

export async function stageHostedImport(proof: LoginProof, model: Model, name: string) {
  const title = name.trim();
  if (!title || title.length > 140 || /[\u0000-\u001f\u007f]/u.test(title))
    throw Error("Enter a model name of up to 140 characters.");
  const id = crypto.randomUUID();
  const snapshot = { ...model, name: title };
  const draft: Journal = {
    id,
    modelId: id,
    ownerId: proof.ownerId,
    holder: crypto.randomUUID(),
    lease: 1,
    sequence: 0,
    protocol: shellProtocol,
    baseRevision: 0,
    base: snapshot,
    working: snapshot,
    actions: [],
    flight: null,
    localOnly: true,
    imported: true,
  };
  const copy = await planCopy(draft, title);
  if (new TextEncoder().encode(JSON.stringify(copy.envelope)).byteLength > maxHostedBody)
    throw Error(
      "This model exceeds the hosted import limit. You can still open its YAML on desktop.",
    );
  return storeImportedDraft(proof, { ...draft, sequence: 1, copy });
}

export async function checkHostedImport(proof: LoginProof, draft: Journal) {
  const port = new HostedAuthority(
    { id: draft.modelId, revision: draft.baseRevision, model: draft.base },
    proof,
    false,
    draft,
  );
  await port.reconnect(true);
  if (!(await validateProfile(proof)))
    throw Error("Sign in as the original account to check this import.");
  const result = port.recoveryNotice;
  return result?.kind === "copied" && result.destination
    ? ({ outcome: "imported", id: result.destination } as const)
    : ({ outcome: result?.kind === "local" ? "local" : "pending", id: draft.id } as const);
}
