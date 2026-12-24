import { buildScene } from "@archie/editor/scene";
import { lintDiagram } from "@archie/editor/diagram-lint";
import { drawingGeometry, parsePaintedLabels } from "./geometry";
import { randomUUID } from "node:crypto";
import {
  modelDrawingPresentation,
  suggestedId,
  type Intent,
  type Model,
} from "@archie/model/context";
import type { DeletionPreview } from "@archie/editor/deletion-review";
import type {
  LocalAgentFrame,
  LocalAgentLabelBounds,
  LocalAgentRoute,
  LocalAgentRouteProof,
  Stamp,
  View,
} from "@archie/editor/authority";
import { AgentDisplay, AgentFrames } from "./display";
import { drawingIntent } from "./drawing-intent";
import { isPropertyRoute, propertyIntents } from "./property-intent";
import { applyBatch } from "./batch";
import { mutationInput, MutationJournal } from "./journal";
import { lookupAgentTool, type ToolRoute } from "./tool-catalog";
import {
  boundedText,
  deploymentImpactPaths,
  describeDiagram,
  diagramBrief,
  record,
  requireKeys,
} from "./tools";

type DeletionStamp = Stamp & { diagram: string; navigation: number; token: string };
type Peer = {
  id: string;
  name: string;
  allowed: boolean;
  binding: string;
  open: boolean;
  initialized: boolean;
  work: string | null;
  parked: string | null;
  inspection?: { id: string; session: string; revision: number; navigation: number };
  deletion?: DeletionStamp;
  terminate(): void;
};
type MutationReceipt =
  | { kind: "accepted"; value: object; frame?: LocalAgentFrame; session: string }
  | {
      kind: "refused";
      message: string;
      session: string;
      drawing: string | null;
      navigation: number;
    };
type Consent = { client: string; model: string | null; signal: AbortSignal };
type Ports = {
  read(): View;
  approve(request: Consent): Promise<boolean>;
  initialModel(name: string, current: () => boolean): boolean;
  edit(stamp: Stamp, intent: Intent): void;
  editBatch?<T>(stamp: Stamp, label: string, plan: (stage: (intent: Intent) => Model) => T): T;
  deletion?: {
    preview(actor: string, stamp: Stamp, diagram: string, element: string): DeletionPreview;
    confirm(actor: string, token: string): void;
    release(actor: string): void;
  };
  changed(): void;
  renderScreenshot?(
    frame: LocalAgentFrame,
  ): Promise<{ png: string; width: number; height: number }>;

  beforeDelivery?(): Promise<void>;
  frameTimeout?: number;
};

const scopeDenied = () => Error("That model or drawing is not available to this connection.");
const reInspect = () => Error("The active drawing changed. Inspect it again before editing.");
const safeClient = (raw: unknown) =>
  (typeof raw === "string" ? raw.replace(/\p{C}/gu, " ").slice(0, 64).trim() : "") ||
  "Local client";

export class AgentAccess {
  private readonly peers = new Set<Peer>();
  private approval: { peer: Peer; controller: AbortController } | null = null;
  private initializing: Peer | null = null;
  private session = "";
  private switching = false;
  private opening = false;
  private scopeEpoch = 0;
  private readonly display = new AgentDisplay();
  private readonly frames = new AgentFrames();
  private restingScene: { frame: LocalAgentFrame; labels: LocalAgentLabelBounds[] } | null = null;
  private readonly receipts = new WeakMap<object, LocalAgentFrame>();
  private readonly journals = new WeakMap<Peer, MutationJournal<MutationReceipt>>();
  private following: string | null = null;
  private resume: { peerId: string; target: string; generation: number } | null = null;
  private stopped = false;

  constructor(private readonly ports: Ports) {}

  accept(terminate: () => void): Peer {
    if (this.stopped || this.peers.size >= 4) throw Error("Too many local clients.");
    const peer = {
      id: randomUUID(),
      name: "",
      allowed: false,
      binding: "",
      initialized: false,
      work: null,
      parked: null,
      open: true,
      terminate,
    };
    this.peers.add(peer);
    return peer;
  }

  leave(peer: Peer, terminate = false) {
    if (!this.peers.delete(peer)) return;
    peer.open = false;
    this.clearDeletion(peer);
    if (this.approval?.peer === peer) this.approval.controller.abort();
    if (this.following === peer.id) this.following = null;
    if (this.resume?.peerId === peer.id) this.resume = null;
    if (this.display.pendingPeer() === peer.id) this.display.cancelRoute();
    this.frames.changed();
    if (terminate) peer.terminate();
    if (peer.allowed) this.ports.changed();
  }

  disconnect(id: string) {
    const peer = [...this.peers].find((item) => item.allowed && item.id === id);
    if (peer) this.leave(peer, true);
  }

  close() {
    this.stopped = true;
    for (const peer of [...this.peers]) this.leave(peer, true);
    this.approval?.controller.abort();
  }

  connections(view = this.ports.read()) {
    return [...this.peers]
      .filter((peer) => peer.allowed && peer.binding === view.session)
      .map(({ id, name, parked }) => {
        const drawing = view.model?.diagrams.find((diagram) => diagram.id === parked);
        return {
          id,
          name,
          following: this.following === id,
          parked: drawing ? { id: drawing.id, title: drawing.title } : undefined,
          resumePending: this.resume?.peerId === id,
        };
      });
  }

  route() {
    return this.display.pending();
  }

  private park(fallback: string | null) {
    this.following = null;
    this.resume = null;
    for (const peer of this.peers) if (peer.allowed) peer.parked ??= peer.work ?? fallback;
  }

  control(id: string, choice: "follow" | "take-over" | "resume") {
    const peer = [...this.peers].find((item) => item.allowed && item.id === id);
    if (!peer) return;
    const view = this.current(peer);
    const active = this.display.diagram;
    if (!view.model || !active) return;
    if (choice === "resume") {
      if (
        !peer.parked ||
        !view.model.diagrams.some((drawing) => drawing.id === peer.parked) ||
        peer.parked === active
      )
        return;
      this.following = null;
      this.display.advanceControl();
      this.resume = { peerId: id, target: peer.parked, generation: this.display.generation };
    } else if (choice === "follow") {
      this.following = id;
      this.resume = null;
      this.display.advanceControl();
      peer.parked = null;
      peer.work = active;
    } else if (choice === "take-over") {
      this.park(active);
      this.display.advanceControl();
    }
    this.frames.changed();
    this.ports.changed();
  }

  observe(view: View) {
    if (view.session !== this.session || view.switching !== this.switching) {
      this.scopeEpoch++;
      this.approval?.controller.abort();
    }
    this.switching = view.switching;
    for (const peer of this.peers)
      if (view.switching || (peer.deletion && !this.matchesDeletion(peer.deletion, view)))
        this.clearDeletion(peer);
    if (view.session !== this.session) {
      this.session = view.session;
      // A no-model grant stays in Follow when that peer creates its first model.
      // Every other model switch revokes the old connections below.
      if (!this.initializing || this.following !== this.initializing.id) this.following = null;
      this.resume = null;
      this.display.reset();
      for (const peer of [...this.peers]) {
        if (!peer.allowed) continue;
        if (peer === this.initializing && view.model) peer.binding = view.session;
        else this.leave(peer, true);
      }
    } else if (
      this.display.diagram &&
      !view.model?.diagrams.some((diagram) => diagram.id === this.display.diagram)
    ) {
      this.park(this.display.diagram);
      this.display.reset();
    } else if (view.switching) {
      this.display.cancelRoute();
    }
    this.frames.changed();
  }

  openingChanged(active: boolean) {
    this.opening = active;
    if (active) {
      for (const peer of this.peers) this.clearDeletion(peer);
      this.scopeEpoch++;
      this.approval?.controller.abort();
      if (this.display.cancelRoute()) this.ports.changed();
      this.frames.changed();
    }
  }

  private canDisplay(view: View, session: string, diagram: string) {
    return (
      !this.stopped &&
      !this.opening &&
      !view.switching &&
      view.session === session &&
      view.model?.diagrams.some((item) => item.id === diagram)
    );
  }

  navigating(session: string, drawing: string) {
    if (!this.canDisplay(this.ports.read(), session, drawing)) return;
    const previous = this.display.diagram;
    if (!this.display.human(drawing)) return;
    this.park(previous);
    this.frames.changed();
    this.ports.changed();
  }

  claim(route: LocalAgentRoute) {
    const peer = [...this.peers].find((item) => item.id === this.display.pendingPeer());
    if (!peer) return false;
    const view = this.current(peer);
    return this.canDisplay(view, route.session, route.target) ? this.display.claim(route) : false;
  }

  commitRoute(route: LocalAgentRoute) {
    const peer = [...this.peers].find((item) => item.id === this.display.pendingPeer());
    if (!peer) return null;
    const view = this.current(peer);
    return this.canDisplay(view, route.session, route.target) ? this.display.commit(route) : null;
  }

  activate(session: string, diagramId: string, proof?: LocalAgentRouteProof) {
    if (!this.canDisplay(this.ports.read(), session, diagramId)) return null;
    const before = this.display.diagram;
    const change = this.display.activate(diagramId, proof);
    if (!change) return null;
    if (before !== diagramId || change.peerId) {
      for (const peer of this.peers) {
        if (peer.id === change.peerId || (!change.peerId && peer.parked === diagramId)) {
          peer.parked = null;
          peer.work = diagramId;
        }
      }
      this.frames.changed();
      this.ports.changed();
    }
    return this.display.generation;
  }

  private matchesFrame(view: View, frame: LocalAgentFrame) {
    return (
      Boolean(this.canDisplay(view, frame.session, frame.diagramId)) &&
      frame.diagramId === this.display.diagram &&
      frame.revision === view.revision &&
      frame.navigationGeneration === this.display.generation &&
      !this.display.pending()
    );
  }

  painted(frame: LocalAgentFrame) {
    if (this.matchesFrame(this.ports.read(), frame)) this.frames.seen(frame);
  }

  geometry(frame: LocalAgentFrame, rawLabels: unknown) {
    if (!this.matchesFrame(this.ports.read(), frame)) return;
    const labels = parsePaintedLabels(rawLabels);
    this.restingScene = labels ? { frame, labels } : null;
    this.frames.changed();
  }

  async authorize(peer: Peer, clientName: unknown) {
    if (this.stopped || !this.peers.has(peer) || peer.allowed || this.approval)
      throw Error("A local agent connection is unavailable.");
    const view = this.ports.read();
    if (this.opening || view.switching)
      throw Error("Finish opening the drawing before connecting.");
    const stamp = this.scopeEpoch;
    const name = safeClient(clientName);
    const controller = new AbortController();
    const request = { peer, controller };
    this.approval = request;
    const timer = setTimeout(() => controller.abort(), 45000);
    timer.unref();
    try {
      const approved = await this.ports.approve({
        client: name,
        model: view.model?.name ?? null,
        signal: controller.signal,
      });
      if (
        !approved ||
        controller.signal.aborted ||
        this.stopped ||
        this.opening ||
        !peer.open ||
        !this.peers.has(peer) ||
        this.scopeEpoch !== stamp ||
        this.ports.read().session !== view.session
      )
        throw Error("Local agent access was not approved for the current model.");
      const firstConnection = ![...this.peers].some((other) => other.allowed);
      peer.name = name;
      peer.binding = view.session;
      peer.allowed = true;
      if (firstConnection) {
        this.following = peer.id;
        peer.work = this.display.diagram;
      }
      this.ports.changed();
    } finally {
      clearTimeout(timer);
      if (this.approval === request) this.approval = null;
    }
  }

  private bound(peer: Peer) {
    const view = this.ports.read();
    if (
      this.stopped ||
      !this.peers.has(peer) ||
      !peer.open ||
      !peer.allowed ||
      peer.binding !== view.session
    )
      throw scopeDenied();
    return view;
  }

  current(peer: Peer) {
    const view = this.bound(peer);
    if (this.opening || view.switching) throw scopeDenied();
    return view;
  }

  private inspection(peer: Peer, view: View) {
    const navigation = this.display.generation;
    const prior = peer.inspection;
    if (
      prior?.session === view.session &&
      prior.revision === view.revision &&
      prior.navigation === navigation
    )
      return prior.id;
    const id = randomUUID();
    peer.inspection = { id, session: view.session, revision: view.revision, navigation };
    return id;
  }

  private requireInspection(peer: Peer, view: View, inspectionId: unknown) {
    const checked = peer.inspection;
    if (
      !checked ||
      inspectionId !== checked.id ||
      checked.session !== view.session ||
      checked.revision !== view.revision ||
      checked.navigation !== this.display.generation
    )
      throw Error("A fresh inspection of the current drawing is required.");
  }

  private matchesDeletion(review: DeletionStamp, view: View) {
    return (
      review.session === view.session &&
      review.revision === view.revision &&
      review.diagram === this.display.diagram &&
      review.navigation === this.display.generation
    );
  }

  private clearDeletion(peer: Peer) {
    if (!peer.deletion) return;
    delete peer.deletion;
    this.ports.deletion?.release(peer.id);
  }

  async request(peer: Peer, name: string, raw: unknown, rpcId: number | string) {
    const tool = lookupAgentTool(name);
    const route = tool?.route;
    if (route === "screenshot") return this.screenshot(peer, raw);
    if (route === "geometry" || route === "lint")
      return this.inspectPresentation(peer, route === "geometry", raw);
    if (tool?.mode !== "mutation") {
      const navigation = this.display.generation;
      const output = this.dispatch(peer, route, raw);
      const value = await this.deliver(peer, output);
      if (navigation !== this.display.generation) throw scopeDenied();
      if (route === "previewDeletion") {
        const view = this.current(peer);
        const review = peer.deletion;
        if (
          !review ||
          review.token !== (output as DeletionPreview).token ||
          !this.matchesDeletion(review, view)
        )
          throw Error("The deletion review changed. Open a fresh review.");
      }
      return value;
    }
    // Reserve even when the user's file chooser is open. A temporary scope
    // refusal becomes the permanent outcome for this unchanged request ID.
    const scope = {
      session: this.bound(peer).session,
      drawing: this.display.diagram,
      navigation: this.display.generation,
    };
    const input = mutationInput(name, raw, rpcId);
    let journal = this.journals.get(peer);
    if (!journal) {
      journal = new MutationJournal();
      this.journals.set(peer, journal);
    }
    const run = async (): Promise<MutationReceipt> => {
      let output: object;
      try {
        const view = this.current(peer);
        if (typeof input.args.revision === "number" && input.args.revision !== view.revision)
          throw Error("Model revision conflict. Inspect the updated drawing before retrying.");
        this.requireInspection(peer, view, input.inspectionId);
        output = this.dispatch(peer, tool.route, input.args);
      } catch (cause) {
        return {
          kind: "refused",
          ...scope,
          message: cause instanceof Error ? cause.message : "The Archie request failed.",
        };
      }
      // The mutation is already accepted. A host transition can stop frame
      // presentation or delivery, but cannot turn admission into refusal.
      const session = peer.binding;
      const frame = this.receipts.get(output);
      const value = await this.presentation(peer, output).catch(() =>
        frame ? { ...output, presented: false, saved: false } : output,
      );
      return { kind: "accepted", value, frame, session };
    };
    const { result, replay } = (() => {
      try {
        return journal.reserve(input.key, input.digest, run);
      } catch (cause) {
        // A duplicate conflict while the human owns File Open reveals no
        // receipt information, even about the rejected request ID.
        this.current(peer);
        throw cause;
      }
    })();
    if (replay) this.current(peer);
    const receipt = await this.deliver(peer, await result);
    const live = this.current(peer);
    if (receipt.session !== live.session) throw scopeDenied();
    if (receipt.kind === "refused") {
      if (
        receipt.drawing !== this.display.diagram ||
        receipt.navigation !== this.display.generation
      )
        throw scopeDenied();
      throw Error(receipt.message);
    }
    if (!receipt.frame) return receipt.value;
    const frame = receipt.frame;
    if (!live.model?.diagrams.some((item) => item.id === frame.diagramId)) throw scopeDenied();
    const historical =
      frame.diagramId !== this.display.diagram ||
      frame.navigationGeneration !== this.display.generation;
    if (historical && replay) throw scopeDenied();
    // A write accepted before user navigation still happened. Its first
    // response cannot imply that its completed frame is today's canvas.
    return historical ? { ...receipt.value, presented: false, historical: true } : receipt.value;
  }

  private async screenshot(peer: Peer, raw: unknown) {
    const view = this.current(peer);
    const args = record(raw);
    requireKeys(args, ["modelId", "diagramId"]);
    const diagram = view.model?.diagrams.find(({ id }) => id === args.diagramId);
    if (!diagram || args.modelId !== view.session || diagram.id !== this.display.diagram)
      throw scopeDenied();
    const renderer = this.ports.renderScreenshot;
    if (!renderer) throw Error("Drawing screenshots are unavailable.");
    const frame = {
      session: view.session,
      revision: view.revision,
      diagramId: diagram.id,
      navigationGeneration: this.display.generation,
    };
    const epoch = this.scopeEpoch;
    const current = () => {
      try {
        return epoch === this.scopeEpoch && this.matchesFrame(this.current(peer), frame);
      } catch {
        return false;
      }
    };
    if (!(await this.frames.wait(frame, current, this.ports.frameTimeout)) || !current())
      throw reInspect();
    const image = await renderer(frame);
    const result = await this.deliver(peer, {
      ...image,
      modelId: frame.session,
      diagramId: frame.diagramId,
      revision: frame.revision,
      navigationGeneration: frame.navigationGeneration,
    });
    if (!current()) throw reInspect();
    return result;
  }

  private async inspectPresentation(peer: Peer, measure: boolean, raw: unknown) {
    const view = this.current(peer);
    const args = record(raw);
    requireKeys(args, ["modelId", "diagramId"]);
    const drawing = view.model?.diagrams.find((item) => item.id === args.diagramId);
    if (args.modelId !== view.session || !view.model || !drawing) throw scopeDenied();
    const frame = {
      session: view.session,
      revision: view.revision,
      diagramId: drawing.id,
      navigationGeneration: this.display.generation,
    };
    const epoch = this.scopeEpoch;
    const current = () => {
      try {
        return epoch === this.scopeEpoch && this.matchesFrame(this.current(peer), frame);
      } catch {
        return false;
      }
    };
    const resting = () => {
      const snapshot = this.restingScene;
      return snapshot &&
        snapshot.frame.session === frame.session &&
        snapshot.frame.diagramId === frame.diagramId &&
        snapshot.frame.revision === frame.revision &&
        snapshot.frame.navigationGeneration === frame.navigationGeneration
        ? snapshot
        : null;
    };
    if (
      !(await this.frames.wait(
        frame,
        current,
        this.ports.frameTimeout,
        () => !measure || !!resting(),
      ))
    )
      throw Error("The active painted drawing is not ready. Inspect it again.");
    const snapshot = resting();
    if (!current() || (measure && !snapshot)) throw reInspect();
    const scene = buildScene(view.model, drawing);
    const { session: modelId, ...scope } = frame;
    const result = {
      modelId,
      ...scope,
      ...(measure
        ? drawingGeometry(drawing, scene, snapshot!.labels)
        : { findings: lintDiagram(view.model, drawing, scene) }),
    };
    await this.deliver(peer, result);
    if (!current() || (measure && snapshot !== resting())) throw reInspect();
    return result;
  }

  async deliver<T>(peer: Peer, result: T): Promise<T> {
    await this.ports.beforeDelivery?.();
    this.current(peer);
    return result;
  }

  call(peer: Peer, name: string, raw: unknown): object {
    return this.dispatch(peer, lookupAgentTool(name)?.route, raw);
  }

  private dispatch(peer: Peer, route: ToolRoute | undefined, raw: unknown): object {
    const view = this.current(peer);
    if (raw !== undefined && (raw === null || typeof raw !== "object" || Array.isArray(raw)))
      throw Error("Expected an object for tool arguments.");
    const args = record(raw);
    if (route === "createModel") return this.create(peer, view, args);
    if (route === "inspectModel" && !view.model && args.modelId === undefined) {
      requireKeys(args, []);
      return { model: null, canCreate: true, inspectionId: this.inspection(peer, view) };
    }
    const model = view.model;
    if (
      !model ||
      (route !== "inspectModel" && args.modelId !== view.session) ||
      (args.modelId !== undefined && args.modelId !== view.session)
    )
      throw scopeDenied();
    const active = model.diagrams.find((diagram) => diagram.id === this.display.diagram);
    if (route === "inspectModel") {
      requireKeys(args, ["modelId"]);
      if (!active) throw Error("The canvas is opening. Inspect it again.");
      if (!peer.parked) peer.work = active.id;
      return {
        modelId: view.session,
        name: model.name,
        revision: view.revision,
        navigationGeneration: this.display.generation,
        activeDrawing: diagramBrief(active),
        inspectionId: this.inspection(peer, view),
        properties: {
          theme: model.theme,
          focalSystem: model.focalSystem,
          presentation: modelDrawingPresentation(model),
        },
        navigation: {
          mode: this.following === peer.id ? "following" : peer.parked ? "parked" : "manual",
          resumeTarget: this.resume?.peerId === peer.id ? this.resume.target : null,
          parkedDrawing: peer.parked,
        },
        persistence: {
          state: !view.path
            ? "untitled"
            : view.fileConflict || view.phase === "unresolved" || view.problem === "save"
              ? "needs_attention"
              : view.phase === "saving" || view.phase === "checking"
                ? "saving"
                : view.dirty
                  ? "pending"
                  : "saved",
          saved: Boolean(
            view.path &&
            !view.dirty &&
            !view.fileConflict &&
            view.phase === "ready" &&
            !view.problem,
          ),
        },
        diagrams: model.diagrams.map(diagramBrief),
      };
    }
    if (route === "inspectDiagram") {
      requireKeys(args, ["modelId", "diagramId"]);
      const target = model.diagrams.find((diagram) => diagram.id === args.diagramId);
      if (!target) throw scopeDenied();
      return {
        modelId: view.session,
        revision: view.revision,
        active: active?.id === target.id,
        ...describeDiagram(model, target),
      };
    }
    if (
      !active ||
      this.display.pending() ||
      active.id !== args.diagramId ||
      view.revision !== args.revision ||
      this.display.generation !== args.navigationGeneration
    )
      throw reInspect();
    if (route === "activateDiagram") {
      requireKeys(args, [
        "modelId",
        "diagramId",
        "revision",
        "navigationGeneration",
        "targetDiagramId",
      ]);
      const target = model.diagrams.find((item) => item.id === args.targetDiagramId);
      if (!target) throw scopeDenied();
      const permit = this.resume;
      const oneShot =
        permit?.peerId === peer.id &&
        permit.target === target.id &&
        permit.generation === this.display.generation;
      if (this.following !== peer.id && !oneShot)
        throw Error("The architect is controlling navigation.");
      this.offer(peer, view, active.id, target.id);
      return this.receipt(view, target.id, view.revision, { navigationOnly: true });
    }
    if (peer.parked) throw Error("Agent editing is paused. Wait for the architect to resume it.");
    if (route === "previewDeletion" || route === "confirmDeletion")
      return this.reviewDeletion(peer, view, active.id, route, args);
    if (
      route === "createSequence" ||
      route === "createNumbered" ||
      route === "createLandscape" ||
      route === "createDeployment"
    ) {
      requireKeys(args, ["modelId", "diagramId", "revision", "navigationGeneration", "title"]);
      if (this.following !== peer.id) throw Error("The architect is controlling navigation.");
      const title = boundedText(args.title, 140);
      const target = suggestedId(model, title);
      this.current(peer);
      this.ports.edit(
        view,
        route === "createLandscape"
          ? { type: "addLandscape", title }
          : route === "createDeployment"
            ? { type: "addDeployment", title }
            : {
                type: "addDynamic",
                title,
                style: route === "createNumbered" ? "numbered" : "sequence",
              },
      );
      this.offer(peer, view, active.id, target);
      return this.receipt(view, target, view.revision + 1, { createdDiagramId: target });
    }
    if (!route || route === "screenshot" || route === "geometry" || route === "lint")
      throw Error("Unknown Archie tool.");
    if (route === "applyBatch" || isPropertyRoute(route)) {
      const editBatch = this.ports.editBatch;
      if (!editBatch) throw Error("Batch editing is unavailable in this session.");
      this.current(peer);
      const details =
        route === "applyBatch"
          ? editBatch(view, "Apply MCP drawing batch", (stage) =>
              applyBatch(args, model, active, stage),
            )
          : (() => {
              const planned = propertyIntents(route, args, model, active);
              return editBatch(view, planned.label, (stage) => {
                for (const intent of planned.intents) stage(intent);
                return planned.details;
              });
            })();
      peer.work = active.id;
      return this.receipt(view, active.id, view.revision + 1, details);
    }
    const planned = drawingIntent(route, args, model, active);
    this.current(peer);
    this.ports.edit(view, planned.intent);
    peer.work = active.id;
    return this.receipt(view, active.id, view.revision + 1, planned.details);
  }

  private reviewDeletion(
    peer: Peer,
    view: View,
    diagramId: string,
    route: "previewDeletion" | "confirmDeletion",
    args: Record<string, unknown>,
  ) {
    const deletion = this.ports.deletion;
    if (!deletion) throw Error("Model deletion is unavailable in this session.");
    const scope = ["modelId", "diagramId", "revision", "navigationGeneration"];
    if (route === "previewDeletion") {
      requireKeys(args, [...scope, "inspectionId", "elementId"]);
      this.requireInspection(peer, view, args.inspectionId);
      if (typeof args.elementId !== "string") throw Error("Choose a placed element to review.");
      this.clearDeletion(peer);
      try {
        const preview = deletion.preview(peer.id, view, diagramId, args.elementId);
        if (preview.impact.drawings.some((drawing) => drawing.id === diagramId))
          throw Error(
            "Review this deletion from the parent drawing so the active drawing remains open.",
          );
        peer.deletion = {
          session: view.session,
          revision: view.revision,
          diagram: diagramId,
          navigation: this.display.generation,
          token: preview.token,
        };
        return { ...preview, deploymentPaths: deploymentImpactPaths(view.model!, preview.impact) };
      } catch (cause) {
        delete peer.deletion;
        deletion.release(peer.id);
        throw cause;
      }
    }
    requireKeys(args, [...scope, "token"]);
    const review = peer.deletion;
    if (!review || review.token !== args.token || !this.matchesDeletion(review, view))
      throw Error("Open a fresh review before deleting.");
    // Consume the MCP review before session callbacks observe the new revision.
    delete peer.deletion;
    try {
      deletion.confirm(peer.id, review.token);
    } finally {
      deletion.release(peer.id);
    }
    peer.work = diagramId;
    return this.receipt(view, diagramId, view.revision + 1, {});
  }

  private offer(peer: Peer, view: View, source: string, target: string) {
    if (!this.display.offer(peer.id, view.session, source, target)) throw reInspect();
    this.resume = null;
    this.frames.changed();
    this.ports.changed();
  }

  private receipt(view: View, diagramId: string, revision: number, details: object) {
    const result = { modelId: view.session, diagramId, revision, ...details };
    this.receipts.set(result, {
      session: view.session,
      diagramId,
      revision,
      navigationGeneration: this.display.generation,
    });
    return result;
  }

  async presentation(peer: Peer, result: object) {
    const frame = this.receipts.get(result);
    if (!frame) return result;
    const current = () =>
      peer.open &&
      this.peers.has(peer) &&
      this.session === frame.session &&
      !this.opening &&
      !this.switching &&
      this.display.generation === frame.navigationGeneration;
    const presented = await this.frames.wait(frame, current, this.ports.frameTimeout);
    const view = this.current(peer);
    if (
      !presented &&
      this.display.pendingPeer() === peer.id &&
      this.display.generation === frame.navigationGeneration &&
      this.display.cancelRoute()
    ) {
      this.frames.changed();
      this.ports.changed();
    }
    const file = view.fileResult;
    const saved = Boolean(
      file?.session === frame.session &&
      file.outcome === "saved" &&
      file.savedRevision === frame.revision &&
      view.path &&
      file.path === view.path,
    );
    return { ...result, presented, saved };
  }

  private create(peer: Peer, view: View, args: Record<string, unknown>) {
    requireKeys(args, ["name"]);
    if (view.model || view.session || this.initializing) throw scopeDenied();
    const name = boundedText(args.name, 140);
    const stamp = this.scopeEpoch;
    this.initializing = peer;
    try {
      const accepted = this.ports.initialModel(name, () => {
        const current = this.current(peer);
        return (
          !current.model &&
          !current.session &&
          this.scopeEpoch === stamp &&
          this.initializing === peer
        );
      });
      if (!accepted) throw scopeDenied();
      const current = this.current(peer);
      if (!current.model || !current.session) throw scopeDenied();
      return {
        modelId: current.session,
        name: current.model.name,
        revision: current.revision,
        saved: false,
      };
    } finally {
      this.initializing = null;
    }
  }
}
