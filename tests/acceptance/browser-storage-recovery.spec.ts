import { randomUUID } from "node:crypto";
import { applyIntent, newModel } from "@archie/model/context";
import { expect, test, type Page } from "@playwright/test";
import { card, heading, navigator } from "./support/shared-facts";
import { testNames, testPasswords } from "./support/hosted-identity-fixture";

const app = () => process.env.ARCHIE_39_APP!;
const status = (page: Page) => page.locator(".editor-status-bar").getByRole("status");
async function login(page: Page) {
  await page.goto(app());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(testNames.alex);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(heading(page, "Your model library")).toBeVisible();
}
async function ready(page: Page) {
  await expect(page.getByText("Offline recovery ready", { exact: true })).toBeAttached();
}
async function create(page: Page, title: string) {
  await login(page);
  await page.getByRole("textbox", { name: "Model name" }).fill(title);
  await page.getByRole("button", { name: "Create model" }).click();
  await expect(heading(page, "System context")).toBeVisible();
  await ready(page);
  return page.url();
}
async function add(page: Page, title: string) {
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, "system")).toContainText("Software System");
  await expect(status(page)).not.toHaveText("Saving…");
  await card(page, "system").press("Enter");
  const properties = navigator(page).locator(".properties");
  await properties.getByRole("textbox", { name: "Name", exact: true }).fill(title);
  await properties.getByLabel("Name", { exact: true }).press("Tab");
  await expect(card(page, "system")).toContainText(title);
}
async function journalRows(page: Page, url: string) {
  const modelId = new URL(url).pathname.split("/").at(-1);
  return page.evaluate(async (modelId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("archie-hosted-work-v1");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<
        Array<{ id: string; anchor: boolean; revision: number; pending: number }>
      >((resolve, reject) => {
        const request = db.transaction("branches").objectStore("branches").getAll();
        request.onsuccess = () =>
          resolve(
            request.result
              .filter((row) => row.modelId === modelId)
              .map((row) => ({
                id: row.id,
                anchor: row.savedAnchor === true,
                revision: row.baseRevision,
                pending: row.actions.length,
              })),
          );
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }, modelId);
}

test("twelve clean opens use one anchor; two pristine tabs can still make independent offline drafts", async ({
  page,
  context,
}) => {
  const url = await create(page, "Repeated clean opens");
  const other = await context.newPage();
  await other.goto(url);
  await ready(other);
  const [initial] = await journalRows(page, url);
  expect(initial).toMatchObject({ anchor: true, revision: 0, pending: 0 });

  for (let index = 0; index < 12; index++) {
    await page.reload();
    await ready(page);
  }

  expect(await journalRows(page, url)).toEqual([initial]);
  await context.setOffline(true);
  await add(other, "Older untouched tab");
  await add(page, "Reloaded untouched tab");
  await expect(status(other)).toHaveText("Pending in this browser");
  await expect(status(page)).toHaveText("Pending in this browser");

  const rows = await journalRows(page, url);
  expect(rows).toHaveLength(3);
  expect(rows.filter(({ anchor }) => anchor)).toEqual([initial]);
  expect(rows.filter(({ pending }) => pending).map(({ pending }) => pending)).toEqual([2, 2]);

  const reopen = await context.newPage();
  await reopen.goto(url);
  const choices = reopen.getByRole("list", { name: "Model drafts" });
  await expect(choices.getByRole("listitem")).toHaveCount(2);
  if (process.env.ARCHIE_90_SCREENSHOT)
    await reopen.screenshot({ path: process.env.ARCHIE_90_SCREENSHOT });
  await choices
    .getByRole("listitem")
    .filter({ hasText: "Older untouched tab" })
    .getByRole("button")
    .click();
  await expect(card(reopen, "system")).toContainText("Older untouched tab");
  await expect(card(page, "system")).toContainText("Reloaded untouched tab");
});

test("offline saved-only reopen uses the latest acknowledgement, without taking a pending writer's lease", async ({
  page,
  context,
}) => {
  const url = await create(page, "Offline latest saved base");
  const earlier = await context.newPage();
  await earlier.goto(url);
  await ready(earlier);
  const [oldAnchor] = await journalRows(page, url);

  await add(page, "Hosted acknowledgement");
  await expect(status(page)).toHaveText("Saved");
  const rows = await journalRows(earlier, url);
  expect(rows.filter(({ anchor }) => anchor)).toEqual([{ ...oldAnchor, revision: 2 }]);

  await context.setOffline(true);
  await card(page, "system").press("Enter");
  const props = navigator(page).locator(".properties");
  await props.getByRole("textbox", { name: "Name", exact: true }).fill("Unsaved working tail");
  await props.getByLabel("Name", { exact: true }).press("Tab");
  await expect(status(page)).toHaveText("Pending in this browser");
  await expect(card(page, "system")).toContainText("Unsaved working tail");
  await expect(card(earlier, "system")).toHaveCount(0);

  const reopen = await context.newPage();
  await reopen.goto(url);
  await expect(reopen.getByRole("button", { name: "Resume draft 1" })).toBeVisible();
  await reopen.getByRole("button", { name: "Open saved drawing" }).click();
  await expect(card(reopen, "system")).toContainText("Hosted acknowledgement");
  await expect(status(reopen)).toHaveText("Saved");

  await props
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Original tab still owns its tail");
  await props.getByLabel("Name", { exact: true }).press("Tab");
  await expect(card(page, "system")).toContainText("Original tab still owns its tail");
  await expect(card(reopen, "system")).toContainText("Hosted acknowledgement");
});

test("anchor write quota failure keeps the old saved copy and the exact acknowledged request until retry", async ({
  page,
  context,
}) => {
  const url = await create(page, "Checkpoint quota recovery");
  const [oldAnchor] = await journalRows(page, url);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    let fail = true;
    IDBObjectStore.prototype.put = function (...args) {
      const record = args[0] as { savedAnchor?: boolean; baseRevision?: number };
      if (
        fail &&
        this.name === "branches" &&
        record?.savedAnchor &&
        (record.baseRevision ?? 0) > 0
      ) {
        fail = false;
        throw new DOMException("Fixture quota", "QuotaExceededError");
      }
      return original.apply(this, args);
    };
  });
  const route = url.replace("/models/", "/api/models/");
  const first = page.waitForRequest(
    (request) => request.url() === route && request.method() === "POST",
  );
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  const input = (await first).postDataJSON();
  const retryButton = page
    .getByRole("button", { name: "Retry save", exact: true })
    .and(page.locator("button:not([aria-label])"));
  await expect(retryButton).toBeVisible();
  expect((await journalRows(page, url)).filter(({ anchor }) => anchor)).toEqual([oldAnchor]);
  const retry = page.waitForRequest(
    (request) => request.url() === route && request.method() === "POST",
  );
  await retryButton.click();
  expect((await retry).postDataJSON()).toEqual(input);
  await expect(status(page)).toHaveText("Saved");
  expect((await journalRows(page, url)).filter(({ anchor }) => anchor)).toEqual([
    { ...oldAnchor, revision: 1 },
  ]);
  const hosted = await context.request.get(route);
  expect((await hosted.json()).revision).toBe(1);
});

test("a legacy writer’s newer committed base can be opened without its pending tail or lease", async ({
  page,
  context,
}) => {
  const url = await create(page, "Legacy compatible saved base");
  const modelId = new URL(url).pathname.split("/").at(-1)!;
  const legacyId = randomUUID();
  const base = applyIntent(newModel("Legacy compatible saved base"), {
    type: "addElement",
    diagramId: "context",
    focal: false,
    position: { x: 200, y: 240 },
    element: {
      id: "committed",
      kind: "system",
      name: "Legacy committed model",
      responsibility: "",
    },
  });
  const intent = {
    type: "addElement",
    diagramId: "context",
    focal: false,
    position: { x: 460, y: 240 },
    element: { id: "tail", kind: "system", name: "Private pending tail", responsibility: "" },
  } as const;
  const working = applyIntent(base, intent);
  await page.evaluate(
    async ({ modelId, legacyId, base, working, intent }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("archie-hosted-work-v1");
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const change = db.transaction(["branches", "profile"], "readwrite");
          const request = change.objectStore("profile").get("active");
          request.onsuccess = () => {
            change.objectStore("branches").add({
              id: legacyId,
              modelId,
              ownerId: request.result.viewer.ownerId,
              holder: crypto.randomUUID(),
              lease: 2,
              sequence: 5,
              protocol: "v1",
              baseRevision: 3,
              base,
              working,
              actions: [{ kind: "intent", intent }],
              flight: null,
            });
          };
          change.oncomplete = () => resolve();
          change.onabort = () => reject(change.error);
        });
      } finally {
        db.close();
      }
    },
    { modelId, legacyId, base, working, intent },
  );
  await page.reload();
  await page.getByRole("button", { name: "Open saved model" }).click();
  await ready(page);
  const rows = await journalRows(page, url);
  expect(rows.find((row) => row.id === legacyId)).toMatchObject({ revision: 3, pending: 1 });
  await context.setOffline(true);
  const reopen = await context.newPage();
  await reopen.goto(url);
  await reopen.getByRole("button", { name: "Open saved drawing" }).click();
  await expect(card(reopen, "committed")).toContainText("Legacy committed model");
  await expect(card(reopen, "tail")).toHaveCount(0);
  expect(await journalRows(reopen, url)).toEqual(rows);
});

test("settled writers retire after each save, including a live tab's later offline work", async ({
  page,
  context,
}) => {
  const url = await create(page, "Bounded settled browser journals");
  const [anchor] = await journalRows(page, url);
  await add(page, "Saved edit 1");
  await expect(status(page)).toHaveText("Saved");
  const live = await context.newPage();
  await live.goto(url);
  await ready(live);
  for (let i = 2; i <= 6; i++) {
    await page.reload();
    await ready(page);
    await card(page, "system").press("Enter");
    const props = navigator(page).locator(".properties");
    await props.getByRole("textbox", { name: "Name", exact: true }).fill("Saved edit " + i);
    await props.getByLabel("Name", { exact: true }).press("Tab");
    await expect(status(page)).toHaveText("Saved");
    await expect(card(page, "system")).toContainText("Saved edit " + i);
  }
  expect(await journalRows(page, url)).toEqual([{ ...anchor, revision: 7 }]);

  await context.setOffline(true);
  await card(page, "system").press("Enter");
  const sameTab = navigator(page).locator(".properties");
  await sameTab.getByRole("textbox", { name: "Name", exact: true }).fill("Later in the same tab");
  await sameTab.getByLabel("Name", { exact: true }).press("Tab");
  await expect(status(page)).toHaveText("Pending in this browser");

  await card(live, "system").press("Enter");
  const props = navigator(live).locator(".properties");
  await props.getByRole("textbox", { name: "Name", exact: true }).fill("Independent pending draft");
  await props.getByLabel("Name", { exact: true }).press("Tab");
  await expect(status(live)).toHaveText("Pending in this browser");
  const current = await journalRows(live, url);
  expect(current.filter(({ anchor }) => anchor)).toEqual([{ ...anchor, revision: 7 }]);
  expect(
    current
      .filter(({ pending }) => pending)
      .map(({ revision, pending }) => ({ revision, pending }))
      .sort((left, right) => left.revision - right.revision),
  ).toEqual([
    { revision: 2, pending: 1 },
    { revision: 7, pending: 1 },
  ]);
});

test("model lookup skips known other-model snapshots and discovers old-shell writes", async ({
  page,
}) => {
  const url = await create(page, "Scoped journal lookup");
  const otherModel = newModel("Other model");
  const otherId = randomUUID();
  const draftId = randomUUID();
  const modelId = new URL(url).pathname.split("/").at(-1)!;
  // Keep schema v1 readable by a cached shell and emulate a writer unaware of the lookup.
  await page.evaluate(
    async ({ otherModel, otherId, draftId, modelId }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("archie-hosted-work-v1", 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(["profile", "branches"], "readwrite");
          const profile = tx.objectStore("profile").get("active");
          profile.onsuccess = () => {
            const ownerId = profile.result.viewer.ownerId;
            const branch = {
              id: otherId,
              ownerId,
              modelId: crypto.randomUUID(),
              holder: crypto.randomUUID(),
              lease: 1,
              sequence: 1,
              protocol: "v1",
              baseRevision: 0,
              base: otherModel,
              working: otherModel,
              actions: [],
              flight: null,
            };
            tx.objectStore("branches").add(branch);
            tx.objectStore("branches").add({
              ...branch,
              id: draftId,
              modelId,
              actions: [
                {
                  kind: "intent",
                  intent: { type: "setModelTheme", theme: "archie-slate-blue-1" },
                },
              ],
            });
          };
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    },
    { otherModel, otherId, draftId, modelId },
  );
  await page.reload();
  await expect(page.getByRole("button", { name: "Resume draft 1" })).toBeVisible();

  await page.addInitScript((otherId) => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (query) {
      if (this.name === "branches" && query === otherId)
        throw Error("A scoped lookup materialized an unrelated snapshot.");
      return get.call(this, query);
    };
    const getAll = IDBIndex.prototype.getAll;
    IDBIndex.prototype.getAll = function (...args) {
      if (this.objectStore.name === "branches") throw Error("A scoped lookup read all snapshots.");
      return getAll.apply(this, args);
    };
  }, otherId);
  await page.reload();
  await expect(page.getByRole("button", { name: "Resume draft 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume draft 2" })).toHaveCount(0);
});
