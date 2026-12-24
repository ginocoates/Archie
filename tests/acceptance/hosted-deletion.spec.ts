import { createHash, randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { Pool } from "pg";
import type { HostedDeletionReview } from "../../apps/web/src/hosted/deletion-contract";
import {
  canonicalJson,
  type HostedReceipt,
  type HostedSnapshot,
} from "../../apps/web/src/hosted/model-contract";
import { replayHostedDestination } from "../../apps/web/src/hosted/model-store";
import { testNames, testPasswords } from "./support/hosted-identity-fixture";

const app = () => process.env.ARCHIE_39_APP!;
const modelA = () => process.env.ARCHIE_39_MODEL_A!;
const envelope = (payload: unknown) => ({
  requestId: randomUUID(),
  payload,
  payloadHash: createHash("sha256").update(canonicalJson(payload)).digest("hex"),
});
const post = (context: BrowserContext, idAndRoute: string, csrf: string, data?: unknown) =>
  context.request.post(app() + "/api/models" + idAndRoute, {
    headers: { Origin: app(), "X-Archie-CSRF": csrf, "Content-Type": "application/json" },
    data,
  });
const command = (context: BrowserContext, id: string, csrf: string, data: unknown) =>
  post(context, "/" + id + "/deletion", csrf, data);
const retrieve = (context: BrowserContext, id: string) =>
  context.request.get(app() + "/api/models/" + id);
async function stored(context: BrowserContext, id: string) {
  const response = await retrieve(context, id);
  expect(response.status()).toBe(200);
  return (await response.json()) as HostedSnapshot;
}
async function login(page: Page, account = testNames.alex) {
  await page.goto(app());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(account);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your model library" })).toBeVisible();
  return page.locator('input[name="csrf"]').inputValue();
}
async function create(context: BrowserContext, csrf: string, name: string) {
  const request = envelope({ version: 1, name });
  const response = await post(context, "", csrf, request);
  expect(response.status()).toBe(200);
  const receipt = (await response.json()) as HostedReceipt;
  return { request, receipt };
}
async function draw(
  context: BrowserContext,
  id: string,
  csrf: string,
  base: number,
  ...names: string[]
) {
  const opened = await post(context, "/" + id + "/branch", csrf);
  expect(opened.status()).toBe(200);
  const { branchId } = (await opened.json()) as { branchId: string };
  const request = envelope({
    version: 1,
    baseRevision: base,
    branchId,
    actions: names.map((title) => ({ kind: "intent", intent: { type: "addDeployment", title } })),
  });
  const result = await post(context, "/" + id, csrf, request);
  expect(result.status()).toBe(200);
  return request;
}
async function openPreview(page: Page, name: string) {
  await page.getByRole("button", { name: "Delete " + name, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Delete " + name + "?" });
  await expect(dialog).toBeVisible();
  return dialog;
}
async function preview(context: BrowserContext, id: string, csrf: string) {
  const response = await command(context, id, csrf, { kind: "preview" });
  expect(response.status()).toBe(200);
  return (await response.json()) as HostedDeletionReview;
}

test("preview the exact drawings and cancel without changing Model A", async ({
  page,
  context,
}) => {
  const csrf = await login(page);
  const latest = await stored(context, modelA());
  await draw(context, modelA(), csrf, latest.revision, "View A", "Environment B");
  const before = await stored(context, modelA());
  const review = await openPreview(page, "Model A");
  const listed = review.getByRole("list", { name: "Drawings to delete" });
  await expect(listed.getByText("View A", { exact: true })).toBeVisible();
  await expect(listed.getByText("Environment B", { exact: true })).toBeVisible();
  await expect(review.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await expect(review).toHaveCSS("color", "rgb(244, 239, 226)");
  await expect(review).toHaveCSS("background-color", "rgb(36, 38, 41)");
  expect(await stored(context, modelA())).toEqual(before);
  if (process.env.ARCHIE_DELETE_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_DELETE_SCREENSHOT });
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(review).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Model A", exact: true })).toBeVisible();
  expect(await stored(context, modelA())).toEqual(before);
});

test("confirmed removal deletes only that model; late creation and save receipts cannot resurrect it", async ({
  page,
  context,
}) => {
  const csrf = await login(page);
  const target = await create(context, csrf, "Model A for removal");
  const id = target.receipt.id;
  const keep = (await create(context, csrf, "Model B")).receipt.id;
  const lateSave = await draw(context, id, csrf, 0, "View A", "Environment B");
  const before = await stored(context, keep);
  await page.reload();
  const dialog = await openPreview(page, "Model A for removal");
  await dialog.getByRole("button", { name: "Delete model", exact: true }).click();
  await expect(page.getByRole("link", { name: "Model A for removal", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Model B", exact: true })).toBeVisible();
  expect((await retrieve(context, id)).status()).toBe(404);
  expect(await stored(context, keep)).toEqual(before);
  expect((await post(context, "/" + id, csrf, lateSave)).status()).toBe(404);
  expect((await post(context, "", csrf, target.request)).status()).toBe(404);

  // The destination guard used for creation is also the gate for future copy
  // receipts. Exercise it with the same persisted destination tuple, using
  // the app role against the real, now-missing row.
  const admin = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  const queried = await admin.connect();
  try {
    const old = (
      await queried.query(
        "SELECT * FROM archie_model_receipts WHERE model_id=$1 AND operation='create' AND request_id=$2",
        [id, target.request.requestId],
      )
    ).rows[0];
    expect(old.model_id).toBe(id);
    const session = (await context.cookies(app())).find(
      ({ name }) => name === "archie-test-session",
    )!;
    await queried.query("BEGIN");
    await queried.query("SET LOCAL ROLE archie_runtime");
    const hash = createHash("sha256").update(session.value).digest("hex");
    await expect(
      replayHostedDestination(
        queried,
        { hash, csrf },
        old.owner_id,
        old,
        target.request.payloadHash,
      ),
    ).rejects.toThrow("That model is not available.");
    expect((await retrieve(context, id)).status()).toBe(404);
  } finally {
    await queried.query("ROLLBACK");
    queried.release();
    await admin.end();
  }
});

test("a review cannot move to another model, another owner, or a newer revision", async ({
  page,
  context,
  browser,
}) => {
  const csrf = await login(page);
  const a = (await create(context, csrf, "Reviewed A")).receipt.id;
  const b = (await create(context, csrf, "Reviewed B")).receipt.id;
  const exact = await preview(context, a, csrf);
  const pair = { kind: "confirm", token: exact.token };
  expect((await command(context, b, csrf, pair)).status()).toBe(409);
  const other = await browser.newContext();
  try {
    const otherCsrf = await login(await other.newPage(), testNames.bea);
    expect((await command(other, a, otherCsrf, pair)).status()).toBe(404);
    await draw(context, a, csrf, exact.revision, "New drawing after review");
    const stale = await command(context, a, csrf, pair);
    expect(stale.status()).toBe(409);
    expect((await stale.json()).error).toContain("model changed");
    const latest = await stored(context, a);
    expect(latest.model.diagrams.some(({ title }) => title === "New drawing after review")).toBe(
      true,
    );
    const fresh = await preview(context, a, csrf);
    expect((await command(context, a, csrf, { kind: "cancel", token: fresh.token })).status()).toBe(
      200,
    );
    expect(
      (await command(context, a, csrf, { kind: "confirm", token: fresh.token })).status(),
    ).toBe(409);
    expect(await stored(context, a)).toEqual(latest);
    expect((await stored(context, b)).revision).toBe(0);
  } finally {
    await other.close();
  }
});

test("pending or unresolved confirmation cannot be cancelled; exact retry proves deletion without removing Model B", async ({
  page,
  context,
}) => {
  const csrf = await login(page);
  const a = (await create(context, csrf, "Uncertain removal")).receipt.id;
  const b = (await create(context, csrf, "Model B stays")).receipt.id;
  await page.reload();
  const dialog = await openPreview(page, "Uncertain removal");
  let signal!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    signal = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const attempts: string[] = [];
  await page.route(app() + "/api/models/" + a + "/deletion", async (route) => {
    const body = route.request().postData() ?? "";
    if (JSON.parse(body).kind !== "confirm") return route.continue();
    attempts.push(body);
    if (attempts.length === 1) {
      signal();
      await held;
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      await route.abort();
    } else if (attempts.length === 2) {
      await route.fulfill({ status: 404, json: { error: "That model is not available." } });
    } else await route.continue();
  });
  try {
    await dialog.getByRole("button", { name: "Delete model", exact: true }).click();
    await entered;
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    expect((await retrieve(context, a)).status()).toBe(200);
    release();
    await expect(dialog.getByRole("alert")).toContainText("Deletion has not been verified");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    expect((await retrieve(context, a)).status()).toBe(404);
    await dialog.getByRole("button", { name: "Retry confirmation" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Model B stays", exact: true })).toBeVisible();
    expect(attempts).toEqual([attempts[0], attempts[0], attempts[0]]);
    expect((await retrieve(context, b)).status()).toBe(200);
    const token = JSON.parse(attempts[0]).token;
    const looked = await command(context, a, csrf, { kind: "confirm", token });
    expect(looked.status()).toBe(200);
    expect(await looked.json()).toMatchObject({ deleted: true, modelId: a });
    expect(
      (await command(context, a, csrf, { kind: "confirm", token: "a".repeat(43) })).status(),
    ).toBe(404);
  } finally {
    release();
  }
});
