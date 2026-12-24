// Serve the built desktop renderer (ticket #6 UI suite, plan R3, Task 5) with
// a stub EditorPort injected before the renderer script. The renderer reads
// window.archie exactly like the Electron preload, so the File menu and
// Library dialog render against the stub without Electron. Loopback only.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const [portArg = "32196"] = process.argv.slice(2);
if (!/^\d{1,5}$/.test(portArg) || Number(portArg) < 1 || Number(portArg) > 65535)
  throw Error("Expected a local port number.");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dist = resolve(root, "apps/desktop/dist");
const stub = resolve(root, "tests/acceptance/desktop-library-stub-port.js");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
http
  .createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      if (req.method !== "GET") {
        res.writeHead(405).end();
        return;
      }
      if (path === "/") {
        const html = (await readFile(resolve(dist, "index.html"), "utf8")).replace(
          '<script src="renderer.js"',
          '<script src="desktop-library-stub-port.js" defer></script><script src="renderer.js"',
        );
        res.setHeader("Content-Type", "text/html");
        res.end(html);
        return;
      }
      if (path === "/desktop-library-stub-port.js") {
        res.setHeader("Content-Type", "text/javascript");
        res.end(await readFile(stub));
        return;
      }
      const file = resolve(dist, "." + path);
      if (!file.startsWith(dist)) {
        res.writeHead(404).end();
        return;
      }
      res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
      res.end(await readFile(file));
    } catch {
      res.writeHead(404).end("Not found");
    }
  })
  .listen(Number(portArg), "127.0.0.1");
