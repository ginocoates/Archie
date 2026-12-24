import { _electron, expect, type ElectronApplication } from "@playwright/test";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createRequire } from "node:module";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { newModel, applyIntent } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";

const electron = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");
const env = {
  NODE_ENV: process.env.NODE_ENV ?? "production",
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        entry[0] !== "ELECTRON_RUN_AS_NODE" && entry[1] !== undefined,
    ),
  ),
};
type Reply = {
  id: number;
  error?: { code: number; message: string };
  result?: {
    protocolVersion?: string;
    tools?: { name: string }[];
    content?: Array<
      { type: "text"; text: string } | { type: "image"; mimeType: string; data: string }
    >;
    isError?: boolean;
    structuredContent?: {
      name?: string;
      model?: null;
      modelId?: string;
      revision?: number;
      navigationGeneration?: number;
      inspectionId?: string;
      activeDrawing?: { id: string; title: string };
      owner?: { name: string };
      elements?: { id: string; name: string }[];
      active?: boolean;
      systemId?: string;
      elementId?: string;
      arrowId?: string;
      createdDiagramId?: string;
      token?: string;
      stepId?: string;
      instanceId?: string;
      presented?: boolean;
      saved?: boolean;
      diagram?: {
        placements: {
          element: string;
          x: number;
          y: number;
          size?: { width: number; height: number };
        }[];
      };
    };
  };
};
function client(profile: string) {
  const process: ChildProcessWithoutNullStreams = spawn(
    electron,
    ["--headless", "--user-data-dir=" + profile, main, "--archie-mcp"],
    { env, stdio: ["pipe", "pipe", "pipe"] },
  );
  let id = 0;
  let lastError = "";
  let closed = false;
  const waiters = new Map<number, { resolve(reply: Reply): void; reject(cause: unknown): void }>();
  process.stderr.setEncoding("utf8");
  process.stderr.on("data", (data: string) => {
    lastError = (lastError + data).slice(-500);
  });
  process.stdin.on("error", () => {});
  createInterface({ input: process.stdout }).on("line", (line) => {
    try {
      const reply = JSON.parse(line) as Reply;
      waiters.get(reply.id)?.resolve(reply);
    } catch (cause) {
      for (const waiter of waiters.values()) waiter.reject(cause);
    }
  });
  const exited = once(process, "exit").then(() => {
    closed = true;
    for (const waiter of waiters.values())
      waiter.reject(Error("Agent bridge closed: " + lastError));
  });
  const send = (value: object) => process.stdin.write(JSON.stringify(value) + "\n");
  return {
    process,
    exited,
    async request(method: string, params: object = {}): Promise<Reply> {
      if (closed) throw Error("Agent bridge is no longer connected.");
      const current = ++id;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await new Promise<Reply>((resolve, reject) => {
          waiters.set(current, { resolve, reject });
          timer = setTimeout(
            () => reject(Error("Timed out waiting for " + method + ": " + lastError)),
            10000,
          );
          timer.unref();
          send({ jsonrpc: "2.0", id: current, method, params });
        });
      } finally {
        if (timer) clearTimeout(timer);
        waiters.delete(current);
      }
    },
    notify(method: string) {
      send({ jsonrpc: "2.0", method });
    },
    async stop() {
      if (process.exitCode === null && process.signalCode === null) process.kill("SIGKILL");
      await exited;
    },
  };
}
export type Client = ReturnType<typeof client>;
export const initialize = (peer: Client) =>
  peer.request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "Test client", version: "0.1.0" },
  });
export async function connect(peer: Client) {
  const grant = await initialize(peer);
  expect(grant.error).toBeUndefined();
  expect(grant.result?.protocolVersion).toBe("2025-06-18");
  peer.notify("notifications/initialized");
  const result = await peer.request("tools/list");
  expect(result.result?.tools?.map((tool) => tool.name)).toEqual([
    "archie_inspect",
    "archie_inspect_diagram",
    "archie_create_model",
    "archie_add_system",
    "archie_add_person",
    "archie_add_arrow",
    "archie_move_element",
    "archie_activate_diagram",
    "archie_create_sequence",
    "archie_add_container",
    "archie_rename_element",
    "archie_add_component",
    "archie_add_class",
    "archie_place_landscape_system",
    "archie_add_sequence_message",
    "archie_place_deployment_instance",
    "archie_preview_model_deletion",
    "archie_confirm_model_deletion",
    "archie_set_arrow_layout",
    "archie_add_note",
    "archie_move_visual_group",
    "archie_align_top",
    "archie_inspect_geometry",
    "archie_inspect_lint",
    "archie_create_landscape",
    "archie_create_deployment",
    "archie_add_deployment_node",
    "archie_place_sequence_participant",
    "archie_set_model_properties",
    "archie_set_diagram_properties",
    "archie_set_element_properties",
    "archie_set_relationship_properties",
    "archie_set_step_properties",
    "archie_set_instance_properties",
    "archie_set_note_properties",
    "archie_set_group_properties",
    "archie_add_sequence_item",
    "archie_edit_sequence_item",
    "archie_remove_sequence_item",
    "archie_set_sequence_frame",
    "archie_add_code_construct",
    "archie_add_infrastructure_node",
    "archie_place_element",
    "archie_add_relationship",
    "archie_add_interaction",
    "archie_add_visual_group",
    "archie_create_numbered",
    "archie_screenshot",
    "archie_apply_batch",
  ]);
}
export const tool = (peer: Client, name: string, args: object = {}) =>
  peer.request("tools/call", { name, arguments: args });
export const inspectModel = async (peer: Client) => {
  const reply = await tool(peer, "archie_inspect");
  expect(reply.result?.isError).toBeUndefined();
  return reply.result!.structuredContent!;
};

export async function consent(app: ElectronApplication, response: 0 | 1) {
  await app.evaluate(({ dialog }, answer) => {
    const previous = dialog.showMessageBox.bind(dialog);
    dialog.showMessageBox = async (
      parent: Electron.BaseWindow | Electron.MessageBoxOptions,
      options?: Electron.MessageBoxOptions,
    ) => {
      if (options?.buttons?.includes("Connect")) {
        if (
          options.defaultId !== 0 ||
          options.cancelId !== 0 ||
          !options.detail?.includes("Test client (unverified)")
        )
          throw Error("Missing deny-by-default confirmation or client label.");
        return { response: answer, checkboxChecked: false };
      }
      if (options?.buttons?.includes("Discard"))
        return { response: options.buttons.indexOf("Discard"), checkboxChecked: false };
      return options
        ? previous(parent as Electron.BaseWindow, options)
        : previous(parent as Electron.MessageBoxOptions);
    };
  }, response);
}

export async function desktop(openModel: boolean, payload?: string) {
  const root = await mkdtemp(join(tmpdir(), "archie-33-"));
  const profile = join(root, "profile");
  const modelA = join(root, "Model A.archie.yaml");
  const modelB = join(root, "Model B.archie.yaml");
  const modelBBytes = Buffer.from(
    encodeModel(
      applyIntent(newModel("Model B"), {
        type: "addElement",
        diagramId: "context",
        element: {
          id: "system-f",
          kind: "system",
          name: "System F",
          responsibility: "Unopened private model",
        },
        position: { x: 240, y: 180 },
        focal: false,
      }),
    ),
  );
  await mkdir(profile);
  await writeFile(
    modelA,
    payload ??
      (await readFile(resolve("tests/acceptance/component-systems.yaml"), "utf8"))
        .replace("name: Component fixture", "name: Model A")
        .replaceAll("application-b", "container-b"),
  );
  await writeFile(modelB, modelBBytes);
  await writeFile(
    join(profile, "library.json"),
    JSON.stringify([{ path: modelB, name: "Model B", savedAt: "2026-12-01T00:00:00Z" }]),
  );
  const app = await _electron.launch({
    executablePath: electron,
    args: ["--headless", "--user-data-dir=" + profile, main, ...(openModel ? [modelA] : [])],
    env,
    timeout: 30000,
  });
  const child = app.process();
  const exited = once(child, "exit");
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1580, 900),
  );
  const clients: Client[] = [];
  return {
    app,
    page,
    root,
    profile,
    modelA,
    modelB,
    modelBBytes,
    attach() {
      const peer = client(profile);
      clients.push(peer);
      return peer;
    },
    async close() {
      await app
        .evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
        .catch(() => {});
      await exited;
    },
    async cleanup() {
      for (const peer of clients) await peer.stop();
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await exited;
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 60 });
    },
  };
}
