import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { applyIntent, newModel } from "@archie/model/context";
import { createServer } from "node:net";
import { Pool } from "pg";
import { alexSubject, runIdentityProvider, testClient } from "./hosted-identity-fixture";

const delay = (ms: number) => new Promise((done) => setTimeout(done, ms));
const random = () => randomBytes(32).toString("base64url");
async function unusedPort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function eventually<T>(work: () => Promise<T>) {
  for (let count = 0; count < 70; count++) {
    try {
      return await work();
    } catch {
      await delay(200);
    }
  }
  throw Error("The isolated hosted Archie fixture did not start.");
}
export default async function setup() {
  const dbName = "archie39-" + randomUUID().slice(0, 10);
  const adminPassword = random();
  const runtimePassword = random();
  const clientSecret = random();
  const appPort = await unusedPort();
  const appOrigin = "http://127.0.0.1:" + appPort;
  const identity = await runIdentityProvider(appOrigin, clientSecret);
  let web: ChildProcess | undefined;
  let partial: ChildProcess | undefined;
  let admin: Pool | undefined;
  let container = false;
  async function cleanup() {
    for (const child of [web, partial]) {
      if (!child?.pid) continue;
      // Each Next process belongs to this isolated fixture only.
      try {
        child.kill("SIGTERM");
      } catch {
        /* already exited */
      }
    }
    await identity.close();
    await admin?.end();
    if (container) execFileSync("docker", ["rm", "-f", dbName], { stdio: "ignore" });
  }

  try {
    execFileSync(
      "docker",
      [
        "run",
        "--rm",
        "-d",
        "--pull",
        "never",
        "--name",
        dbName,
        "--publish",
        "127.0.0.1::5432",
        "-e",
        "POSTGRES_PASSWORD",
        "-e",
        "POSTGRES_DB=archie",
        "postgres:16-alpine",
      ],
      { env: { ...process.env, POSTGRES_PASSWORD: adminPassword }, stdio: "ignore" },
    );
    container = true;
    const dbPort = Number(
      execFileSync("docker", ["port", dbName, "5432/tcp"], { encoding: "utf8" })
        .trim()
        .split(":")
        .at(-1),
    );
    admin = new Pool({
      host: "127.0.0.1",
      port: dbPort,
      user: "postgres",
      password: adminPassword,
      database: "archie",
      connectionTimeoutMillis: 1000,
    });
    const pg = admin;
    await eventually(async () => {
      await pg.query("SELECT 1");
    });
    const owner = randomUUID();
    const privateModel = randomUUID();
    for (const migration of readdirSync("apps/web/db/migrations").sort()) {
      await pg.query(readFileSync("apps/web/db/migrations/" + migration, "utf8"));
      if (migration === "001-private-accounts.sql") {
        await pg.query("INSERT INTO archie_owners VALUES ($1,$2,$3)", [
          owner,
          identity.origin,
          alexSubject,
        ]);
        await pg.query(
          "INSERT INTO archie_hosted_models (id,owner_id,name) VALUES ($1,$2,'Model A')",
          [privateModel, owner],
        );
      }
    }
    await pg.query(`CREATE ROLE archie_runtime LOGIN NOINHERIT PASSWORD '${runtimePassword}'`);
    await pg.query(readFileSync("apps/web/db/runtime-grants.sql", "utf8"));
    const migrated = await pg.query(
      "SELECT snapshot,revision FROM archie_hosted_models WHERE id=$1",
      [privateModel],
    );
    if (migrated.rows[0]?.snapshot?.name !== "Model A" || migrated.rows[0]?.revision !== "0")
      throw Error("The original model entry was not preserved by the migration.");
    let seeded = newModel("Model A");
    for (const [id, name, x] of [
      ["system-a", "System A", 250],
      ["system-b", "System B", 620],
    ] as const)
      seeded = applyIntent(seeded, {
        type: "addElement",
        diagramId: "context",
        element: { id, name, kind: "system", responsibility: "" },
        position: { x, y: 200 },
        focal: false,
      });
    await pg.query("UPDATE archie_hosted_models SET snapshot=$1 WHERE id=$2", [
      JSON.stringify(seeded),
      privateModel,
    ]);
    const supplied = {
      ARCHIE_WEB_MODE: "hosted",
      ARCHIE_LOOPBACK_IDENTITY_TEST: "1",
      ARCHIE_PUBLIC_ORIGIN: appOrigin,
      ARCHIE_OIDC_ISSUER: identity.origin,
      ARCHIE_OIDC_RECOVERY_URL: identity.origin + "/recover",
      ARCHIE_OIDC_CLIENT_ID: testClient,
      ARCHIE_OIDC_CLIENT_SECRET: clientSecret,
      ARCHIE_DATABASE_URL: `postgresql://archie_runtime:${runtimePassword}@127.0.0.1:${dbPort}/archie`,
      NEXT_TELEMETRY_DISABLED: "1",
    };
    function start(port: number, extra: Record<string, string>) {
      return spawn(
        process.execPath,
        [
          "../../node_modules/next/dist/bin/next",
          "start",
          "--hostname",
          "127.0.0.1",
          "--port",
          String(port),
        ],
        {
          cwd: "apps/web",
          env: { ...process.env, ...supplied, ...extra },
          stdio: "ignore",
        },
      );
    }
    web = start(appPort, {});
    const partialPort = await unusedPort();
    const partialOrigin = "http://127.0.0.1:" + partialPort;
    partial = start(partialPort, {
      ARCHIE_PUBLIC_ORIGIN: partialOrigin,
      ARCHIE_OIDC_CLIENT_SECRET: "",
    });
    for (const [origin, expected] of [
      [appOrigin, "Your architecture models"],
      [partialOrigin, "Private accounts are unavailable."],
    ]) {
      await eventually(async () => {
        const response = await fetch(origin);
        if (!(await response.text()).includes(expected)) throw Error("Hosted entry not ready.");
      });
    }
    if (process.env.ARCHIE_49_REHEARSAL === "1")
      process.env.ARCHIE_49_FIXTURE = JSON.stringify({ container: dbName, environment: supplied });
    process.env.ARCHIE_39_APP = appOrigin;
    process.env.ARCHIE_39_MODEL_A = privateModel;
    process.env.ARCHIE_39_UNCONFIGURED = partialOrigin;
    process.env.ARCHIE_39_PG_ADMIN = `postgresql://postgres:${adminPassword}@127.0.0.1:${dbPort}/archie`;
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
