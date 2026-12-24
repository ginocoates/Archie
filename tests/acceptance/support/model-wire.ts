import { expect, type Page, type TestInfo } from "@playwright/test";
import type { Intent } from "@archie/model/context";
import type { Request, Reply } from "../../../apps/web/src/protocol";

type WireCommand = { id: number; kind: Request["command"]["kind"]; intent?: Intent };
type WireReply = Pick<Reply, "id" | "view" | "error">;
type WireLog = { commands: WireCommand[]; replies: WireReply[] };

declare global {
  interface Window {
    archieVerificationWire?: WireLog;
  }
}

// Install before navigation; the hosted fixture wraps this Worker afterwards.
export async function installWire(page: Page) {
  await page.addInitScript(() => {
    const wire: WireLog = { commands: [], replies: [] };
    window.archieVerificationWire = wire;
    const NativeWorker = window.Worker;
    const scopeNotices = new Set<number>();
    window.Worker = class extends NativeWorker {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        this.addEventListener("message", ({ data }: MessageEvent<Reply | undefined>) => {
          if (data && typeof data.id === "number" && data.view) {
            if (scopeNotices.delete(data.id)) return;
            // No file bytes in diagnostics, including exported YAML.
            wire.replies.push({ id: data.id, view: data.view, error: data.error });
          }
        });
      }

      override postMessage(
        message: Request,
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        const command = message?.command;
        if (command?.kind === "deletion:activate") {
          // Navigation changes the review scope, but never the model. Keep the
          // asynchronous acknowledgement out of model transaction baselines.
          scopeNotices.add(message.id);
        } else if (command && typeof command.kind === "string") {
          wire.commands.push({
            id: message.id,
            kind: command.kind,
            ...(command.kind === "edit" ? { intent: command.intent } : {}),
          });
        }
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
}

export function latestView(page: Page) {
  return page.evaluate(() => window.archieVerificationWire?.replies.at(-1)?.view ?? null);
}

export async function readModelView(page: Page) {
  const view = await latestView(page);
  if (!view?.model) throw new Error("The model worker has not loaded a model");
  return { ...view, model: view.model };
}

// Capture before the input, not after a card appears: rendering can follow the reply.
export async function wireBaseline(page: Page) {
  const baseline = await page.evaluate(() => {
    const wire = window.archieVerificationWire;
    const view = wire?.replies.at(-1)?.view;
    return wire && view?.model
      ? {
          commandCount: wire.commands.length,
          replyCount: wire.replies.length,
          session: view.session,
          revision: view.revision,
        }
      : null;
  });
  if (!baseline)
    throw new Error("Install the wire logger and load a model before taking a baseline");
  return baseline;
}

type Baseline = Awaited<ReturnType<typeof wireBaseline>>;

export async function editSettled(
  page: Page,
  before: Baseline,
  matches: (intent: Intent) => boolean,
) {
  let settled: { intent: Intent; reply: WireReply } | undefined;
  await expect
    .poll(
      async () => {
        const { commands, replies } = await page.evaluate(
          ({ commandCount, replyCount }) => ({
            commands: window.archieVerificationWire?.commands.slice(commandCount) ?? [],
            replies: window.archieVerificationWire?.replies.slice(replyCount) ?? [],
          }),
          before,
        );
        for (const { id, intent } of commands) {
          if (!intent || !matches(intent)) continue;
          const reply = replies.find(
            (r) =>
              r.id === id && r.view.session === before.session && r.view.revision > before.revision,
          );
          if (reply && !reply.error) {
            settled = { intent, reply };
            return true;
          }
        }
        return false;
      },
      { message: "the expected worker edit commits after the baseline" },
    )
    .toBe(true);
  if (!settled) throw new Error("The expected worker edit did not settle");
  return settled;
}

export async function placementSettled(
  page: Page,
  before: Baseline,
  diagramId: string,
  elementId: string,
) {
  const { reply } = await editSettled(
    page,
    before,
    (intent) =>
      ((intent.type === "addElement" && intent.element.id === elementId) ||
        (intent.type === "placeExisting" && intent.elementId === elementId)) &&
      intent.diagramId === diagramId,
  );
  return (
    reply.view.model?.diagrams
      .find((diagram) => diagram.id === diagramId)
      ?.placements.find((placement) => placement.element === elementId) ?? null
  );
}

export async function attachWireOnFailure(page: Page, info: TestInfo) {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  const wire = await page.evaluate(() => window.archieVerificationWire ?? null).catch(() => null);
  if (wire) {
    await info.attach("model-worker-wire", {
      body: JSON.stringify(wire, null, 2),
      contentType: "application/json",
    });
  }
}

declare global {
  interface Window {
    archieReleaseHeldEdit?: () => void;
  }
}

/** Delay an edit request or its real reply while the editor is waiting. */
export async function holdWorkerEdit(
  page: Page,
  intentType: Intent["type"],
  stage: "request" | "reply" = "request",
) {
  await page.addInitScript(
    ({ intentType, stage }) => {
      const NativeWorker = window.Worker;
      window.Worker = class extends NativeWorker {
        private readonly held = new Set<number>();

        constructor(...args: ConstructorParameters<typeof Worker>) {
          super(...args);
          if (stage !== "reply") return;
          this.addEventListener(
            "message",
            (event: MessageEvent<Reply>) => {
              if (!this.held.delete(event.data?.id)) return;
              event.stopImmediatePropagation();
              window.archieReleaseHeldEdit = () =>
                this.dispatchEvent(new MessageEvent("message", { data: event.data }));
            },
            { capture: true },
          );
        }

        override postMessage(
          message: Request,
          options?: Transferable[] | StructuredSerializeOptions,
        ) {
          const send = () => {
            if (Array.isArray(options)) super.postMessage(message, options);
            else super.postMessage(message, options);
          };
          if (message?.command?.kind === "edit" && message.command.intent.type === intentType) {
            if (stage === "request") {
              window.archieReleaseHeldEdit = send;
              return;
            }
            this.held.add(message.id);
          }
          send();
        }
      };
    },
    { intentType, stage },
  );
}
