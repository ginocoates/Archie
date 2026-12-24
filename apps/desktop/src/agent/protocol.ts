import type { Readable } from "node:stream";
import { version as appVersion } from "../../package.json";
import { AgentAccess } from "./access";
import { agentTools } from "./tool-catalog";
import { record } from "./tools";

export const protocolVersion = "2025-06-18";
export const requestLimit = 256 * 1024;
export const resultLimit = 8 * 1024 * 1024;

export async function* jsonLines(stream: Readable, limit = requestLimit): AsyncGenerator<unknown> {
  let current = Buffer.alloc(0);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for await (const value of stream) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(10, start);
      const slice = chunk.subarray(start, end === -1 ? chunk.length : end);
      if (current.length + slice.length > limit) throw Error("Agent message too large.");
      const line = current.length ? Buffer.concat([current, slice]) : slice;
      if (end === -1) {
        current = line;
        break;
      }
      current = Buffer.alloc(0);
      start = end + 1;
      if (line.length) {
        try {
          yield JSON.parse(decoder.decode(line)) as unknown;
        } catch {
          yield undefined;
        }
      }
    }
  }
}

type Peer = ReturnType<AgentAccess["accept"]>;
type RpcId = number | string;
const version = "2.0";
const ok = (id: RpcId, result: object = {}) => ({ jsonrpc: version, id, result });
const error = (id: RpcId | null, code: number, message: string) => ({
  jsonrpc: version,
  id,
  error: { code, message },
});
const text = (value: unknown) => ({ type: "text", text: JSON.stringify(value) });
const toolError = (message: string) => ({
  isError: true,
  content: [{ type: "text", text: message }],
});

export async function respond(access: AgentAccess, peer: Peer, raw: unknown) {
  if (raw === undefined) return error(null, -32700, "Invalid JSON.");
  const request = record(raw);
  const id = request.id;
  const validId =
    typeof id === "string" ? id.length <= 256 : typeof id === "number" && Number.isFinite(id);
  if (request.jsonrpc !== version || typeof request.method !== "string")
    return error(validId ? (id as RpcId) : null, -32600, "Invalid request.");
  const method = request.method;
  if (!validId) {
    if (id !== undefined) return error(null, -32600, "Invalid request ID.");
    if (method === "notifications/initialized" && peer.allowed) peer.initialized = true;
    return;
  }
  const requestId = id as RpcId;
  if (method === "ping") return ok(requestId);
  if (method === "initialize") {
    try {
      const params = record(request.params);
      if (typeof params.protocolVersion !== "string")
        return error(requestId, -32602, "A protocol version is required.");
      await access.authorize(peer, record(params.clientInfo).name);
      access.current(peer);
      return ok(requestId, {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "Archie", version: appVersion },
      });
    } catch {
      return error(requestId, -32001, "Local agent access was not approved.");
    }
  }
  if (!peer.initialized) return error(requestId, -32002, "Initialize the local session first.");
  try {
    if (method === "tools/list") {
      access.current(peer);
      return ok(requestId, { tools: agentTools });
    }
    if (method !== "tools/call") return error(requestId, -32601, "Method not found.");
    const params = record(request.params);
    if (typeof params.name !== "string")
      return error(requestId, -32602, "A tool name is required.");
    const value = await access.request(peer, params.name, params.arguments, requestId);
    if (params.name === "archie_screenshot") {
      const { png, ...details } = value as {
        png: string;
        width: number;
        height: number;
        diagramId: string;
      };
      return ok(requestId, {
        content: [text(details), { type: "image", mimeType: "image/png", data: png }],
        structuredContent: details,
      });
    }
    return ok(requestId, { content: [text(value)], structuredContent: value });
  } catch (cause) {
    return ok(
      requestId,
      toolError(cause instanceof Error ? cause.message : "The Archie request failed."),
    );
  }
}
