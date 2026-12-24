import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, rename, rm, writeFile } from "node:fs/promises";
import { createConnection, createServer, type Socket } from "node:net";
import { once } from "node:events";
import { isAbsolute, join, basename } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { AgentAccess } from "./access";
import { jsonLines, respond, resultLimit } from "./protocol";
import { record } from "./tools";

const endpointFile = "endpoint.json";
const endpointFolder = "local-agent";
const windowsPrefix = "\\\\.\\pipe\\archie-";
const tokenFormat = /^[a-f0-9]{64}$/u;
const socketRoot = (profile: string) => join(profile, endpointFolder);
type Endpoint = { socket: string; token: string };

async function privateDirectory(path: string, create: boolean) {
  if (create) await mkdir(path, { mode: 0o700, recursive: true });
  const stat = await lstat(path);
  if (
    !stat.isDirectory() ||
    (process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0))
  )
    throw Error("The local agent endpoint directory is not private.");
}

function validEndpoint(raw: unknown): Endpoint {
  const { socket, token } = record(raw);
  if (typeof socket !== "string" || typeof token !== "string" || !tokenFormat.test(token))
    throw Error("The local agent endpoint is invalid.");
  const validSocket =
    process.platform === "win32"
      ? socket.startsWith(windowsPrefix) &&
        /^[a-f0-9]{32}$/u.test(socket.slice(windowsPrefix.length))
      : isAbsolute(socket) && basename(socket) === "agent.sock" && Buffer.byteLength(socket) <= 100;
  if (!validSocket) throw Error("The local agent endpoint is invalid.");
  return { socket, token };
}

async function readEndpoint(profile: string) {
  const root = socketRoot(profile);
  await privateDirectory(root, false);
  const path = join(root, endpointFile);
  const candidate = await lstat(path);
  if (
    !candidate.isFile() ||
    candidate.size > 512 ||
    (process.platform !== "win32" &&
      (candidate.uid !== process.getuid?.() || (candidate.mode & 0o077) !== 0))
  )
    throw Error("The local agent endpoint is not private.");
  const fd = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const verified = await fd.stat();
    if (verified.dev !== candidate.dev || verified.ino !== candidate.ino || verified.size > 512)
      throw Error("The local agent endpoint changed.");
    const bytes = Buffer.alloc(513);
    const { bytesRead } = await fd.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== verified.size || bytesRead > 512)
      throw Error("The local agent endpoint changed.");
    return validEndpoint(JSON.parse(bytes.subarray(0, bytesRead).toString("utf8")));
  } finally {
    await fd.close();
  }
}

function hasProof(raw: unknown, token: string) {
  const supplied = record(raw).archieLocalProof;
  return (
    typeof supplied === "string" &&
    tokenFormat.test(supplied) &&
    timingSafeEqual(Buffer.from(supplied, "hex"), Buffer.from(token, "hex"))
  );
}

async function writeReply(socket: Socket, response: object) {
  const wire = JSON.stringify(response);
  if (Buffer.byteLength(wire) > resultLimit) throw Error("The agent response is too large.");
  await new Promise<void>((done, fail) =>
    socket.write(wire + "\n", (cause) => (cause ? fail(cause) : done())),
  );
}

async function serve(socket: Socket, token: string, access: AgentAccess) {
  let peer: ReturnType<AgentAccess["accept"]> | undefined;
  socket.on("error", () => {}); // transport error closes the scoped connection
  socket.once("close", () => {
    if (peer) access.leave(peer);
  });
  socket.setTimeout(7000, () => socket.destroy());
  try {
    for await (const raw of jsonLines(socket)) {
      if (!peer) {
        if (!hasProof(raw, token)) return;
        peer = access.accept(() => socket.destroy());
        continue;
      }
      socket.setTimeout(0);
      const reply = await respond(access, peer, raw);
      if (reply && !socket.destroyed && peer.open) await writeReply(socket, reply);
      if (record(raw).method === "initialize" && !peer.allowed) {
        socket.end();
        return;
      }
    }
  } catch {
    // No private transport detail is needed by a client making a malformed request.
  } finally {
    if (peer) access.leave(peer);
    if (!socket.destroyed) socket.end();
  }
}

export async function serveAgent(profile: string, access: AgentAccess) {
  const root = socketRoot(profile);
  await privateDirectory(root, true);
  const temporary =
    process.platform === "win32" ? null : await mkdtemp(join(tmpdir(), "archie-mcp-"));
  const socket = temporary
    ? join(temporary, "agent.sock")
    : windowsPrefix + randomBytes(16).toString("hex");
  const token = randomBytes(32).toString("hex");
  const endpoint = validEndpoint({ socket, token });
  const path = join(root, endpointFile);
  const staged = join(root, randomUUID() + ".tmp");
  const clients = new Set<Socket>();
  const server = createServer((connection) => {
    clients.add(connection);
    connection.once("close", () => clients.delete(connection));
    void serve(connection, token, access);
  });
  server.maxConnections = 6;
  const stop = async () => {
    access.close();
    for (const connection of clients) connection.destroy();
    server.close();
    const active = await readEndpoint(profile).catch(() => null);
    if (active?.token === token) await rm(path, { force: true }).catch(() => {});
    await rm(staged, { force: true }).catch(() => {});
    if (temporary) await rm(temporary, { recursive: true, force: true }).catch(() => {});
  };
  try {
    server.listen(endpoint.socket);
    await once(server, "listening");
    if (temporary) {
      // A private parent also prevents opening the socket by guessing its name.
      await privateDirectory(temporary, false);
    }
    await writeFile(staged, JSON.stringify(endpoint), { mode: 0o600, flag: "wx" });
    await rename(staged, path);
    server.on("error", () => void stop());
    return stop;
  } catch (cause) {
    await stop();
    throw cause;
  }
}

export async function runAgentBridge(profile: string) {
  let socket: Socket | undefined;
  const input = process.stdin;
  const output = process.stdout;
  // The MCP host owns these pipes and may close them mid-reply (for example,
  // when startup is cancelled). This adapter owns the streams for its entire
  // process, including errors emitted after a pending write callback.
  let clientDisconnected = false;
  const clientGone = () => {
    clientDisconnected = true;
    socket?.destroy();
  };
  input.on("error", clientGone);
  output.on("error", clientGone);
  output.on("close", clientGone);

  try {
    const endpoint = await readEndpoint(profile);
    if (clientDisconnected) return 0;
    const connection = createConnection(endpoint.socket);
    socket = connection;
    const done = new Promise<void>((resolve) => connection.once("close", resolve));
    const connected = await Promise.race([
      once(connection, "connect").then(() => true),
      done.then(() => false),
    ]);
    if (clientDisconnected) return 0;
    if (!connected) throw Error("The local agent endpoint closed before connecting.");

    connection.on("error", () => connection.destroy());
    connection.write(JSON.stringify({ archieLocalProof: endpoint.token }) + "\n");
    input.pipe(connection);
    connection.pipe(output, { end: false });
    await done;
    // Let any queued reply drain before Electron exits. Never write a flush
    // marker to a pipe we already know has closed.
    if (!clientDisconnected && output.writable) {
      await new Promise<void>((resolve) => output.write("", () => resolve()));
    }
    return 0;
  } catch {
    if (clientDisconnected) return 0;
    process.stderr.write("Open the Archie desktop app before connecting a local agent.\n");
    return 1;
  } finally {
    if (socket) {
      input.unpipe(socket);
      socket.unpipe(output);
      socket.destroy();
    }
    input.pause();
  }
}
