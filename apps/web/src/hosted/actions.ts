import { NextRequest, NextResponse } from "next/server";
import {
  closeSession,
  findSession,
  flowLifetime,
  newSecret,
  openSession,
  saveFlow,
  sessionLifetime,
  takeFlow,
  validSecret,
} from "./accounts";
import { hostedSettings, type HostedSettings } from "./config";
import { beginAuthorization, exchangeAuthorization } from "./oidc";

export const cookieName = (settings: HostedSettings, kind: "flow" | "session") =>
  (settings.localTest ? "archie-test-" : "__Host-archie-") + kind;
const cookieOptions = (settings: HostedSettings, maxAge: number) => ({
  httpOnly: true,
  secure: !settings.localTest,
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});
function privateResponse(response: NextResponse) {
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
const see = (location: URL) => privateResponse(NextResponse.redirect(location, 303));
const local = (settings: HostedSettings, path: "/" | "/?account=failed") =>
  see(new URL(path, settings.appOrigin));
const error = (status: 403 | 503) =>
  privateResponse(
    new NextResponse(status === 403 ? "Not allowed." : "Private accounts are unavailable.", {
      status,
    }),
  );
function settingsForAction() {
  if (process.env.ARCHIE_WEB_MODE !== "hosted") return null;
  return hostedSettings();
}

export async function startAccount(request: NextRequest, create: boolean) {
  try {
    const settings = settingsForAction();
    if (!settings) return error(503);
    if (request.headers.get("origin") !== settings.appOrigin) return error(403);
    if (await findSession(request.cookies.get(cookieName(settings, "session"))?.value))
      return local(settings, "/");
    const binding = newSecret();
    const redirect = new URL("/auth/callback", settings.appOrigin);
    const flow = await beginAuthorization(settings, redirect.href, create);
    await saveFlow(binding, flow);
    const response = see(flow.location);
    response.cookies.set(
      cookieName(settings, "flow"),
      binding,
      cookieOptions(settings, flowLifetime),
    );
    return response;
  } catch {
    return error(503);
  }
}

export async function completeAccount(request: NextRequest) {
  let settings: HostedSettings | null;
  try {
    settings = settingsForAction();
    if (!settings) return error(503);
  } catch {
    return error(503);
  }
  const flowCookie = cookieName(settings, "flow");
  const sessionCookie = cookieName(settings, "session");
  let response: NextResponse;
  try {
    const binding = request.cookies.get(flowCookie)?.value;
    const callback = new URL("/auth/callback", settings.appOrigin);
    callback.search = request.nextUrl.search;
    const states = callback.searchParams.getAll("state");
    if (!validSecret(binding) || states.length !== 1 || !validSecret(states[0]))
      throw Error("No matching sign-in.");
    const flow = await takeFlow(binding, states[0]);
    if (!flow) throw Error("Sign-in expired.");
    const { issuer, subject } = await exchangeAuthorization(settings, callback, flow);
    const token = await openSession(issuer, subject, request.cookies.get(sessionCookie)?.value);
    response = local(settings, "/");
    response.cookies.set(sessionCookie, token, cookieOptions(settings, sessionLifetime));
  } catch {
    response = local(settings, "/?account=failed");
  }
  // The transaction is consumed in PostgreSQL. Leave the browser binding to
  // expire: this response must not overwrite a fresh sign-in from another tab.
  return response;
}

async function readSmallForm(request: NextRequest) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(256);
  let used = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return new TextDecoder().decode(bytes.subarray(0, used));
      if (used + value.length > bytes.length) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, used);
      used += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function endAccount(request: NextRequest) {
  try {
    const settings = settingsForAction();
    if (!settings) return error(503);
    if (request.headers.get("origin") !== settings.appOrigin) return error(403);
    const sessionCookie = cookieName(settings, "session");
    const token = request.cookies.get(sessionCookie)?.value;
    if (
      !validSecret(token) ||
      !request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")
    )
      return error(403);
    const body = await readSmallForm(request);
    if (body === null) return error(403);
    const csrf = new URLSearchParams(body).getAll("csrf");
    if (csrf.length !== 1 || !(await closeSession(token, csrf[0]))) return error(403);
    const response = local(settings, "/");
    response.cookies.set(sessionCookie, "", cookieOptions(settings, 0));
    return response;
  } catch {
    return error(503);
  }
}
