import { newModel } from "@archie/model/context";
import {
  canonicalJson,
  isSha,
  isUuid,
  type CreationPayload,
  type Envelope,
  type HostedReceipt,
} from "./model-contract";

export class HostedRequestError extends Error {
  constructor(
    message: string,
    readonly uncertain: boolean,
    readonly status?: number,
  ) {
    super(message);
  }
}
export async function digestText(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export const digestJson = (payload: unknown) => digestText(canonicalJson(payload));
export async function hostedEnvelope<T>(payload: T): Promise<Envelope<T>> {
  return { requestId: crypto.randomUUID(), payloadHash: await digestJson(payload), payload };
}
export async function hostedPost<T>(
  path: string,
  csrf: string,
  input?: unknown,
  alreadyUncertain = false,
  retryNetwork = true,
) {
  const unresolved = () =>
    new HostedRequestError("Save result is still unknown. Retry the same request.", true);
  const run = async () => {
    let response: Response;
    try {
      response = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "content-type": "application/json", "x-archie-csrf": csrf },
        ...(input !== undefined ? { body: JSON.stringify(input) } : {}),
      });
    } catch {
      throw new HostedRequestError("Save result unknown. Retry with File → Save.", true);
    }
    if (!response.ok) {
      const failure = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new HostedRequestError(
        failure?.error ?? "Hosted models are unavailable. Try again.",
        response.status >= 500 || [408, 425, 429].includes(response.status) || !failure?.error,
        response.status,
      );
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new HostedRequestError("Save result unknown. Retry with File → Save.", true);
    }
  };
  try {
    return await run();
  } catch (error) {
    if (
      !retryNetwork ||
      !(error instanceof HostedRequestError) ||
      !error.uncertain ||
      input === undefined
    ) {
      if (alreadyUncertain) throw unresolved();
      throw error;
    }
    // Losing the first response makes any uncorrelated rejection from the
    // retry inconclusive: the first transaction might already be committed.
    try {
      return await run();
    } catch {
      throw unresolved();
    }
  }
}
export function verifiedId(value: unknown) {
  if (!isUuid(value))
    throw new HostedRequestError("The saved model could not be identified.", true);
  return value;
}

export async function verifiedCreation(result: HostedReceipt, request: Envelope<CreationPayload>) {
  const expected = await digestJson(newModel(request.payload.name, request.payload.theme));
  if (
    result?.requestId !== request.requestId ||
    result.revision !== 0 ||
    !isSha(result.afterHash) ||
    result.afterHash !== expected
  )
    throw new HostedRequestError("Model creation is unconfirmed. Retry the same name.", true);
  return verifiedId(result.id);
}
