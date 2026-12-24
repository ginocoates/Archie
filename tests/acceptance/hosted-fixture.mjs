// Serve the built application in a separate, loopback-only test origin.
// Inject one normal import into the unmodified worker before its first read.
import http from "node:http";
import { readFile } from "node:fs/promises";
const [upstreamPort = "32175", fixturePort = "32176", source] = process.argv.slice(2);
if (
  ![upstreamPort, fixturePort].every(
    (port) => /^\d{1,5}$/.test(port) && Number(port) > 0 && Number(port) < 65536,
  )
)
  throw Error("Expected local port numbers.");
const bytes = await readFile(source ?? new URL("./identity.yaml", import.meta.url));
const preload = `<script>const OriginalWorker=window.Worker;window.Worker=class extends OriginalWorker{constructor(...args){super(...args);this.postMessage({id:-1,command:{kind:"import",bytes:Uint8Array.from(atob("${bytes.toString("base64")}"),c=>c.charCodeAt(0))}});}};</script>`;
http
  .createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      if (req.method !== "GET" || (path !== "/" && !path.startsWith("/_next/"))) {
        res.writeHead(404).end();
        return;
      }
      const upstream = await fetch("http://127.0.0.1:" + upstreamPort + path);
      res.setHeader(
        "Content-Type",
        upstream.headers.get("content-type") ?? "application/octet-stream",
      );
      res.statusCode = upstream.status;
      if (path === "/") res.end((await upstream.text()).replace("<head>", "<head>" + preload));
      else res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.writeHead(502).end("Local verification build unavailable");
    }
  })
  .listen(Number(fixturePort), "127.0.0.1");
