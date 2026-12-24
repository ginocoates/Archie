import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { Pool } from "pg";
import { card, heading, navigator } from "./support/shared-facts";
import { testNames, testPasswords } from "./support/hosted-identity-fixture";

const app = () => process.env.ARCHIE_39_APP!;
const model = () => process.env.ARCHIE_39_MODEL_A!;
const modelPath = () => app() + "/models/" + model();
const status = (page: Page) => page.locator(".editor-status-bar").getByRole("status");
const ready = (page: Page) =>
  expect(page.getByText("Offline recovery ready", { exact: true })).toBeAttached();
async function login(page: Page, account = testNames.alex) {
  await page.goto(app());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(account);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(heading(page, "Your model library")).toBeVisible();
}
async function open(page: Page) {
  await page.goto(modelPath());
  await expect(heading(page, "System context")).toBeVisible();
  await ready(page);
}
async function add(page: Page) {
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, "system")).toContainText("Software System");
}
async function rename(page: Page, title: string) {
  await card(page, "system").press("Enter");
  const panel = navigator(page).locator(".properties");
  await panel.getByRole("textbox", { name: "Name", exact: true }).fill(title);
  await panel.getByLabel("Name", { exact: true }).press("Tab");
  await expect(card(page, "system")).toContainText(title);
}
async function storedRevision() {
  const db = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  try {
    const { rows } = await db.query<{ revision: string }>(
      "SELECT revision FROM archie_hosted_models WHERE id=$1",
      [model()],
    );
    return rows[0].revision;
  } finally {
    await db.end();
  }
}
async function expireLogin(context: BrowserContext) {
  const session = (await context.cookies(app())).find(
    ({ name }) => name === "archie-test-session",
  )!;
  const tokenHash = createHash("sha256").update(session.value).digest("hex");
  const db = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  try {
    await db.query(
      "UPDATE archie_web_sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",
      [tokenHash],
    );
  } finally {
    await db.end();
  }
}
function withLock() {
  let mark!: () => void, release!: () => void;
  return {
    mark: () => mark(),
    release: () => release(),
    reached: new Promise<void>((resolve) => {
      mark = resolve;
    }),
    held: new Promise<void>((resolve) => {
      release = resolve;
    }),
  };
}

test("a real offline edit reopens through the cached public shell with fresh undo and redo", async ({
  page,
  context,
}) => {
  await login(page);
  await open(page);
  const revision = await storedRevision();
  const cache = await page.evaluate(async () => {
    const index = await caches.open("archie-public-recovery-v1");
    const marker = await (await index.match("/archie-offline/v1-cache-manifest"))!.json();
    const active = marker.cache ? await caches.open(marker.cache) : index;
    const urls = (await active.keys()).map((request) => new URL(request.url).pathname);
    return { hasController: !!window.navigator.serviceWorker.controller, urls };
  });
  expect(cache.hasController).toBe(true);
  expect(cache.urls).toContain("/archie-offline/v1");
  expect(cache.urls.some((url) => url.endsWith(".js"))).toBe(true);
  expect(
    cache.urls.every(
      (url) => url.startsWith("/_next/static/") || url.startsWith("/archie-offline/"),
    ),
  ).toBe(true);
  await context.setOffline(true);
  await add(page);
  await rename(page, "System B offline");
  await expect(status(page)).toHaveText("Pending in this browser");
  expect(await storedRevision()).toBe(revision);
  await page.close();
  const recovered = await context.newPage();
  await recovered.goto(modelPath());
  await expect(heading(recovered, "Recover a drawing")).toBeVisible();
  await recovered.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(card(recovered, "system-a")).toContainText("System A");
  await expect(card(recovered, "system")).toContainText("System B offline");
  await expect(status(recovered)).toHaveText("Pending in this browser");
  await recovered.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(recovered.getByRole("menuitem", { name: /^Undo$/ })).toBeDisabled();
  await expect(recovered.getByRole("menuitem", { name: /^Redo$/ })).toBeDisabled();
  if (process.env.ARCHIE_RECOVERY_SCREENSHOT)
    await recovered.screenshot({ path: process.env.ARCHIE_RECOVERY_SCREENSHOT });
});

test("two offline tabs keep separate drafts and a former writer cannot replace a resumed draft", async ({
  page,
  context,
}) => {
  await login(page);
  await open(page);
  const other = await context.newPage();
  await open(other);
  await context.setOffline(true);
  await add(page);
  await rename(page, "First branch");
  await add(other);
  await rename(other, "Second branch");
  await expect(card(page, "system")).toContainText("First branch");
  await expect(card(other, "system")).toContainText("Second branch");
  const resumed = await context.newPage();
  await resumed.goto(modelPath());
  await expect(
    resumed.getByRole("list", { name: "Model drafts" }).getByRole("listitem"),
  ).toHaveCount(2);
  await resumed
    .getByRole("listitem")
    .filter({ hasText: "First branch" })
    .getByRole("button", { name: /Resume draft/ })
    .click();
  await expect(card(resumed, "system")).toContainText("First branch");
  await card(page, "system").press("Enter");
  const panel = navigator(page).locator(".properties");
  await panel.getByRole("textbox", { name: "Name", exact: true }).fill("Former writer");
  await panel.getByLabel("Name", { exact: true }).press("Tab");
  await expect(card(page, "system")).toHaveCount(0);
  await expect(card(resumed, "system")).toContainText("First branch");
  await expect(card(other, "system")).toContainText("Second branch");
});

test("quota failure preserves visible work for editable export and never sends an unjournalled change", async ({
  page,
}) => {
  await login(page);
  await open(page);
  const revision = await storedRevision();
  await page.evaluate(() => {
    for (const method of ["add", "put"] as const) {
      const original = IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method] = function (...args) {
        if (this.name === "branches") throw new DOMException("Fixture quota", "QuotaExceededError");
        return original.apply(this, args);
      };
    }
  });
  await add(page);
  await expect(status(page)).toHaveText("Unsaved locally");
  expect(await storedRevision()).toBe(revision);
  const download = page.waitForEvent("download");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Export editable model…" })
    .click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.archie\.yaml$/u);
  expect(await readFile((await file.path())!, "utf8")).toContain("Software System");
});

test("a held once-valid A activation cannot replace B after A expires without a logout", async ({
  page,
  context,
}) => {
  await login(page);
  const stale = await context.newPage();
  const delay = withLock();
  let first = true;
  await stale.route(app() + "/api/hosted-binding", async (route) => {
    if (!first) return route.continue();
    first = false;
    const verifiedA = await route.fetch();
    expect(verifiedA.status()).toBe(200);
    delay.mark();
    await delay.held;
    await route.fulfill({ response: verifiedA });
  });
  try {
    await stale.goto(modelPath());
    await delay.reached;
    await expireLogin(context);
    const b = await context.newPage();
    await login(b, testNames.bea);
    await expect(b.getByText("No models yet.")).toBeVisible();
    delay.release();
    await expect(stale.locator("main").getByRole("alert")).toContainText("sign-in changed");
    await expect(card(stale, "system-a")).toHaveCount(0);
  } finally {
    delay.release();
  }
});

test("a worker update leaves the compatible public shell and pending branch available", async ({
  page,
  context,
}) => {
  await login(page);
  await open(page);
  await context.setOffline(true);
  await add(page);
  await rename(page, "Pending before worker update");
  await expect(status(page)).toHaveText("Pending in this browser");
  // Refresh public assets without letting the hosted service accept this draft.
  await page.route(app() + "/api/hosted-binding?write=1", (route) => route.abort());
  await context.setOffline(false);
  const oldShell = await page.evaluate(async () => {
    const index = await caches.open("archie-public-recovery-v1");
    const marker = await (await index.match("/archie-offline/v1-cache-manifest"))!.json();
    const active = marker.cache ? await caches.open(marker.cache) : index;
    return (await active.match("/archie-offline/v1"))!.text();
  });
  await page.evaluate(() =>
    window.navigator.serviceWorker
      .register("/archie-recovery-sw.js?update=fixture", { scope: "/" })
      .then(() => undefined),
  );
  await expect
    .poll(() => page.evaluate(() => window.navigator.serviceWorker.controller?.scriptURL))
    .toContain("?update=fixture");
  const unchanged = await page.evaluate(async () => {
    const worker = window.navigator.serviceWorker.controller!;
    const channel = new MessageChannel();
    const verified = await new Promise((resolve) => {
      channel.port1.onmessage = (event) => {
        channel.port1.close();
        resolve(event.data);
      };
      worker.postMessage("archie-prime-v1", [channel.port2]);
    });
    const index = await caches.open("archie-public-recovery-v1");
    const marker = await (await index.match("/archie-offline/v1-cache-manifest"))!.json();
    const active = marker.cache ? await caches.open(marker.cache) : index;
    return { verified, shell: await (await active.match("/archie-offline/v1"))!.text() };
  });
  expect(unchanged.verified).toBe(true);
  expect(unchanged.shell).toBe(oldShell);
  await context.setOffline(true);
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(modelPath());
  await reopened.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(card(reopened, "system")).toContainText("Pending before worker update");
  await expect(status(reopened)).toHaveText("Pending in this browser");
});

test("a failed server sign-out keeps drafts locked but can be finished safely", async ({
  page,
  context,
}) => {
  await login(page);
  await open(page);
  await context.setOffline(true);
  await add(page);
  await expect(status(page)).toHaveText("Pending in this browser");
  await page.route(app() + "/api/hosted-binding?write=1", (route) => route.abort());
  await context.setOffline(false);
  const library = await context.newPage();
  await library.goto(app());
  await expect(heading(library, "Your model library")).toBeVisible();
  await library.route(app() + "/auth/logout", (route) => route.abort("internetdisconnected"), {
    times: 1,
  });
  library.once("dialog", (dialog) => dialog.accept());
  const failed = library.waitForEvent("requestfailed", {
    predicate: (request) => request.url() === app() + "/auth/logout",
  });
  await library.getByRole("button", { name: "Sign out" }).click();
  await failed;
  await expect(card(page, "system")).toHaveCount(0);
  const retry = await context.newPage();
  await retry.goto(app());
  await expect(heading(retry, "Your model library")).toHaveCount(0);
  await retry.getByRole("button", { name: "Finish signing out" }).click();
  await expect(retry.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await login(retry);
  await retry.goto(modelPath());
  await expect(retry.getByRole("button", { name: "Resume draft 1" })).toBeVisible();
});

test("an online expired account cannot reopen or keep viewing a cached private drawing", async ({
  page,
  context,
}) => {
  await login(page);
  await open(page);
  await context.setOffline(true);
  await add(page);
  await expect(status(page)).toHaveText("Pending in this browser");
  await page.close();
  const recovered = await context.newPage();
  await recovered.goto(modelPath());
  await recovered.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(card(recovered, "system")).toBeVisible();

  await expireLogin(context);
  await context.setOffline(false);
  await expect(card(recovered, "system")).toHaveCount(0);
  await expect(
    recovered.getByText("Sign in to this account online to recover its drafts."),
  ).toBeVisible();

  const direct = await context.newPage();
  await direct.goto(app() + "/archie-offline/v1#" + model());
  await expect(
    direct.getByText("Sign in to this account online to recover its drafts."),
  ).toBeVisible();
  await expect(direct.getByRole("button", { name: /Resume draft/ })).toHaveCount(0);

  await context.setOffline(true);
  const offlineAgain = await context.newPage();
  await offlineAgain.goto(modelPath());
  await expect(
    offlineAgain.getByText("Sign in to this account online to recover its drafts."),
  ).toBeVisible();
  await expect(offlineAgain.getByRole("button", { name: /Resume draft/ })).toHaveCount(0);

  await context.setOffline(false);
  await login(direct);
  await direct.goto(modelPath());
  await expect(direct.getByRole("button", { name: "Resume draft 1" })).toBeVisible();
});

test("sign out locks a pending branch and discards the old editor’s late private receipt", async ({
  page,
  context,
}) => {
  await login(page);
  await open(page);
  const delay = withLock();
  let first = true;
  await page.route(app() + "/api/models/" + model(), async (route) => {
    if (!first || route.request().method() !== "POST") return route.continue();
    first = false;
    const preserved = await route.fetch();
    expect(preserved.status()).toBe(200);
    delay.mark();
    await delay.held;
    await route.fulfill({ response: preserved });
  });
  try {
    await page.getByRole("button", { name: "Software system", exact: true }).click();
    await delay.reached;
    const library = await context.newPage();
    await library.goto(app());
    library.once("dialog", (dialog) => dialog.accept());
    await library.getByRole("button", { name: "Sign out" }).click();
    await expect(library.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await login(library, testNames.bea);
    await expect(library.getByText("No models yet.")).toBeVisible();
    delay.release();
    await expect(page.locator("main").getByRole("alert")).toContainText("sign-in changed");
    await expect(card(page, "system")).toHaveCount(0);
    const forbidden = await context.newPage();
    await forbidden.goto(app() + "/archie-offline/v1#" + model());
    await expect(forbidden).toHaveURL(modelPath());
    await expect(card(forbidden, "system")).toHaveCount(0);
    await library.getByRole("button", { name: "Sign out" }).click();
    await expect(library.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await login(library);
    await library.goto(modelPath());
    await expect(library.getByRole("button", { name: /Resume draft/ })).toBeVisible();
  } finally {
    delay.release();
  }
});

test("an unsupported elbow draft explains the incompatibility without claiming its lease", async ({
  page,
  context,
}) => {
  await login(page);
  await open(page);
  const revision = await storedRevision();
  await context.setOffline(true);
  await add(page);
  await expect(status(page)).toHaveText("Pending in this browser");
  await rename(page, "Older draft");
  const journal = (browser: Page, seed: boolean) =>
    browser.evaluate(async (seed) => {
      const req = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const db = await req(indexedDB.open("archie-hosted-work-v1", 1));
      try {
        const tx = db.transaction("branches", seed ? "readwrite" : "readonly");
        const done = new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        });
        const store = tx.objectStore("branches");
        const draft = (await req(store.getAll())).find((row) => row.actions?.length);
        if (!draft) throw Error("Expected a pending draft");
        if (seed) {
          draft.working.diagrams[0].arrowLayouts = [
            { arrow: "retired-route", route: "angled", bends: { first: { x: 12, y: 30 } } },
          ];
          await req(store.put(draft));
        }
        await done;
        return draft as unknown;
      } finally {
        db.close();
      }
    }, seed);
  const original = await journal(page, true);
  const reopened = await context.newPage();
  await reopened.goto(modelPath());
  await reopened.getByRole("button", { name: "Resume draft 1" }).click();
  await expect(
    reopened.getByRole("alert").filter({ hasText: "older arrow elbow format" }),
  ).toBeVisible();
  expect(await journal(reopened, false)).toEqual(original);
  expect(await storedRevision()).toBe(revision);
});

test("the cloud library explains incompatible elbow layouts to the owner without writing", async ({
  page,
  browser,
}) => {
  await login(page);
  const db = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  try {
    const original = (
      await db.query<{ snapshot: { diagrams: { arrowLayouts?: unknown[] }[] }; revision: string }>(
        "SELECT snapshot, revision FROM archie_hosted_models WHERE id=$1",
        [model()],
      )
    ).rows[0];
    const snapshot = structuredClone(original.snapshot);
    snapshot.diagrams[0].arrowLayouts = [
      { arrow: "retired-route", route: "angled", bend: { x: 12, y: 30 } },
    ];
    await db.query("UPDATE archie_hosted_models SET snapshot=$2 WHERE id=$1", [model(), snapshot]);
    try {
      await page.goto(modelPath());
      await expect(
        page.getByRole("alert").filter({ hasText: "older arrow elbow format" }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: "Return to model library" })).toHaveAttribute(
        "href",
        "/",
      );
      const outsider = await browser.newPage();
      try {
        expect((await outsider.goto(modelPath()))?.status()).toBe(404);
        await expect(outsider.getByText(/older arrow elbow format/)).toHaveCount(0);
      } finally {
        await outsider.close();
      }
      const actual = (
        await db.query("SELECT snapshot, revision FROM archie_hosted_models WHERE id=$1", [model()])
      ).rows[0];
      expect(actual).toEqual({ snapshot, revision: original.revision });
    } finally {
      await db.query("UPDATE archie_hosted_models SET snapshot=$2 WHERE id=$1", [
        model(),
        original.snapshot,
      ]);
    }
  } finally {
    await db.end();
  }
});
