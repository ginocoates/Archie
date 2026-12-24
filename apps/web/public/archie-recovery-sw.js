/* global self, caches */
const shellPath = "/archie-offline/v1";
const cacheName = "archie-public-recovery-v1";
const manifestPath = "/archie-offline/v1-cache-manifest";
const buildPrefix = cacheName + ":build:";
const stagedMarkerPath = "/archie-offline/v1-cache-complete";
let warming;

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      // A page controlled by the old worker may already have cached a "ready"
      // result. Upgrade the public cache on handoff without relying on that page.
      await warmShell().catch(() => {});
    })(),
  );
});

const abs = (path) => new URL(path, self.location.origin);
const asset = (value, relative = self.location.origin) => {
  try {
    const url = new URL(value, relative);
    return url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")
      ? url.href
      : null;
  } catch {
    return null;
  }
};

const isBuildCache = (name) => typeof name === "string" && name.startsWith(buildPrefix);

async function activeShell() {
  const index = await caches.open(cacheName);
  const marker = await index.match(abs(manifestPath));
  const manifest = marker ? await marker.json().catch(() => null) : null;
  const name = isBuildCache(manifest?.cache) ? manifest.cache : cacheName;
  const cache = name === cacheName ? index : await caches.open(name);
  return { index, cache, name, manifest };
}

async function complete(cache, manifest, withDrafts = false) {
  return (
    Array.isArray(manifest?.assets) &&
    manifest.assets.length > 0 &&
    manifest.assets.length <= 150 &&
    manifest.assets.every((path) => typeof path === "string" && asset(path) === path) &&
    (!withDrafts || manifest.drafts === true) &&
    !!(await cache.match(abs(shellPath))) &&
    (await Promise.all(manifest.assets.map((path) => cache.match(path)))).every(Boolean)
  );
}

async function available(withDrafts = false) {
  const { cache, manifest } = await activeShell();
  return complete(cache, manifest, withDrafts);
}

async function buildId(html) {
  // The offline page is statically built. Its bytes include the Next build
  // payload and content-addressed entrypoints; the same build hashes the same.
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

function isUsableAsset(path, response) {
  if (!response.ok) return false;
  const mime = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (mime === "text/html" || mime === "application/xhtml+xml") return false;
  const suffix = new URL(path).pathname;
  if (suffix.endsWith(".css")) return mime === "text/css";
  if (suffix.endsWith(".js") || suffix.endsWith(".mjs")) return /(?:java|ecma)script$/u.test(mime);
  return true;
}

async function pruneUnusedBuilds(current, previous) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // A document can outlive multiple deployments. Without per-client version
  // state (which vanishes on worker restart), keep its immutable assets.
  if (windows.some(({ url }) => new URL(url).pathname === shellPath)) return;
  for (const name of await caches.keys()) {
    if (isBuildCache(name) && name !== current && name !== previous) await caches.delete(name);
  }
}

async function cachedAsset(request) {
  const { cache, name, manifest } = await activeShell();
  const fresh = await cache.match(request);
  if (fresh) return fresh;
  const previous = manifest?.previous;
  if (previous === cacheName || isBuildCache(previous)) {
    const older = await (await caches.open(previous)).match(request);
    if (older) return older;
  }
  for (const candidate of await caches.keys()) {
    if (
      (candidate !== cacheName && !isBuildCache(candidate)) ||
      candidate === name ||
      candidate === previous
    )
      continue;
    const store = await caches.open(candidate);
    if (candidate === cacheName || (await store.match(abs(stagedMarkerPath)))) {
      const older = await store.match(request);
      if (older) return older;
    }
  }
  return undefined;
}

async function primeShell() {
  const active = await activeShell();
  const shell = await fetch(abs(shellPath), {
    cache: "reload",
    credentials: "omit",
    redirect: "error",
  });
  if (!shell.ok || !shell.headers.get("content-type")?.includes("text/html"))
    throw Error("Offline shell not available.");
  const html = await shell.clone().text();
  if (!html.includes("Archie offline recovery")) throw Error("Unexpected public shell.");
  const build = await buildId(html);
  const drafts = html.includes('name="archie-recovery-drafts" content="v1"');
  const activeReady = await complete(active.cache, active.manifest);
  if (activeReady && (active.manifest.build === build || (active.manifest.drafts && !drafts))) {
    await pruneUnusedBuilds(active.name, active.manifest.previous).catch(() => {});
    return true;
  }
  const cssFiles = new Set();
  const paths = new Set();
  for (const match of html.matchAll(/\b(?:src|href)="([^"]+)"/gu)) {
    const found = asset(match[1]);
    if (!found) continue;
    paths.add(found);
    if (new URL(found).pathname.endsWith(".css")) cssFiles.add(found);
  }
  if (!paths.size || paths.size > 150) throw Error("Offline shell assets not found.");
  const fetched = new Map();
  for (const path of paths) {
    const reply = await fetch(path, { credentials: "omit", redirect: "error" });
    if (!isUsableAsset(path, reply)) throw Error("Offline shell asset not available.");
    fetched.set(path, reply);
    if (cssFiles.has(path)) {
      const css = await reply.clone().text();
      for (const match of css.matchAll(/url\(\s*["']?([^"'\s)]+)/gu)) {
        const found = asset(match[1], path);
        if (found) paths.add(found);
      }
    }
    if (paths.size > 150) throw Error("Too many offline shell assets.");
  }
  // Stage in an unreferenced cache, then switch the single manifest entry.
  // The previous cache stays available to documents from that build.
  const name = buildPrefix + build + ":" + crypto.randomUUID();
  const staged = await caches.open(name);
  const manifest = {
    cache: name,
    build,
    assets: [...paths],
    drafts,
    ...(activeReady ? { previous: active.name } : {}),
  };
  try {
    for (const [path, reply] of fetched) await staged.put(path, reply);
    await staged.put(abs(shellPath), shell);
    if (!(await complete(staged, manifest))) throw Error("Offline shell is incomplete.");
    await staged.put(abs(stagedMarkerPath), new Response(build));
    await active.index.put(abs(manifestPath), new Response(JSON.stringify(manifest)));
  } catch (error) {
    await caches.delete(name).catch(() => {});
    throw error;
  }
  await pruneUnusedBuilds(name, manifest.previous).catch(() => {});
  return true;
}

function warmShell() {
  if (!warming) {
    const prime = () => primeShell().catch(() => available());
    // Serialize competing activations and readiness requests for this origin.
    warming = (self.navigator.locks?.request(cacheName, prime) ?? prime()).finally(() => {
      warming = undefined;
    });
  }
  return warming;
}

self.addEventListener("message", (event) => {
  if (event.origin !== self.location.origin || event.data !== "archie-prime-v1" || !event.ports[0])
    return;
  event.waitUntil(
    warmShell().then(
      (ready) => event.ports[0].postMessage(ready),
      () => event.ports[0].postMessage(false),
    ),
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== "GET") return;
  if (url.pathname === shellPath && event.request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const { cache } = await activeShell();
        const cached = await cache.match(abs(shellPath));
        return cached ?? fetch(event.request);
      })(),
    );
  } else if (
    event.request.mode === "navigate" &&
    /^\/(?:models|drafts)\/[0-9a-f-]{36}$/u.test(url.pathname)
  ) {
    event.respondWith(
      fetch(event.request).catch(async () => {
        const draft = url.pathname.startsWith("/drafts/");
        if (!(await available(draft))) return Response.error();
        const fragment = (draft ? "draft-" : "") + url.pathname.split("/").at(-1);
        return Response.redirect(abs(shellPath + "#" + fragment).href, 303);
      }),
    );
  } else if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      (async () => {
        return (await cachedAsset(event.request)) ?? fetch(event.request);
      })(),
    );
  }
});
