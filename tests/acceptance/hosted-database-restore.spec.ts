import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { createHash, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { canonicalJson, type SavePayload } from "../../apps/web/src/hosted/model-contract";
import { testNames, testPasswords } from "./support/hosted-identity-fixture";

const source = () => process.env.ARCHIE_39_APP!;

async function signIn(page: Page, name: string) {
  await page.goto(source());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your model library" })).toBeVisible();
  return page.locator('input[name="csrf"]').inputValue();
}

async function startRestored() {
  const fixture = JSON.parse(process.env.ARCHIE_49_FIXTURE ?? "{}") as {
    container?: string;
    environment?: Record<string, string>;
  };
  const { container, environment } = fixture;
  // No externally supplied database host, database name or Docker arguments.
  if (!container || !/^archie39-[\da-f]{8}-[\da-f]$/u.test(container) || !environment)
    throw Error("Use the disposable Archie hosted fixture.");
  const database = "archie_restore";
  const dsn = new URL(environment.ARCHIE_DATABASE_URL);
  if (dsn.hostname !== "127.0.0.1" || dsn.pathname !== "/archie")
    throw Error("The backup fixture must be local.");
  const db = (...args: string[]) =>
    execFileSync("docker", ["exec", container, ...args], { stdio: "pipe" });
  db("createdb", "-U", "postgres", database);
  db("pg_dump", "-U", "postgres", "--format=custom", "-f", "/tmp/archie.backup", "archie");
  db(
    "pg_restore",
    "-U",
    "postgres",
    "--exit-on-error",
    "--single-transaction",
    "-d",
    database,
    "/tmp/archie.backup",
  );
  dsn.pathname = "/" + database;

  const reservation = createServer();
  await new Promise<void>((resolve) => reservation.listen(0, "127.0.0.1", resolve));
  const address = reservation.address();
  if (!address || typeof address === "string") throw Error("No isolated restore port.");
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error ? reject(error) : resolve())),
  );
  const origin = "http://127.0.0.1:" + address.port;
  const app = spawn(
    process.execPath,
    [
      "../../node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(address.port),
    ],
    {
      cwd: "apps/web",
      env: { ...process.env, ...environment, ARCHIE_DATABASE_URL: dsn.toString() },
      stdio: "ignore",
    },
  );
  const stop = async () => {
    if (app.exitCode !== null || app.signalCode !== null) return;
    const exited = once(app, "exit");
    app.kill("SIGTERM");
    await exited;
  };
  try {
    await expect
      .poll(async () => {
        try {
          return (await fetch(origin)).status;
        } catch {
          return null;
        }
      })
      .toBe(200);
    return { origin, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

test("restore a consistent private model and saved receipt into an isolated database", async ({
  page,
  browser,
  playwright,
}) => {
  const other = await browser.newContext();
  try {
    const csrf = await signIn(page, testNames.alex);
    const bea = await other.newPage();
    const foreignCsrf = await signIn(bea, testNames.bea);
    const id = process.env.ARCHIE_39_MODEL_A!;
    const path = "/api/models/" + id;
    const headers = (token: string) => ({
      Origin: source(),
      "X-Archie-CSRF": token,
      "Content-Type": "application/json",
    });
    const branch = await page.request.post(source() + path + "/branch", { headers: headers(csrf) });
    expect(branch.status()).toBe(200);
    const { branchId } = await branch.json();
    const requestToAdd = (baseRevision: number, id: string, name: string) => {
      const payload: SavePayload = {
        version: 1,
        baseRevision,
        branchId,
        actions: [
          {
            kind: "intent",
            intent: {
              type: "addElement",
              diagramId: "context",
              focal: false,
              position: { x: 420, y: 500 },
              element: { id, kind: "system", name, responsibility: "" },
            },
          },
        ],
      };
      return {
        requestId: randomUUID(),
        payloadHash: createHash("sha256").update(canonicalJson(payload)).digest("hex"),
        payload,
      };
    };
    const original = requestToAdd(0, "before-backup", "Before backup");
    const committed = await page.request.post(source() + path, {
      headers: headers(csrf),
      data: original,
    });
    expect(committed.status()).toBe(200);
    const receipt = await committed.json();
    const snapshot = await (await page.request.get(source() + path)).json();
    expect(snapshot.revision).toBe(1);

    const restored = await startRestored();
    try {
      const later = requestToAdd(1, "after-backup", "After backup");
      const changed = await page.request.post(source() + path, {
        headers: headers(csrf),
        data: later,
      });
      expect(changed.status()).toBe(200);
      const sourceLatest = await (await page.request.get(source() + path)).json();
      expect(sourceLatest.revision).toBe(2);
      expect(sourceLatest.model.elements.map(({ id }: { id: string }) => id)).toContain(
        "after-backup",
      );

      const ownerRead = await page.request.get(restored.origin + path);
      expect(ownerRead.status()).toBe(200);
      expect(await ownerRead.json()).toEqual(snapshot);

      const anon = await playwright.request.newContext();
      try {
        const unauthenticated = await anon.get(restored.origin + path);
        expect(unauthenticated.status()).toBe(404);
        const foreignRead = await bea.request.get(restored.origin + path);
        const foreignWrite = await bea.request.post(restored.origin + path, {
          headers: headers(foreignCsrf),
          data: later,
        });
        for (const denial of [foreignRead, foreignWrite]) {
          expect(denial.status()).toBe(404);
          expect(await denial.json()).toEqual(await unauthenticated.json());
        }
      } finally {
        await anon.dispose();
      }

      const retry = await page.request.post(restored.origin + path, {
        headers: headers(csrf),
        data: original,
      });
      expect(retry.status()).toBe(200);
      expect(await retry.json()).toEqual(receipt);
      expect(await (await page.request.get(restored.origin + path)).json()).toEqual(snapshot);

      // The cutover probe deliberately stays out of the routine restore rehearsal
      // until hosted writes support the fresh commit epoch in the architecture.
      if (process.env.ARCHIE_49_CHECK_CUTOVER === "1") {
        const grantReply = await page.request.post(restored.origin + path + "/branch", {
          headers: headers(csrf),
        });
        expect(grantReply.status()).toBe(200);
        const { branchId: grant } = await grantReply.json();
        const outcome = await page.request.post(restored.origin + path + "/recover", {
          headers: headers(csrf),
          data: { grant, request: later },
        });
        expect(outcome.status()).toBe(200);
        expect(
          (await outcome.json()).kind,
          "held pre-restore edit must not enter the restore",
        ).toBe("conflict");
        expect(await (await page.request.get(restored.origin + path)).json()).toEqual(snapshot);
      }
    } finally {
      await restored.stop();
    }
  } finally {
    await other.close();
  }
});
