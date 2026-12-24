import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";
import { hostedSettings } from "./config";

const tokenShape = /^[A-Za-z0-9_-]{43}$/u;
export const newSecret = () => randomBytes(32).toString("base64url");
export const sessionTokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
export function viewerBinding(token: string, ownerId: string) {
  return { ownerId, epoch: sessionTokenHash("browser-recovery:" + token) };
}
export const validSecret = (value: unknown): value is string =>
  typeof value === "string" && tokenShape.test(value);
export function sameSecret(actual: string, expected: string) {
  return (
    validSecret(actual) &&
    validSecret(expected) &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  );
}
export const flowLifetime = 10 * 60;
export const sessionLifetime = 60 * 60;

type LoginFlow = { state: string; nonce: string; verifier: string };
type Session = { owner_id: string; csrf_token: string };

let pool: Pool | undefined;
export const hostedDb = () =>
  (pool ??= new Pool({
    ...hostedSettings().db,
    max: 6,
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
  }).on("error", () => {
    /* No connection detail in hosted logs. */
  }));

export async function saveFlow(binding: string, flow: LoginFlow) {
  await hostedDb().query("DELETE FROM archie_login_flows WHERE expires_at <= now()");
  await hostedDb().query(
    `INSERT INTO archie_login_flows (binding_hash,state,nonce,verifier,expires_at)
     VALUES ($1,$2,$3,$4,now()+$5*interval '1 second')`,
    [sessionTokenHash(binding), flow.state, flow.nonce, flow.verifier, flowLifetime],
  );
}
export async function takeFlow(binding: string, state: string) {
  const result = await hostedDb().query<LoginFlow>(
    `DELETE FROM archie_login_flows
     WHERE binding_hash=$1 AND state=$2 AND expires_at>now()
     RETURNING state, nonce, verifier`,
    [sessionTokenHash(binding), state],
  );
  return result.rows[0] ?? null;
}

export async function openSession(issuer: string, subject: string, prior?: string) {
  const client = await hostedDb().connect();
  const token = newSecret();
  try {
    await client.query("BEGIN");
    // The upsert serializes simultaneous first logins for the exact provider identity.
    const identity = await client.query<{ id: string }>(
      `INSERT INTO archie_owners (id,issuer,subject) VALUES ($1,$2,$3)
       ON CONFLICT (issuer,subject) DO UPDATE SET subject=EXCLUDED.subject
       RETURNING id`,
      [randomUUID(), issuer, subject],
    );
    if (validSecret(prior))
      await client.query("DELETE FROM archie_web_sessions WHERE token_hash=$1", [
        sessionTokenHash(prior),
      ]);
    await client.query("DELETE FROM archie_web_sessions WHERE expires_at <= now()");
    await client.query(
      `INSERT INTO archie_web_sessions (token_hash,owner_id,csrf_token,expires_at)
       VALUES ($1,$2,$3,now()+$4*interval '1 second')`,
      [sessionTokenHash(token), identity.rows[0].id, newSecret(), sessionLifetime],
    );
    await client.query("COMMIT");
    return token;
  } catch (cause) {
    await client.query("ROLLBACK");
    throw cause;
  } finally {
    client.release();
  }
}

export async function findSession(token?: string) {
  if (!validSecret(token)) return null;
  const result = await hostedDb().query<Session>(
    "SELECT owner_id, csrf_token FROM archie_web_sessions WHERE token_hash=$1 AND expires_at>now()",
    [sessionTokenHash(token)],
  );
  return result.rows[0] ?? null;
}

export async function closeSession(token: string, csrf: string) {
  if (!validSecret(token) || !validSecret(csrf)) return false;
  const session = await findSession(token);
  if (!session || !sameSecret(csrf, session.csrf_token)) return false;
  const result = await hostedDb().query(
    "DELETE FROM archie_web_sessions WHERE token_hash=$1 AND csrf_token=$2 AND expires_at>now()",
    [sessionTokenHash(token), csrf],
  );
  return result.rowCount === 1;
}

/** Derive both the effective session and ownership filter from the opaque
 * browser session in the same database statement, never an input owner ID. */
export async function privateLibrary(token?: string) {
  if (!validSecret(token)) return null;
  const result = await hostedDb().query<{
    csrf_token: string;
    owner_id: string;
    id: string | null;
    name: string | null;
  }>(
    `SELECT s.csrf_token, s.owner_id, m.id, m.name FROM archie_web_sessions s
     LEFT JOIN archie_hosted_models m ON m.owner_id=s.owner_id
     WHERE s.token_hash=$1 AND s.expires_at>now()
     ORDER BY m.created_at, m.id`,
    [sessionTokenHash(token)],
  );
  const first = result.rows[0];
  return first
    ? {
        csrf: first.csrf_token,
        viewer: viewerBinding(token, first.owner_id),
        models: result.rows.flatMap(({ id, name }) => (id && name ? [{ id, name }] : [])),
      }
    : null;
}
