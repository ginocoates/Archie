import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

export const testClient = "archie-acceptance";
export const alexSubject = "acceptance-alex-stable";
export const beaSubject = "acceptance-bea-stable";
const wrongAudienceSubject = "fixture-subject-wrong-client";
export const testNames = {
  alex: "alex",
  bea: "bea",
  newAlex: "new-alex",
  wrongAudience: "wrong-audience",
};
export const testPasswords = { first: "fixture-start-password", recovered: "fixture-new-password" };
export const testProof = "fixture-owned-inbox-proof";

const random = () => randomBytes(32).toString("base64url");
const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

async function form(request: IncomingMessage) {
  let body = "";
  for await (const chunk of request) {
    body += String(chunk);
    if (body.length > 4096) throw Error("Fixture request too large.");
  }
  return new URLSearchParams(body);
}
const html = (response: ServerResponse, view: string) =>
  response
    .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
    .end("<!doctype html><html lang=en><main>" + view + "</main></html>");
const json = (response: ServerResponse, value: unknown, status = 200) =>
  response
    .writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" })
    .end(JSON.stringify(value));

/** Disposable loopback provider, never imported by production code. It issues
 * signed OIDC responses and owns signup, credential checks and recovery. */
export async function runIdentityProvider(appOrigin: string, clientSecret: string) {
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const publicJwk = {
    ...(await exportJWK(publicKey)),
    kid: "acceptance-key",
    alg: "RS256",
    use: "sig",
  };
  const people = new Map([
    [testNames.alex, { subject: alexSubject, password: testPasswords.first }],
    [testNames.bea, { subject: beaSubject, password: testPasswords.first }],
    [testNames.wrongAudience, { subject: wrongAudienceSubject, password: testPasswords.first }],
  ]);
  const transactions = new Map<string, URLSearchParams>();
  const pending = new Map<string, { args: URLSearchParams; subject: string }>();
  const redirectUri = appOrigin + "/auth/callback";
  let origin: string;
  const callback = (
    response: ServerResponse,
    transaction: URLSearchParams,
    result: { code?: string; error?: string },
  ) => {
    const url = new URL(redirectUri);
    url.searchParams.set("state", transaction.get("state")!);
    for (const [key, value] of Object.entries(result)) if (value) url.searchParams.set(key, value);
    response.writeHead(303, { Location: url.href, "Cache-Control": "no-store" }).end();
  };
  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url!, origin);
    if (url.pathname === "/.well-known/openid-configuration") {
      json(response, {
        issuer: origin,
        authorization_endpoint: origin + "/authorize",
        token_endpoint: origin + "/token",
        jwks_uri: origin + "/jwks",
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_basic"],
        code_challenge_methods_supported: ["S256"],
        prompt_values_supported: ["create"],
      });
    } else if (url.pathname === "/jwks") {
      json(response, { keys: [publicJwk] });
    } else if (url.pathname === "/authorize" && request.method === "GET") {
      const a = url.searchParams;
      if (
        a.get("client_id") !== testClient ||
        a.get("redirect_uri") !== redirectUri ||
        a.get("response_type") !== "code" ||
        a.get("scope") !== "openid" ||
        a.get("code_challenge_method") !== "S256" ||
        !a.get("state") ||
        !a.get("nonce") ||
        !a.get("code_challenge")
      )
        return json(response, { error: "invalid_request" }, 400);
      const key = random();
      transactions.set(key, a);
      const create = a.get("prompt") === "create";
      html(
        response,
        `<h1>${create ? "Create provider account" : "Provider sign in"}</h1>
        <form action="/authorize" method="post">
          <input type=hidden name=transaction value="${escape(key)}">
          <label>Username <input name=user required></label>
          <label>Password <input name=password type=password required></label>
          <button>${create ? "Create provider account" : "Continue"}</button>
        </form>`,
      );
    } else if (url.pathname === "/authorize" && request.method === "POST") {
      const submitted = await form(request);
      const key = submitted.get("transaction") ?? "";
      const a = transactions.get(key);
      transactions.delete(key);
      if (!a) return json(response, { error: "invalid_request" }, 400);
      const login = submitted.get("user") ?? "";
      const password = submitted.get("password") ?? "";
      if (a.get("prompt") === "create" && login && password && !people.has(login))
        people.set(login, { subject: "registered-" + random(), password });
      const person = people.get(login);
      if (!person || person.password !== password)
        return callback(response, a, { error: "access_denied" });
      const code = random();
      pending.set(code, { args: a, subject: person.subject });
      callback(response, a, { code });
    } else if (url.pathname === "/token" && request.method === "POST") {
      const submitted = await form(request);
      const basic = request.headers.authorization;
      const fields = basic?.startsWith("Basic ")
        ? Buffer.from(basic.slice(6), "base64").toString("utf8").split(":")
        : [];
      const decode = (value: string) => decodeURIComponent(value.replaceAll("+", " "));
      if (
        fields.length !== 2 ||
        decode(fields[0]) !== testClient ||
        decode(fields[1]) !== clientSecret
      )
        return json(response, { error: "invalid_client" }, 401);
      const code = submitted.get("code") ?? "";
      const stored = pending.get(code);
      pending.delete(code);
      if (
        !stored ||
        submitted.get("redirect_uri") !== redirectUri ||
        submitted.get("grant_type") !== "authorization_code" ||
        createHash("sha256")
          .update(submitted.get("code_verifier") ?? "")
          .digest("base64url") !== stored.args.get("code_challenge")
      )
        return json(response, { error: "invalid_grant" }, 400);
      const signed = await new SignJWT({
        nonce: stored.args.get("nonce"),
        name: "Alex",
        email: "same@example.test",
      })
        .setProtectedHeader({ alg: "RS256", kid: publicJwk.kid })
        .setIssuer(origin)
        .setAudience(stored.subject === wrongAudienceSubject ? "different-client" : testClient)
        .setSubject(stored.subject)
        .setIssuedAt()
        .setExpirationTime("2m")
        .sign(privateKey);
      json(response, {
        access_token: random(),
        token_type: "Bearer",
        expires_in: 120,
        id_token: signed,
      });
    } else if (url.pathname === "/recover" && request.method === "GET") {
      html(
        response,
        `<h1>Recover provider account</h1><form method=post>
        <label>Username <input name=user required></label>
        <label>Proof <input name=proof required></label>
        <label>New password <input name=password type=password required></label>
        <button>Recover provider account</button></form>`,
      );
    } else if (url.pathname === "/recover" && request.method === "POST") {
      const submitted = await form(request);
      const person = people.get(submitted.get("user") ?? "");
      if (!person || submitted.get("proof") !== testProof || !submitted.get("password"))
        return json(response, { error: "invalid_proof" }, 403);
      person.password = submitted.get("password")!;
      html(
        response,
        `<h1>Provider account recovered</h1><a href="${escape(appOrigin)}">Return to Archie</a>`,
      );
    } else {
      response.writeHead(404).end();
    }
  }
  const server = createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) json(res, { error: "fixture_error" }, 500);
      else res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  return { origin, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}
