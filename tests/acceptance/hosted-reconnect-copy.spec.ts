import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { Pool } from "pg";
import { newModel } from "@archie/model/context";
import { canonicalJson, type ModelAction } from "../../apps/web/src/hosted/model-contract";
import { card, heading, navigator } from "./support/shared-facts";
import { testNames, testPasswords } from "./support/hosted-identity-fixture";

const app = () => process.env.ARCHIE_39_APP!;
const route = (id: string) => app() + "/api/models/" + id;
const copyRoute = () => app() + "/api/models/recovered-copy";
const pageUrl = (id: string) => app() + "/models/" + id;
const status = (page: Page) => page.locator(".editor-status-bar").getByRole("status");
const panel = (page: Page) => page.getByRole("complementary", { name: "Hosted recovery" });
const checksum = (payload: unknown) =>
  createHash("sha256").update(canonicalJson(payload)).digest("hex");
const envelope = (payload: unknown) => ({
  requestId: randomUUID(),
  payloadHash: checksum(payload),
  payload,
});
type Persisted = {
  id: string;
  revision: string;
  snapshot: { elements: { id: string; name: string }[] };
};
async function query<T extends object>(sql: string, args: unknown[]): Promise<T[]> {
  const db = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  try {
    return (await db.query<T>(sql, args)).rows;
  } finally {
    await db.end();
  }
}
async function stored(id: string) {
  return (
    await query<Persisted>("SELECT id,revision,snapshot FROM archie_hosted_models WHERE id=$1", [
      id,
    ])
  )[0];
}
async function count(name: string) {
  return (
    await query<{ count: string }>("SELECT count(*) FROM archie_hosted_models WHERE name=$1", [
      name,
    ])
  )[0].count;
}
const names = async (id: string) => (await stored(id)).snapshot.elements.map(({ name }) => name);
async function login(page: Page, user = testNames.alex) {
  await page.goto(app());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(user);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(heading(page, "Your model library")).toBeVisible();
}
async function csrf(context: BrowserContext) {
  const response = await context.request.get(app() + "/api/hosted-binding?write=1");
  expect(response.ok()).toBe(true);
  return (await response.json()).csrf as string;
}
const headers = (token: string) => ({ origin: app(), "x-archie-csrf": token });
async function grant(context: BrowserContext, id: string, token: string) {
  const reply = await context.request.post(route(id) + "/branch", { headers: headers(token) });
  expect(reply.ok()).toBe(true);
  return (await reply.json()).branchId as string;
}
async function create(page: Page, title: string) {
  await page.getByRole("textbox", { name: "Model name" }).fill(title);
  await page.getByRole("button", { name: "Create model" }).click();
  await expect(heading(page, "System context")).toBeVisible();
  await expect(page.getByText("Offline recovery ready", { exact: true })).toBeAttached();
  return new URL(page.url()).pathname.split("/").at(-1)!;
}
async function add(page: Page, count = 1) {
  const id = count === 1 ? "system" : "system-" + count;
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, id)).toContainText("Software System");
  return id;
}
async function rename(page: Page, id: string, name: string) {
  await card(page, id).press("Enter");
  const properties = navigator(page).locator(".properties");
  await properties.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await properties.getByLabel("Name", { exact: true }).press("Tab");
  await expect(card(page, id)).toContainText(name);
}
async function offlineEdit(page: Page, context: BrowserContext, name = "System B") {
  await context.setOffline(true);
  const id = await add(page);
  await rename(page, id, name);
  await expect(status(page)).toHaveText("Pending in this browser");
}
function addIntent(name: string): ModelAction {
  return {
    kind: "intent",
    intent: {
      type: "addElement",
      element: {
        id: name.toLowerCase().replace(/ /gu, "-"),
        kind: "system",
        name,
        responsibility: "",
      },
      diagramId: "context",
      focal: false,
      position: { x: 200, y: 140 },
    },
  };
}
async function anotherWriter(context: BrowserContext, id: string, name: string) {
  const token = await csrf(context);
  const branchId = await grant(context, id, token);
  const current = await stored(id);
  const reply = await context.request.post(route(id), {
    headers: headers(token),
    data: envelope({
      version: 1,
      baseRevision: Number(current.revision),
      branchId,
      actions: [addIntent(name)],
    }),
  });
  expect(reply.status()).toBe(200);
}
async function conflict(page: Page, context: BrowserContext, id: string) {
  await offlineEdit(page, context);
  // APIRequestContext shares cookies but is not affected by browser network emulation.
  await anotherWriter(context, id, "System D");
  await context.setOffline(false);
  await expect(panel(page).getByText("Reconnect conflict", { exact: true })).toBeVisible();
  await expect(card(page, "system")).toContainText("System B");
  expect(await names(id)).toEqual(["System D"]);
}
async function startCopy(page: Page, name: string) {
  await panel(page).getByRole("button", { name: "Save recovered copy…" }).click();
  const dialog = page.getByRole("dialog", { name: "Save recovered copy" });
  await dialog.getByRole("textbox", { name: "Model name" }).fill(name);
  await dialog.getByRole("button", { name: "Save copy" }).click();
}
function gate() {
  let open!: () => void, observed!: () => void;
  return {
    release: () => open(),
    reached: () => observed(),
    waiting: new Promise<void>((resolve) => {
      open = resolve;
    }),
    seen: new Promise<void>((resolve) => {
      observed = resolve;
    }),
  };
}

test("same-session reconnect preserves individual Undo and Redo for a saved recovery batch", async ({
  page,
  context,
}) => {
  await login(page);
  const id = await create(page, "Reconnect history");
  await add(page);
  await expect(status(page)).toHaveText("Saved");
  await context.setOffline(true);
  await rename(page, "system", "First offline edit");
  await rename(page, "system", "Second offline edit");
  await expect(status(page)).toHaveText("Pending in this browser");
  const flight = page.waitForRequest((request) => request.url() === route(id) + "/recover");
  await context.setOffline(false);
  const recovered = (await flight).postDataJSON().request;
  expect(recovered.payload.actions).toHaveLength(2);
  await expect(status(page)).toHaveText("Saved");
  const current = await stored(id);
  expect(current.revision).toBe("3");

  // An index from the same batch must match the current snapshot and the
  // originally authorised branch, not just an authentic receipt ID.
  const token = await csrf(context);
  const otherBranch = await grant(context, id, token);
  const previous = {
    ...current.snapshot,
    elements: current.snapshot.elements.map((item) =>
      item.id === "system" ? { ...item, name: "First offline edit" } : item,
    ),
  };
  for (const [branchId, sourceAction] of [
    [recovered.payload.branchId, 0],
    [recovered.payload.branchId, 31],
    [otherBranch, 1],
  ] as const) {
    const response = await context.request.post(route(id), {
      headers: headers(token),
      data: envelope({
        version: 1,
        baseRevision: 3,
        branchId,
        actions: [
          { kind: "undo", sourceReceipt: recovered.requestId, sourceAction, model: previous },
        ],
      }),
    });
    expect(response.status()).toBe(400);
  }
  expect((await stored(id)).revision).toBe("3");

  async function history(command: RegExp, expected: string[], revision: string) {
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: command }).click();
    await expect(status(page)).toHaveText("Saved");
    expect(await names(id)).toEqual(expected);
    expect((await stored(id)).revision).toBe(revision);
  }

  await history(/^Undo Edit /, ["First offline edit"], "4");
  await history(/^Undo Edit /, ["Software System"], "5");
  await history(/^Undo Add /, [], "6");
  await history(/^Redo Add /, ["Software System"], "7");
  await history(/^Redo Edit /, ["First offline edit"], "8");
  await history(/^Redo Edit /, ["Second offline edit"], "9");
});

test("Undo after reconnect can save from the cached offline shell", async ({ page, context }) => {
  await login(page);
  const id = await create(page, "Offline shell history");
  await offlineEdit(page, context);
  await page.close();

  const resumed = await context.newPage();
  await resumed.goto(pageUrl(id));
  await resumed.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(card(resumed, "system")).toContainText("System B");
  await expect(status(resumed)).toHaveText("Pending in this browser");
  await context.setOffline(false);
  await expect(status(resumed)).toHaveText("Saved");
  expect((await stored(id)).revision).toBe("2");

  await resumed.getByRole("button", { name: "Edit", exact: true }).click();
  await resumed.getByRole("menuitem", { name: /^Undo Edit / }).click();
  await expect(status(resumed)).toHaveText("Saved");
  expect((await stored(id)).revision).toBe("3");
  expect(await names(id)).toEqual(["Software System"]);
});

test("reconnect saves a frozen prefix, then the edit made while its receipt is delayed", async ({
  page,
  context,
}) => {
  await login(page);
  const id = await create(page, "Reconnect prefix");
  await offlineEdit(page, context);
  expect(await names(id)).toEqual([]);
  const first = gate();
  const requests: unknown[] = [];
  await page.route(route(id) + "/recover", async (intercept) => {
    const sent = intercept.request().postDataJSON();
    requests.push(sent.request);
    if (requests.length !== 1) return intercept.continue();
    const reply = await intercept.fetch();
    expect(reply.status()).toBe(200);
    first.reached();
    await first.waiting;
    await intercept.fulfill({ response: reply });
  });
  try {
    await context.setOffline(false);
    await first.seen;
    expect(await names(id)).toEqual(["System B"]);
    await rename(page, "system", "System B refined");
    await expect(status(page)).toHaveText("Pending in this browser");
    first.release();
    await expect(status(page)).toHaveText("Saved");
    expect(await names(id)).toEqual(["System B refined"]);
    expect((await stored(id)).revision).toBe("3");
    expect(requests).toHaveLength(2);
  } finally {
    first.release();
  }
});

test("conflict preserves the original and explicitly saves a separate named model", async ({
  page,
  context,
}) => {
  await login(page);
  const id = await create(page, "Conflict original");
  await conflict(page, context, id);
  await expect(panel(page)).toBeInViewport({ ratio: 1 });
  if (process.env.ARCHIE_43_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_43_SCREENSHOT });
  await startCopy(page, "Conflict copy");
  await expect(panel(page).getByText("Recovered copy saved")).toBeVisible();
  await expect(page).toHaveURL(pageUrl(id));
  expect(await names(id)).toEqual(["System D"]);
  const destination = (
    await query<{ id: string }>("SELECT id FROM archie_hosted_models WHERE name=$1", [
      "Conflict copy",
    ])
  )[0].id;
  expect(await names(destination)).toEqual(["System B"]);
  await panel(page).getByRole("link", { name: "Open copy" }).click();
  await expect(page).toHaveURL(pageUrl(destination));
  await expect(card(page, "system")).toContainText("System B");
});

test("a dropped save receipt is reconciled after reopening without resending a new action", async ({
  page,
  context,
}) => {
  await login(page);
  const id = await create(page, "Lost save");
  await offlineEdit(page, context);
  let original: unknown;
  await page.route(
    route(id) + "/recover",
    async (intercept) => {
      original = intercept.request().postDataJSON().request;
      expect((await intercept.fetch()).status()).toBe(200);
      await intercept.abort();
    },
    { times: 1 },
  );
  await context.setOffline(false);
  await expect(panel(page).getByText("Save result unconfirmed")).toBeVisible();
  expect(await names(id)).toEqual(["System B"]);
  expect((await stored(id)).revision).toBe("2");
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(app());
  reopened.once("dialog", (dialog) => dialog.accept());
  await reopened.getByRole("button", { name: "Sign out" }).click();
  await expect(reopened.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await login(reopened);
  const replay = reopened.waitForRequest(route(id) + "/recover");
  await reopened.goto(pageUrl(id));
  await reopened.getByRole("button", { name: "Resume draft 1" }).click();
  expect((await replay).postDataJSON().request).toEqual(original);
  await expect(status(reopened)).toHaveText("Saved");
  expect((await stored(id)).revision).toBe("2");
});

test("wrong copy receipts do not settle; frozen work can be exported or continued independently", async ({
  page,
  context,
}) => {
  await login(page);
  const id = await create(page, "Fork original");
  await conflict(page, context, id);
  const hold = gate();
  let envelopeSent: unknown;
  await page.route(
    copyRoute(),
    async (intercept) => {
      envelopeSent = intercept.request().postDataJSON();
      const reply = await intercept.fetch();
      const body = await reply.json();
      expect(body.kind).toBe("copied");
      hold.reached();
      await hold.waiting;
      await intercept.fulfill({ response: reply, json: { ...body, id: randomUUID() } });
    },
    { times: 1 },
  );
  try {
    await startCopy(page, "Forked recovery");
    await hold.seen;
    await expect(panel(page).getByText("Recovered copy pending")).toBeVisible();
    const download = page.waitForEvent("download");
    await panel(page).getByRole("button", { name: "Export editable YAML" }).click();
    expect(await readFile((await (await download).path())!, "utf8")).toContain("System B");
    await panel(page).getByRole("button", { name: "Continue as a local draft" }).click();
    await expect(panel(page).getByText("Local draft", { exact: true })).toBeVisible();
    await rename(page, "system", "Local later work");
    hold.release();
    const reopened = await context.newPage();
    const replay = reopened.waitForRequest(copyRoute());
    await reopened.goto(pageUrl(id));
    await reopened.getByRole("button", { name: "Resume draft 1" }).click();
    expect((await replay).postDataJSON()).toEqual(envelopeSent);
    await expect(panel(reopened).getByText("Recovered copy saved")).toBeVisible();
    expect(await count("Forked recovery")).toBe("1");
    expect(await count("Local later work")).toBe("0");
    await expect(card(page, "system")).toContainText("Local later work");
    expect(await names(id)).toEqual(["System D"]);
  } finally {
    hold.release();
  }
});

test("a committed destination deleted before retry does not return or consume the local drawing", async ({
  page,
  context,
}) => {
  await login(page);
  const id = await create(page, "Deleted destination source");
  await conflict(page, context, id);
  let copyId = "";
  await page.route(
    copyRoute(),
    async (intercept) => {
      const response = await intercept.fetch();
      const result = await response.json();
      expect(result.kind).toBe("copied");
      copyId = result.id;
      await intercept.abort();
    },
    { times: 1 },
  );
  await startCopy(page, "Delete recovery copy");
  await expect(panel(page).getByText(/copy result is unconfirmed/)).toBeVisible();
  const library = await context.newPage();
  await library.goto(app());
  const row = library.getByRole("listitem").filter({ hasText: "Delete recovery copy" });
  await row.getByRole("button", { name: /delete/i }).click();
  await library
    .getByRole("dialog")
    .getByRole("button", { name: "Delete model", exact: true })
    .click();
  await expect(row).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Check copy" }).click();
  await expect(panel(page).getByText(/copy was deleted/)).toBeVisible();
  await expect(card(page, "system")).toContainText("System B");
  expect(await stored(copyId)).toBeUndefined();
  await startCopy(page, "Replacement recovery copy");
  await expect(panel(page).getByText("Recovered copy saved")).toBeVisible();
  expect(await count("Delete recovery copy")).toBe("0");
  expect(await count("Replacement recovery copy")).toBe("1");
});

test("an old save requires a fresh scoped grant; terminal conflicts fence ordinary duplicates", async ({
  page,
  context,
  browser,
}) => {
  await login(page);
  const id = await create(page, "Scoped recovery grant");
  const other = await browser.newContext();
  try {
    const bea = await other.newPage();
    await login(bea, testNames.bea);
    const foreign = await create(bea, "Foreign grant model");
    const foreignGrant = await grant(other, foreign, await csrf(other));
    const token = await csrf(context);
    const branchId = await grant(context, id, token);
    const request = envelope({
      version: 1,
      baseRevision: 0,
      branchId,
      actions: [addIntent("Local Pending")],
    });
    for (const wrong of [randomUUID(), foreignGrant])
      expect(
        (
          await context.request.post(route(id) + "/recover", {
            headers: headers(token),
            data: { grant: wrong, request },
          })
        ).status(),
      ).toBe(404);
    expect(await names(id)).toEqual([]);
    await anotherWriter(context, id, "Server version");
    const fresh = await grant(context, id, token);
    const [checked, duplicate] = await Promise.all([
      context.request.post(route(id) + "/recover", {
        headers: headers(token),
        data: { grant: fresh, request },
      }),
      context.request.post(route(id), { headers: headers(token), data: request }),
    ]);
    expect(duplicate.status()).toBe(409);
    expect(await checked.json()).toMatchObject({
      kind: "conflict",
      requestId: request.requestId,
      payloadHash: request.payloadHash,
    });
    const rows = await query<{ observed_revision: string }>(
      "SELECT observed_revision FROM archie_recovery_save_stops WHERE request_id=$1",
      [request.requestId],
    );
    expect(rows).toEqual([{ observed_revision: "1" }]);
    expect(await names(id)).toEqual(["Server version"]);
  } finally {
    await other.close();
  }
});

test("a resumed writer fences the former tab before it can dispatch a pending upload", async ({
  page,
  context,
}) => {
  await login(page);
  const id = await create(page, "Fenced reconnect");
  await offlineEdit(page, context);
  const hold = gate();
  const oldRequests: unknown[] = [];
  await page.route(
    route(id) + "/branch",
    async (intercept) => {
      const reply = await intercept.fetch();
      expect(reply.status()).toBe(200);
      hold.reached();
      await hold.waiting;
      await intercept.fulfill({ response: reply });
    },
    { times: 1 },
  );
  await page.route(route(id) + "/recover", (intercept) => {
    oldRequests.push(intercept.request().postDataJSON());
    return intercept.continue();
  });
  try {
    await context.setOffline(false);
    await hold.seen;
    const resumed = await context.newPage();
    await resumed.goto(pageUrl(id));
    await resumed.getByRole("button", { name: "Resume draft 1" }).click();
    await expect(status(resumed)).toHaveText("Saved");
    hold.release();
    await expect(card(page, "system")).toHaveCount(0);
    expect(oldRequests).toEqual([]);
    expect(await names(id)).toEqual(["System B"]);
    expect((await stored(id)).revision).toBe("2");
  } finally {
    hold.release();
  }
});

test("concurrent identical copies create one destination and coexist with ordinary writes", async ({
  page,
  context,
}) => {
  await login(page);
  const token = await csrf(context);
  const id = randomUUID();
  const request = envelope({
    version: 1,
    sourceId: null,
    branchId: randomUUID(),
    copiedThrough: 0,
    destinationId: id,
    model: newModel("Concurrent recovered copy"),
  });
  const submit = (data: unknown = request) =>
    context.request.post(copyRoute(), { headers: headers(token), data });
  const [first, duplicate] = await Promise.all([submit(), submit()]);
  expect(first.status()).toBe(200);
  expect(await duplicate.json()).toEqual(await first.json());
  expect(await count("Concurrent recovered copy")).toBe("1");
  const branchId = await grant(context, id, token);
  const edit = envelope({
    version: 1,
    baseRevision: 0,
    branchId,
    actions: [addIntent("Later hosted edit")],
  });
  const [current, replay] = await Promise.all([
    context.request.post(route(id), { headers: headers(token), data: edit }),
    submit(),
  ]);
  expect(current.status()).toBe(200);
  expect(await replay.json()).toMatchObject({ kind: "copied", id });
  expect(await names(id)).toEqual(["Later hosted edit"]);
  const alternate = envelope({
    ...(request.payload as object),
    model: newModel("Cannot reassign"),
  });
  expect(await (await submit(alternate)).json()).toMatchObject({ kind: "stopped", id });
  expect(await count("Cannot reassign")).toBe("0");
});

async function deleteReview(library: Page, title: string) {
  await library.goto(app());
  const row = library.getByRole("listitem").filter({ hasText: title });
  await row.getByRole("button", { name: /delete/i }).click();
  const confirm = library
    .getByRole("dialog")
    .getByRole("button", { name: "Delete model", exact: true });
  await expect(confirm).toBeVisible();
  return { row, confirm };
}

test("a local draft reopens independently online and offline after another session deletes its source", async ({
  page,
  context,
  browser,
}) => {
  const title = "Original removed elsewhere";
  await login(page);
  const id = await create(page, title);
  await conflict(page, context, id);
  await page.route(copyRoute(), (intercept) => intercept.abort());
  await startCopy(page, "Independent before deletion");
  await expect(panel(page).getByText(/result is unconfirmed/)).toBeVisible();
  await panel(page).getByRole("button", { name: "Continue as a local draft" }).click();
  await expect(panel(page).getByText("Local draft", { exact: true })).toBeVisible();
  await rename(page, "system", "Independent System B");
  const draftUrl = page.url();
  expect(draftUrl).toMatch(/\/archie-offline\/v1#draft-/u);
  await page.close();
  const other = await browser.newContext();
  try {
    const otherLibrary = await other.newPage();
    await login(otherLibrary);
    const { row, confirm } = await deleteReview(otherLibrary, title);
    await confirm.click();
    await expect(row).toHaveCount(0);
    expect(await stored(id)).toBeUndefined();
  } finally {
    await other.close();
  }
  const online = await context.newPage();
  await online.goto(app());
  await online
    .getByRole("region", { name: "Local drafts" })
    .getByRole("link", { name: "Independent before deletion" })
    .click();
  await expect(online).toHaveURL(draftUrl);
  await online.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(card(online, "system")).toContainText("Independent System B");
  await context.setOffline(true);
  await online.close();
  const offline = await context.newPage();
  await offline.goto(draftUrl);
  await offline.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(card(offline, "system")).toContainText("Independent System B");
  expect(await count("Independent before deletion")).toBe("0");
});

test("a reviewed deletion cannot dispatch once another tab freezes a recovered copy", async ({
  page,
  context,
}) => {
  const title = "Copy reservation wins";
  await login(page);
  const id = await create(page, title);
  await conflict(page, context, id);
  const library = await context.newPage();
  const { confirm } = await deleteReview(library, title);
  let confirmations = 0;
  await library.route(route(id) + "/deletion", (intercept) => {
    if (intercept.request().postDataJSON().kind === "confirm") confirmations++;
    return intercept.continue();
  });
  await page.route(copyRoute(), (intercept) => intercept.abort());
  await startCopy(page, "Frozen before deletion");
  await expect(panel(page).getByText("Recovered copy pending")).toBeVisible();
  await confirm.click();
  await expect(library.getByRole("dialog").getByText(/recovered copy is pending/)).toBeVisible();
  expect(confirmations).toBe(0);
  expect(await names(id)).toEqual(["System D"]);
});

test("a pending deletion reserves its model before dispatch and refuses a concurrent copy freeze", async ({
  page,
  context,
}) => {
  const title = "Delete reservation wins";
  await login(page);
  const id = await create(page, title);
  await conflict(page, context, id);
  const library = await context.newPage();
  const { confirm, row } = await deleteReview(library, title);
  const hold = gate();
  let copies = 0;
  await page.route(copyRoute(), (intercept) => {
    copies++;
    return intercept.continue();
  });
  await library.route(route(id) + "/deletion", async (intercept) => {
    if (intercept.request().postDataJSON().kind !== "confirm") return intercept.continue();
    hold.reached();
    await hold.waiting;
    await intercept.continue();
  });
  try {
    await confirm.click({ noWaitAfter: true });
    await hold.seen;
    await startCopy(page, "Must not dispatch");
    await expect(panel(page).getByRole("alert")).toContainText("A deletion is being checked");
    await expect(card(page, "system")).toContainText("System B");
    expect(copies).toBe(0);
    hold.release();
    await expect(row).toHaveCount(0);
  } finally {
    hold.release();
  }
});

test("after a no-commit deletion loses its tab, the owner can keep the model and unlock copying", async ({
  page,
  context,
}) => {
  const title = "Interrupted deletion";
  await login(page);
  const id = await create(page, title);
  await conflict(page, context, id);
  const library = await context.newPage();
  const { confirm } = await deleteReview(library, title);
  let withheld: unknown;
  await library.route(route(id) + "/deletion", (intercept) => {
    const action = intercept.request().postDataJSON();
    if (action.kind !== "confirm") return intercept.continue();
    withheld = action;
    return intercept.abort();
  });
  await confirm.click();
  await expect(library.getByRole("button", { name: "Retry confirmation" })).toBeVisible();
  expect(await names(id)).toEqual(["System D"]);
  await library.close();

  const previous = await context.newPage();
  await previous.goto(app());
  const row = previous.getByRole("listitem").filter({ hasText: title });
  await row.getByRole("button", { name: /delete/i }).click();
  await row.getByRole("button", { name: "Keep model if still present" }).click();
  await expect(row.getByRole("alert")).toContainText("Model kept");
  const late = await context.request.post(route(id) + "/deletion", {
    headers: headers(await csrf(context)),
    data: withheld,
  });
  expect(late.status()).toBe(409);
  expect(await names(id)).toEqual(["System D"]);
  await startCopy(page, "Copy after safe deletion recovery");
  await expect(panel(page).getByText("Recovered copy saved")).toBeVisible();
  expect(await count("Copy after safe deletion recovery")).toBe("1");
});

test("after a committed deletion loses its response and tab, the library can verify it and preserve the browser draft", async ({
  page,
  context,
}) => {
  const title = "Deleted before acknowledgement";
  await login(page);
  const id = await create(page, title);
  await offlineEdit(page, context);
  await page.route(app() + "/api/hosted-binding?write=1", (intercept) => intercept.abort());
  await context.setOffline(false);
  const library = await context.newPage();
  const { confirm } = await deleteReview(library, title);
  await library.route(route(id) + "/deletion", async (intercept) => {
    if (intercept.request().postDataJSON().kind !== "confirm") return intercept.continue();
    const result = await intercept.fetch();
    expect(await result.json()).toMatchObject({ modelId: id, deleted: true });
    await intercept.abort();
  });
  await confirm.click();
  await expect(library.getByRole("button", { name: "Retry confirmation" })).toBeVisible();
  expect(await stored(id)).toBeUndefined();
  await library.close();
  await page.close();

  const previous = await context.newPage();
  await previous.goto(app());
  const deletions = previous.getByRole("region", { name: "Pending deletions" });
  await deletions.getByRole("button", { name: "Check deletion; keep if still present" }).click();
  await expect(deletions.getByRole("status")).toHaveText("Deletion confirmed for " + title + ".");
  await previous
    .getByRole("region", { name: "Pending browser drafts" })
    .getByRole("link", { name: title })
    .click();
  await previous.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(card(previous, "system")).toContainText("System B");
  await startCopy(previous, "Browser draft after deletion");
  await expect(panel(previous).getByText("Recovered copy saved")).toBeVisible();
  expect(await count("Browser draft after deletion")).toBe("1");
  expect(await stored(id)).toBeUndefined();
});

test("when a deletion receipt expires, the original browser draft remains exportable and independent", async ({
  page,
  context,
  browser,
}) => {
  const title = "No durable deletion receipt";
  await login(page);
  const id = await create(page, title);
  await offlineEdit(page, context);
  await page.route(app() + "/api/hosted-binding?write=1", (intercept) => intercept.abort());
  await context.setOffline(false);
  const library = await context.newPage();
  const { confirm } = await deleteReview(library, title);
  await library.route(route(id) + "/deletion", async (intercept) => {
    if (intercept.request().postDataJSON().kind !== "confirm") return intercept.continue();
    expect((await intercept.fetch()).status()).toBe(200);
    await intercept.abort();
  });
  await confirm.click();
  await expect(library.getByRole("button", { name: "Retry confirmation" })).toBeVisible();
  await query("DELETE FROM archie_hosted_deletion_reviews WHERE model_id=$1 AND completed", [id]);
  await library.close();
  await page.close();
  const recovered = await context.newPage();
  await recovered.goto(app());
  const deletions = recovered.getByRole("region", { name: "Pending deletions" });
  await deletions.getByRole("button", { name: "Check deletion; keep if still present" }).click();
  await expect(deletions.getByRole("status")).toContainText("could not be verified");
  await recovered
    .getByRole("region", { name: "Pending browser drafts" })
    .getByRole("link", { name: title })
    .click();
  await recovered.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(card(recovered, "system")).toContainText("System B");
  await expect(panel(recovered).getByText("Hosted model unavailable")).toBeVisible();
  const exportFile = recovered.waitForEvent("download");
  await panel(recovered).getByRole("button", { name: "Export editable YAML" }).click();
  expect(await readFile((await (await exportFile).path())!, "utf8")).toContain("System B");
  await panel(recovered).getByRole("button", { name: "Continue as a local draft" }).click();
  await expect(panel(recovered).getByText("Local draft", { exact: true })).toBeVisible();
  await expect(card(recovered, "system")).toContainText("System B");
  expect(await stored(id)).toBeUndefined();
  const other = await browser.newContext();
  try {
    const bea = await other.newPage();
    await login(bea, testNames.bea);
    await expect(bea.getByRole("region", { name: "Pending browser drafts" })).toHaveCount(0);
  } finally {
    await other.close();
  }
});
