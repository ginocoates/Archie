import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

const shell = "/archie-offline/v1";
const marker = "/archie-offline/v1-cache-manifest";
const index = "archie-public-recovery-v1";

async function prime(page: Page) {
  return page.evaluate(async () => {
    const worker = navigator.serviceWorker.controller!;
    const channel = new MessageChannel();
    return new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), 3000);
      channel.port1.onmessage = (event) => {
        clearTimeout(timeout);
        channel.port1.close();
        resolve(event.data);
      };
      worker.postMessage("archie-prime-v1", [channel.port2]);
    });
  });
}

test("a complete older cache upgrades by build and survives a partial replacement", async ({
  page,
  context,
}) => {
  const worker = await readFile("apps/web/public/archie-recovery-sw.js");
  let release = "old";
  let assetFailure: "http" | "html" | undefined;
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    requests.push(path);
    if (path === "/archie-recovery-sw.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(worker);
    } else if (path === shell) {
      res.setHeader("Content-Type", "text/html");
      res.end(
        '<title>Archie offline recovery</title><meta name="archie-recovery-drafts" content="v1">' +
          '<script defer src="/_next/static/' +
          release +
          '.js"></script><h1>Build ' +
          release +
          "</h1>",
      );
    } else if (path.startsWith("/_next/static/")) {
      if (assetFailure === "http") {
        res.writeHead(503).end("Fixture asset unavailable");
      } else if (assetFailure === "html") {
        res.setHeader("Content-Type", "text/html");
        res.end("<title>Missing file fallback</title>");
      } else {
        res.setHeader("Content-Type", "text/javascript");
        res.end("document.body.dataset.build = " + JSON.stringify(release));
      }
    } else {
      res.setHeader("Content-Type", "text/html");
      res.end("<h1>Offline cache fixture</h1>");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No test server address.");
  const origin = "http://127.0.0.1:" + address.port;
  const manifest = () =>
    page.evaluate(
      async ({ index, marker }) => {
        const cache = await caches.open(index);
        return (await (await cache.match(marker))!.json()) as {
          build?: string;
          cache?: string;
          assets: string[];
        };
      },
      { index, marker },
    );
  try {
    await page.goto(origin);
    await page.evaluate(
      async ({ index, marker, shell }) => {
        const legacy = await caches.open(index);
        const asset = new URL("/_next/static/old.js", location.origin).href;
        await legacy.put(shell, await fetch(shell));
        await legacy.put(asset, await fetch(asset));
        await legacy.put(marker, new Response(JSON.stringify({ assets: [asset], drafts: true })));
      },
      { index, marker, shell },
    );
    release = "new";
    await page.evaluate(() =>
      navigator.serviceWorker.register("/archie-recovery-sw.js?upgrade=first").then(() => {}),
    );
    await expect
      .poll(async () => (await manifest()).assets)
      .toEqual([origin + "/_next/static/new.js"]);
    const lastGood = await manifest();
    expect(lastGood.build).toBeTruthy();
    expect(lastGood.cache).not.toBe(index);
    expect(requests).toContain("/_next/static/new.js");

    release = "partial";
    assetFailure = "http";
    expect(await prime(page)).toBe(true);
    expect(requests).toContain("/_next/static/partial.js");
    expect(await manifest()).toEqual(lastGood);

    release = "fallback";
    assetFailure = "html";
    expect(await prime(page)).toBe(true);
    expect(requests).toContain("/_next/static/fallback.js");
    expect(await manifest()).toEqual(lastGood);

    await context.setOffline(true);
    const offline = await context.newPage();
    await offline.goto(origin + shell);
    await expect(offline.getByRole("heading", { name: "Build new" })).toBeVisible();
    await expect(offline.locator("body")).toHaveAttribute("data-build", "new");
    await context.setOffline(false);

    // A later preparation can discover a new build even if the worker did not change.
    release = "latest";
    assetFailure = undefined;
    expect(await prime(page)).toBe(true);
    expect((await manifest()).assets).toEqual([origin + "/_next/static/latest.js"]);
    requests.length = 0;
    expect(await prime(page)).toBe(true);
    expect(requests).not.toContain("/_next/static/latest.js");

    release = "third";
    expect(await prime(page)).toBe(true);
    await context.setOffline(true);
    const oldSource = await offline.evaluate(() =>
      fetch("/_next/static/new.js").then((r) => r.text()),
    );
    expect(oldSource).toBe('document.body.dataset.build = "new"');
    await offline.close();
    await context.setOffline(false);
    expect(await prime(page)).toBe(true);
    expect(await page.evaluate((name) => caches.has(name!), lastGood.cache)).toBe(false);
  } finally {
    await context.close();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
