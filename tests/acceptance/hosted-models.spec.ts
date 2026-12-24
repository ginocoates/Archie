import { createHash, randomUUID } from "node:crypto";
import { expect, test, type Page, type BrowserContext } from "@playwright/test";
import type { Intent } from "@archie/model/context";
import { Pool } from "pg";
import {
  canonicalJson,
  type HostedReceipt,
  type HostedSnapshot,
  type Envelope,
  type SavePayload,
} from "../../apps/web/src/hosted/model-contract";
import { card, heading, navigator } from "./support/shared-facts";
import { testNames, testPasswords } from "./support/hosted-identity-fixture";

const app = () => process.env.ARCHIE_39_APP!;
const modelA = () => process.env.ARCHIE_39_MODEL_A!;
const add = (id: string, name: string, x = 420): Intent => ({
  type: "addElement",
  diagramId: "context",
  element: { id, name, kind: "system", responsibility: "" },
  position: { x, y: 230 },
  focal: false,
});
function wire<T>(payload: T, requestId: string = randomUUID()): Envelope<T> {
  return {
    requestId,
    payload,
    payloadHash: createHash("sha256").update(canonicalJson(payload)).digest("hex"),
  };
}
function savePayload(branchId: string, baseRevision: number, ...intents: Intent[]): SavePayload {
  return {
    version: 1,
    branchId,
    baseRevision,
    actions: intents.map((intent) => ({ kind: "intent", intent })),
  };
}
function post(context: BrowserContext, path: string, csrf: string, data?: unknown) {
  return context.request.post(app() + path, {
    headers: { Origin: app(), "X-Archie-CSRF": csrf, "Content-Type": "application/json" },
    data,
  });
}
async function login(page: Page, name = testNames.alex, register = false) {
  await page.goto(app());
  await page
    .getByRole("button", { name: register ? "Create account" : "Sign in", exact: true })
    .click();
  await page.getByLabel("Username").fill(name);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page
    .getByRole("button", { name: register ? "Create provider account" : "Continue", exact: true })
    .click();
  await expect(heading(page, "Your model library")).toBeVisible();
  return page.locator('input[name="csrf"]').inputValue();
}
async function create(page: Page, title: string) {
  await page.getByRole("textbox", { name: "Model name" }).fill(title);
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  await expect(heading(page, "System context")).toBeVisible();
  return new URL(page.url()).pathname.split("/").at(-1)!;
}
async function stored(context: BrowserContext, id: string) {
  const result = await context.request.get(app() + "/api/models/" + id);
  expect(result.status()).toBe(200);
  return (await result.json()) as HostedSnapshot;
}
async function branch(context: BrowserContext, id: string, csrf: string) {
  const opened = await post(context, "/api/models/" + id + "/branch", csrf);
  expect(opened.status()).toBe(200);
  const { branchId } = (await opened.json()) as { branchId: string };
  return branchId;
}
const status = (page: Page) => page.locator(".editor-status-bar").getByRole("status");
async function rename(page: Page, id: string, title: string) {
  await card(page, id).press("Enter");
  const panel = navigator(page).locator(".properties");
  await panel.getByRole("textbox", { name: "Name", exact: true }).fill(title);
  await panel.getByLabel("Name", { exact: true }).press("Tab");
}
async function addOnCanvas(page: Page, title: string) {
  const response = page.waitForResponse(
    (reply) =>
      reply.request().method() === "POST" &&
      /\/api\/models\/[^/]+$/u.test(new URL(reply.url()).pathname),
  );
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  const saved = await response;
  expect(saved.status()).toBe(200);
  await expect(card(page, "system")).toContainText("Software System");
  await rename(page, "system", title);
  await expect(card(page, "system")).toContainText(title);
  await expect(status(page)).toHaveText("Saved");
}
async function editMenu(page: Page, name: RegExp) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  return page.getByRole("menu", { name: "Edit" }).getByRole("menuitem", { name });
}

test("create a named private model from an empty library and open its system context", async ({
  page,
}) => {
  await login(page, "model-builder", true);
  await expect(page.getByText("No models yet.")).toBeVisible();
  const id = await create(page, "New Model A");
  await expect(page.locator("svg.drawing")).toBeVisible();
  await expect(heading(page, "New Model A")).toBeVisible();
  await page.goto(app());
  await expect(page.getByRole("link", { name: "New Model A" })).toHaveAttribute(
    "href",
    "/models/" + id,
  );
});

test("open Model A, save System C, and reopen it with fresh history", async ({ browser, page }) => {
  await login(page);
  await page.getByRole("link", { name: "Model A", exact: true }).click();
  await expect(card(page, "system-a")).toContainText("System A");
  await expect(card(page, "system-b")).toContainText("System B");
  await addOnCanvas(page, "System C");
  await (await editMenu(page, /Undo Edit System C/)).click();
  await expect(card(page, "system")).toContainText("Software System");
  await (await editMenu(page, /Redo Edit System C/)).click();
  await expect(card(page, "system")).toContainText("System C");
  if (process.env.ARCHIE_MODEL_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_MODEL_SCREENSHOT });
  const fresh = await browser.newContext();
  try {
    const reopened = await fresh.newPage();
    await login(reopened);
    await reopened.getByRole("link", { name: "Model A", exact: true }).click();
    await expect(card(reopened, "system")).toContainText("System C");
    await expect(await editMenu(reopened, /^Undo$/)).toBeDisabled();
    await expect(reopened.getByRole("menuitem", { name: /^Redo$/ })).toBeDisabled();
  } finally {
    await fresh.close();
  }
});

test("private model reads and edits are unavailable to a signed-out visitor and a different owner", async ({
  browser,
  page,
  context,
}) => {
  await login(page);
  const before = await stored(context, modelA());
  const rival = await browser.newContext();
  const visitor = await browser.newContext();
  try {
    const b = await rival.newPage();
    const csrf = await login(b, testNames.bea);
    for (const subject of [rival, visitor]) {
      const data = await subject.request.get(app() + "/api/models/" + modelA());
      expect(data.status()).toBe(404);
      expect(await data.json()).toEqual({ error: "That model is not available." });
      expect(data.headers()["cache-control"]).toContain("no-store");
      const html = await subject.request.get(app() + "/models/" + modelA());
      expect(await html.text()).not.toContain("System A");
      const write = await post(
        subject,
        "/api/models/" + modelA(),
        csrf,
        wire(savePayload(randomUUID(), before.revision, add("denied-system", "Not admitted"))),
      );
      expect(write.status()).toBe(404);
    }
    expect(await stored(context, modelA())).toEqual(before);
  } finally {
    await Promise.all([rival.close(), visitor.close()]);
  }
});

test("a stale author session sees a conflict without overwriting a newer saved rename", async ({
  browser,
  page,
  context,
}) => {
  const csrf = await login(page);
  const id = await create(page, "Stale comparison");
  const seed = await post(
    context,
    "/api/models/" + id,
    csrf,
    wire(
      savePayload(
        await branch(context, id, csrf),
        0,
        add("system-a", "System A", 220),
        add("system-b", "System B", 620),
      ),
    ),
  );
  expect(seed.status()).toBe(200);
  await page.reload();
  await expect(card(page, "system-b")).toBeVisible();
  const newer = await browser.newContext();
  try {
    const second = await newer.newPage();
    await login(second);
    await second.getByRole("link", { name: "Stale comparison" }).click();
    await rename(second, "system-a", "Renamed System A");
    await expect(card(second, "system-a")).toContainText("Renamed System A");
    await rename(page, "system-b", "System D");
    await expect(page.getByRole("alertdialog")).toContainText("Revision conflict");
    const now = await stored(context, id);
    expect(now.model.elements.map(({ name }) => name)).toEqual(["Renamed System A", "System B"]);
    expect(now.revision).toBe(3);
  } finally {
    await newer.close();
  }
});

test("replay a lost response after a later edit, reject changed reuse, and create only once", async ({
  page,
  context,
}) => {
  const csrf = await login(page);
  const made = wire({ version: 1, name: "Replay results" });
  const firstCreate = await post(context, "/api/models", csrf, made);
  expect(firstCreate.status()).toBe(200);
  const first = (await firstCreate.json()) as HostedReceipt;
  const duplicate = await post(context, "/api/models", csrf, made);
  expect(await duplicate.json()).toEqual(first);
  const path = "/api/models/" + first.id;
  const editor = await branch(context, first.id, csrf);
  const request = wire(savePayload(editor, 0, add("first", "First")));
  // The transaction succeeds, but the browser deliberately never receives its response.
  let prior!: HostedReceipt;
  await page.route(app() + path, async (route) => {
    const committed = await route.fetch();
    expect(committed.status()).toBe(200);
    prior = (await committed.json()) as HostedReceipt;
    await route.abort();
  });
  const lost = await page.evaluate(
    async ({ url, csrfValue, body }) => {
      try {
        await fetch(url, {
          method: "POST",
          headers: { "X-Archie-CSRF": csrfValue, "Content-Type": "application/json" },
          body,
        });
        return false;
      } catch {
        return true;
      }
    },
    { url: app() + path, csrfValue: csrf, body: JSON.stringify(request) },
  );
  expect(lost).toBe(true);
  await page.unroute(app() + path);
  expect(prior.revision).toBe(1);
  const later = await post(
    context,
    path,
    csrf,
    wire(savePayload(editor, 1, add("later", "Later"))),
  );
  expect((await later.json()).revision).toBe(2);
  const repeated = await post(context, path, csrf, request);
  expect(await repeated.json()).toEqual(prior);
  const changed = await post(
    context,
    path,
    csrf,
    wire(savePayload(editor, 2, add("new", "Different")), request.requestId),
  );
  expect(changed.status()).toBe(409);
  expect((await stored(context, first.id)).model.elements.map((item) => item.id)).toEqual([
    "first",
    "later",
  ]);
});

test("the whole batch and receipt roll back on an invalid intent; valid actions advance individually", async ({
  page,
  context,
}) => {
  const csrf = await login(page);
  const id = await create(page, "Atomic batch");
  const editor = await branch(context, id, csrf);
  const path = "/api/models/" + id;
  const initial = await stored(context, id);
  const first = add("batch-a", "Batch A");
  const second = add("batch-b", "Batch B");
  const rejected = wire(
    savePayload(editor, 0, first, {
      type: "moveElement",
      diagramId: "context",
      elementId: "missing",
      position: { x: 80, y: 60 },
    }),
  );
  const admin = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  try {
    const failed = await post(context, path, csrf, rejected);
    expect(failed.status()).toBe(400);
    expect(await stored(context, id)).toEqual(initial);
    expect(
      (
        await admin.query(
          "SELECT 1 FROM archie_model_receipts WHERE model_id=$1 AND request_id=$2",
          [id, rejected.requestId],
        )
      ).rowCount,
    ).toBe(0);
    const valid = wire(savePayload(editor, 0, first, second));
    const accepted = await post(context, path, csrf, valid);
    expect((await accepted.json()).revision).toBe(2);
    const completed = await stored(context, id);
    expect(completed.model.elements.map(({ id: elementId }) => elementId)).toEqual([
      "batch-a",
      "batch-b",
    ]);
    const skipped = await post(
      context,
      path,
      csrf,
      wire({
        version: 1,
        baseRevision: 2,
        branchId: editor,
        actions: [{ kind: "undo", sourceReceipt: valid.requestId, model: initial.model }],
      }),
    );
    expect(skipped.status()).toBe(400);
    const third = wire(savePayload(editor, 2, add("batch-c", "Single action")));
    expect((await post(context, path, csrf, third)).status()).toBe(200);
    const fresh = await branch(context, id, csrf);
    const foreignUndo = await post(
      context,
      path,
      csrf,
      wire({
        version: 1,
        baseRevision: 3,
        branchId: fresh,
        actions: [{ kind: "undo", sourceReceipt: third.requestId, model: completed.model }],
      }),
    );
    expect(foreignUndo.status()).toBe(400);
    expect((await stored(context, id)).revision).toBe(3);
  } finally {
    await admin.end();
  }
});

test("do not admit a waiting writer once its authenticated session expires", async ({
  page,
  context,
}) => {
  const csrf = await login(page);
  const id = await create(page, "Expiry check");
  const editor = await branch(context, id, csrf);
  const admin = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  const lock = await admin.connect();
  const token = (await context.cookies(app())).find(
    ({ name }) => name === "archie-test-session",
  )!.value;
  const hash = createHash("sha256").update(token).digest("hex");
  try {
    await lock.query("BEGIN");
    await lock.query("SELECT id FROM archie_hosted_models WHERE id=$1 FOR UPDATE", [id]);
    const queued = post(
      context,
      "/api/models/" + id,
      csrf,
      wire(savePayload(editor, 0, add("late", "Too late"))),
    );
    await expect
      .poll(
        async () => {
          const { rows } = await admin.query<{ waiting: boolean }>(
            `SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='archie_runtime'
          AND wait_event_type='Lock' AND query LIKE 'SELECT id,revision,snapshot%FOR UPDATE') AS waiting`,
          );
          return rows[0].waiting;
        },
        { timeout: 3000 },
      )
      .toBe(true);
    await admin.query(
      "UPDATE archie_web_sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",
      [hash],
    );
    await lock.query("COMMIT");
    expect((await queued).status()).toBe(404);
    expect(
      (await admin.query("SELECT revision FROM archie_hosted_models WHERE id=$1", [id])).rows[0]
        .revision,
    ).toBe("0");
  } finally {
    await lock.query("ROLLBACK");
    lock.release();
    await admin.end();
  }
});

async function loseFirstReceipt(page: Page, url: string) {
  const sent: string[] = [];
  await page.route(url, async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    sent.push(route.request().postData()!);
    if (sent.length === 1) {
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      await route.abort();
    } else if (sent.length === 2) {
      await route.fulfill({ status: 404, json: { error: "That model is not available." } });
    } else {
      await route.continue();
    }
  });
  return sent;
}

test("the real editor retains its uncertain save when the automatic replay cannot be authorised", async ({
  page,
  context,
}) => {
  await login(page);
  const id = await create(page, "Uncertain editor save");
  const sent = await loseFirstReceipt(page, app() + "/api/models/" + id);
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  const alert = page.getByRole("alertdialog");
  await expect(alert).toContainText("Save result is still unknown");
  await expect(status(page)).not.toHaveText("Saved");
  await expect(card(page, "system")).toContainText("Software System");
  expect((await stored(context, id)).revision).toBe(1);
  await expect(alert.getByRole("button", { name: "Retry save" })).toBeEnabled();
  await alert.getByRole("button", { name: "Retry save" }).click();
  await expect(card(page, "system")).toContainText("Software System");
  await expect(status(page)).toHaveText("Saved");
  expect(sent).toEqual([sent[0], sent[0], sent[0]]);
  expect((await stored(context, id)).revision).toBe(1);
});

test("the create form preserves its request after an unknown commit and creates exactly one model", async ({
  page,
}) => {
  await login(page);
  const sent = await loseFirstReceipt(page, app() + "/api/models");
  await page.getByRole("textbox", { name: "Model name" }).fill("Uncertain creation");
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Save result is still unknown",
  );
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  await expect(heading(page, "Uncertain creation")).toBeVisible();
  expect(sent).toEqual([sent[0], sent[0], sent[0]]);
  await page.goto(app());
  await expect(page.getByRole("link", { name: "Uncertain creation", exact: true })).toHaveCount(1);
});
