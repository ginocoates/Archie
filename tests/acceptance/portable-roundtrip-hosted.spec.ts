import { openFileExport } from "./support/open-file-export";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { decodeModel, MAX_BYTES } from "@archie/model/portable";
import { maxHostedBody } from "../../apps/web/src/hosted/model-contract";
import { heading } from "./support/shared-facts";
import {
  assertPortableFacts,
  inspectRenderedModel,
  renameApplicationB,
} from "./support/portable-roundtrip-facts";
import { testNames, testPasswords } from "./support/hosted-identity-fixture";

const app = () => process.env.ARCHIE_39_APP!;
const copyRoute = () => app() + "/api/models/recovered-copy";
const importDialog = (page: Page) => page.getByRole("dialog", { name: "Import editable model" });
const importButton = (page: Page) =>
  page.getByRole("button", { name: "Import editable model…", exact: true });
async function login(page: Page, account = testNames.bea) {
  await page.goto(app());
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(account);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(heading(page, "Your model library")).toBeVisible();
}
async function choose(
  page: Page,
  file: string | { name: string; mimeType: string; buffer: Buffer },
) {
  const picker = page.waitForEvent("filechooser");
  await importButton(page).click();
  await (await picker).setFiles(file);
}
async function configure(page: Page) {
  // Use Chromium's real file chooser event, not synthetic model injection.
  await page.addInitScript(() =>
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true }),
  );
}
async function count(name: string) {
  const pool = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  try {
    const { rows } = await pool.query<{ count: string }>(
      "SELECT count(*) FROM archie_hosted_models WHERE name=$1",
      [name],
    );
    return Number(rows[0].count);
  } finally {
    await pool.end();
  }
}
async function localImports(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("archie-hosted-work-v1");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise<number>((resolve, reject) => {
        const read = db.transaction("branches").objectStore("branches").getAll();
        read.onsuccess = () => resolve(read.result.filter((row) => row.imported).length);
        read.onerror = () => reject(read.error);
      });
    } finally {
      db.close();
    }
  });
}
async function downloaded(page: Page, path: string) {
  const pending = page.waitForEvent("download");
  const exports = await openFileExport(page);
  await exports.getByRole("menuitem", { name: "Editable model…", exact: true }).click();
  await (await pending).saveAs(path);
}
function originalPath() {
  return process.env.ARCHIE_46_NATIVE_INPUT || "tests/acceptance/portable-roundtrip.yaml";
}

test("the native handoff imports into Bea’s library and returns every authored fact in the hosted export", async ({
  page,
  browser,
}, info) => {
  const path = originalPath();
  const nativeBytes = await readFile(path);
  const fixture = decodeModel(nativeBytes);
  await configure(page);
  await login(page);
  await choose(page, path);
  await expect(
    importDialog(page).getByRole("textbox", { name: "Imported model name" }),
  ).toHaveValue(fixture.name);
  await importDialog(page).getByRole("button", { name: "Import model", exact: true }).click();
  const opened = page.getByRole("link", { name: "Open imported model" });
  await expect(opened).toBeVisible();
  const modelId = (await opened.getAttribute("href"))!.split("/").at(-1)!;
  await opened.click();
  await inspectRenderedModel(page);

  const returned = process.env.ARCHIE_46_WEB_OUTPUT || info.outputPath("return.archie.yaml");
  await downloaded(page, returned);
  const onWeb = decodeModel(await readFile(returned));
  expect(onWeb).toEqual(fixture);
  assertPortableFacts(onWeb);
  await renameApplicationB(page);
  await expect(page.locator(".editor-status-bar").getByRole("status")).toHaveText("Saved");
  const changed = info.outputPath("independent-web-edit.archie.yaml");
  await downloaded(page, changed);
  expect(
    decodeModel(await readFile(changed)).elements.find(({ id }) => id === "container-b")?.name,
  ).toBe("Renamed Application B");
  expect(await readFile(path)).toEqual(nativeBytes);
  expect(decodeModel(await readFile(returned))).toEqual(fixture);

  const foreign = await browser.newContext();
  try {
    const alex = await foreign.newPage();
    await login(alex, testNames.alex);
    await expect(alex.getByRole("link", { name: fixture.name, exact: true })).toHaveCount(0);
    expect((await foreign.request.get(app() + "/api/models/" + modelId)).status()).toBe(404);
  } finally {
    await foreign.close();
  }
});

test("an incompatible file creates no draft and makes no import request", async ({ page }) => {
  await configure(page);
  await login(page);
  let posts = 0;
  await page.route(copyRoute(), (route) => {
    posts++;
    return route.continue();
  });
  const raw = (await readFile(originalPath(), "utf8")).replace("version: 1", "version: 99");
  await choose(page, {
    name: "newer.yaml",
    mimeType: "application/yaml",
    buffer: Buffer.from(raw),
  });
  await expect(page.getByRole("alertdialog", { name: "Could not import model" })).toContainText(
    "model version 99",
  );
  expect(posts).toBe(0);
  expect(await localImports(page)).toBe(0);
});

test("portable YAML that fits 4 MiB but expands beyond the hosted request limit is rejected before freezing", async ({
  page,
}) => {
  const receipt = '"'.repeat(16000);
  const rows = Array.from(
    { length: 174 },
    (_, index) =>
      `  - id: item-${index}\n    kind: system\n    name: Item ${index}\n    responsibility: '${receipt}'\n`,
  ).join("");
  const source = Buffer.from(
    "format: archie-model\nversion: 1\nname: Too large for hosted\ntheme: archie-light-1\nfocalSystem: null\nelements:\n" +
      rows +
      "relationships: []\ndiagrams:\n  - {id: context, title: System context, kind: context, placements: [], relationships: []}\n",
  );
  expect(source.byteLength).toBeLessThan(MAX_BYTES);
  expect(Buffer.byteLength(JSON.stringify(decodeModel(source)))).toBeGreaterThan(maxHostedBody);
  await configure(page);
  await login(page);
  let posts = 0;
  await page.route(copyRoute(), (route) => {
    posts++;
    return route.continue();
  });
  await choose(page, {
    name: "too-large-to-upload.yaml",
    mimeType: "application/yaml",
    buffer: source,
  });
  await importDialog(page).getByRole("button", { name: "Import model", exact: true }).click();
  await expect(page.getByRole("alertdialog", { name: "Could not import model" })).toContainText(
    "hosted import limit",
  );
  expect(posts).toBe(0);
  expect(await localImports(page)).toBe(0);
});

declare global {
  interface Window {
    releaseArchie46Import?: () => void;
  }
}
async function holdCheckpoint(page: Page) {
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore["add"]>) {
      const request = add.apply(this, args);
      if (this.name !== "branches" || !args[0]?.imported) return request;
      const descriptor = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess")!;
      Object.defineProperty(request, "onsuccess", {
        set(handler: ((event: Event) => void) | null) {
          descriptor.set!.call(this, (event: Event) => {
            window.releaseArchie46Import = () => handler?.call(this, event);
          });
        },
      });
      return request;
    };
  });
}
async function signOut(page: Page) {
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
}

test("one held import checkpoint accepts one submit; lost receipt restarts as the same owner and request", async ({
  page,
  context,
}) => {
  await configure(page);
  await login(page);
  await choose(page, originalPath());
  const title = "Frozen import once";
  await importDialog(page).getByRole("textbox", { name: "Imported model name" }).fill(title);
  await holdCheckpoint(page);
  let sent: unknown;
  await page.route(
    copyRoute(),
    async (route) => {
      sent = route.request().postDataJSON();
      const committed = await route.fetch();
      expect(await committed.json()).toMatchObject({ kind: "copied" });
      await route.abort();
    },
    { times: 1 },
  );
  await importDialog(page).getByRole("button", { name: "Import model", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!window.releaseArchie46Import)).toBe(true);
  await importDialog(page).locator("form").dispatchEvent("submit");
  expect(await localImports(page)).toBe(1);
  const lost = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url() === copyRoute(),
  });
  await page.evaluate(() => window.releaseArchie46Import?.());
  await lost;
  const check = page.getByRole("link", { name: "Check import", exact: true });
  await expect(check).toBeVisible();
  const draftUrl = (await check.getAttribute("href"))!;
  expect(await count(title)).toBe(1);
  for (const rsc of [false, true]) {
    const details = await context.request.get(app() + draftUrl, {
      headers: rsc ? { RSC: "1" } : undefined,
    });
    expect(details.status()).toBe(200);
    expect(details.headers()["cache-control"]).toContain("no-store");
    expect(details.headers()["cache-control"]).not.toContain("public");
    expect(details.headers()["referrer-policy"]).toBe("no-referrer");
    if (rsc) expect(details.headers()["content-type"]).toContain("text/x-component");
  }
  await expect
    .poll(() =>
      page.evaluate(async () => {
        if (!navigator.serviceWorker.controller) return false;
        const marker = await (
          await caches.open("archie-public-recovery-v1")
        ).match("/archie-offline/v1-cache-manifest");
        return marker ? (await marker.json()).drafts === true : false;
      }),
    )
    .toBe(true);
  // Simulate the previous complete model-only cache on a page that has
  // already memoized "ready". No client-side re-prime is invoked: replacement
  // must upgrade that cache on its own activation.
  await page.evaluate(async () => {
    const cache = await caches.open("archie-public-recovery-v1");
    const markerPath = "/archie-offline/v1-cache-manifest";
    const marker = await (await cache.match(markerPath))!.json();
    const published = marker.cache ? await caches.open(marker.cache) : cache;
    const pagePath = "/archie-offline/v1";
    const modelOnly = (await (await published.match(pagePath))!.text()).replace(
      /<meta name="archie-recovery-drafts" content="v1"\/?>/u,
      "",
    );
    for (const asset of marker.assets) {
      await cache.put(asset, (await published.match(asset))!);
    }
    await cache.put(
      pagePath,
      new Response(modelOnly, { headers: { "content-type": "text/html" } }),
    );
    await cache.put(markerPath, new Response(JSON.stringify({ assets: marker.assets })));
    await navigator.serviceWorker.register("/archie-recovery-sw.js?fixture-upgrade=1", {
      scope: "/",
    });
  });
  await expect
    .poll(() =>
      page.evaluate(async () => {
        if (!navigator.serviceWorker.controller?.scriptURL.includes("?fixture-upgrade=1"))
          return false;
        const marker = await (
          await caches.open("archie-public-recovery-v1")
        ).match("/archie-offline/v1-cache-manifest");
        return marker ? (await marker.json()).drafts === true : false;
      }),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.close();
  const cached = await context.newPage();
  await cached.goto(app() + draftUrl);
  await expect(cached).toHaveURL(app() + "/archie-offline/v1#draft-" + draftUrl.split("/").at(-1));
  await expect(cached.getByRole("listitem").filter({ hasText: title })).toBeVisible();
  await cached.close();
  await context.setOffline(false);

  const reopened = await context.newPage();
  await reopened.goto(app());
  await signOut(reopened);
  await login(reopened, testNames.alex);
  await reopened.goto(app() + draftUrl);
  await expect(reopened.getByText("That browser draft is not available.")).toBeVisible();
  await expect(reopened.getByText(title)).toHaveCount(0);
  await reopened.goto(app());
  await signOut(reopened);
  await login(reopened, testNames.bea);
  const pending = reopened
    .getByRole("region", { name: "Local drafts" })
    .getByRole("link", { name: title });
  await expect(pending).toHaveAttribute("href", draftUrl);
  await pending.click();
  const replay = reopened.waitForRequest(copyRoute());
  await reopened.getByRole("button", { name: "Resume draft 1" }).click();
  expect((await replay).postDataJSON()).toEqual(sent);
  await expect(reopened.getByText("Recovered copy saved", { exact: true })).toBeVisible();
  expect(await count(title)).toBe(1);
});
