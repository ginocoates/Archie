import { NextRequest, NextResponse } from "next/server";
import { findSession, sameSecret, sessionTokenHash, validSecret } from "./accounts";
import { cookieName } from "./actions";
import { hostedSettings } from "./config";
import { isUuid } from "./model-contract";
import {
  ModelFault,
  parseCopy,
  parseCreate,
  parseRecovery,
  parseSave,
  readModelBody,
  unavailable,
} from "./model-input";
import {
  createHostedModel,
  copyHostedRecovery,
  recoverHostedSave,
  openHostedBranch,
  readHostedModel,
  saveHostedModel,
} from "./model-store";

const send = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
export async function response(work: () => Promise<unknown>) {
  try {
    return send(await work());
  } catch (cause) {
    if (cause instanceof ModelFault) return send({ error: cause.message }, cause.status);
    return send({ error: "Hosted models are unavailable. Try again." }, 503);
  }
}
function settings() {
  if (process.env.ARCHIE_WEB_MODE !== "hosted") throw unavailable();
  return hostedSettings();
}
export async function admit(request: NextRequest) {
  const config = settings();
  const token = request.cookies.get(cookieName(config, "session"))?.value;
  if (!validSecret(token)) throw unavailable();
  const session = await findSession(token);
  if (!session) throw unavailable();
  const csrf = request.headers.get("x-archie-csrf");
  if (
    request.headers.get("origin") !== config.appOrigin ||
    !csrf ||
    !sameSecret(csrf, session.csrf_token)
  )
    throw new ModelFault(403, "Not allowed.");
  return { hash: sessionTokenHash(token), csrf };
}
export const createModelRoute = (request: NextRequest) =>
  response(async () => {
    const auth = await admit(request);
    const { parsed, size } = await readModelBody(request);
    if (size > 4096) throw new ModelFault(413, "The model name is too large.");
    return createHostedModel(auth, parseCreate(parsed));
  });
export const readModelRoute = (request: NextRequest, id: string) =>
  response(async () => {
    if (!isUuid(id)) throw unavailable();
    const config = settings();
    const loaded = await readHostedModel(
      request.cookies.get(cookieName(config, "session"))?.value,
      id,
    );
    if (!loaded) throw unavailable();
    return { id: loaded.id, revision: loaded.revision, model: loaded.model };
  });
export const openBranchRoute = (request: NextRequest, id: string) =>
  response(async () => {
    if (!isUuid(id)) throw unavailable();
    return openHostedBranch(await admit(request), id);
  });
export const saveModelRoute = (request: NextRequest, id: string) =>
  response(async () => {
    if (!isUuid(id)) throw unavailable();
    const auth = await admit(request);
    const { parsed, size } = await readModelBody(request);
    return saveHostedModel(auth, id, parseSave(parsed, size));
  });

export const recoverModelRoute = (request: NextRequest, id: string) =>
  response(async () => {
    if (!isUuid(id)) throw unavailable();
    const auth = await admit(request);
    const { parsed, size } = await readModelBody(request);
    const { grant, request: envelope } = parseRecovery(parsed, size);
    return recoverHostedSave(auth, id, envelope, grant);
  });
export const copyModelRoute = (request: NextRequest) =>
  response(async () => {
    const auth = await admit(request);
    const { parsed } = await readModelBody(request);
    return copyHostedRecovery(auth, parseCopy(parsed));
  });
