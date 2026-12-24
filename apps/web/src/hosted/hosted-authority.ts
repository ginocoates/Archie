import { prepareDrawingEdit } from "@archie/editor/drawing-edit";
import type { Model, SuppliedTheme } from "@archie/model/context";
import { describeIntent, historyRevision } from "@archie/model/history";
import { encodeModel } from "@archie/model/portable";
import {
  emptyView,
  requireCurrent,
  type EditorPort,
  type EditIntent,
  type Stamp,
  type View,
} from "@archie/editor/authority";
import { downloadInBrowser, publishInBrowser } from "@archie/editor/export-publish";
import {
  digestJson,
  hostedEnvelope,
  hostedPost,
  HostedRequestError,
  verifiedId,
  verifiedCreation,
} from "./model-client";
import {
  canonicalJson,
  type CreationPayload,
  type Envelope,
  type HostedReceipt,
  type HostedSnapshot,
  type ModelAction,
  type SavePayload,
} from "./model-contract";
import {
  checkpoint,
  checkWriter,
  cloneLocalDraft,
  newJournal,
  RecoveryFenceError,
  validateProfile,
} from "./recovery/journal";
import type { Flight, FrozenCopy, Journal, LoginProof } from "./recovery/contract";
import { recoveryCredential } from "./recovery/binding";
import {
  traceSaveActions,
  planCopy,
  planPrefix,
  recoverCopy,
  recoverPrefix,
  sameFlight,
  settleSaveFlight,
} from "./recovery/reconcile";

export type RecoveryNotice = {
  kind: "pending" | "conflict" | "checking" | "retry" | "unavailable" | "copy" | "local" | "copied";
  detail?: string;
  destination?: string;
  name?: string;
};

type History = {
  label: string;
  requestId: string;
  sourceAction?: number;
  before: Model;
  after: Model;
};
type SaveChange = ReturnType<typeof traceSaveActions>[number];
type Pending = {
  flight: Flight;
  next: Model;
  afterHash: string;
  uncertain: boolean;
};

export class HostedAuthority implements EditorPort {
  private view: View;
  private listeners = new Set<(view: View) => void>();
  private branch: Promise<string> | null = null;
  private refreshedWriteCredential?: string;
  private pending: Pending | null = null;
  private ready: Promise<Journal> | null = null;
  private record: Journal | null;
  private writes: Promise<unknown> = Promise.resolve();
  private reconciling = false;
  private recoveringCopy = false;
  private recoveryFault = "";
  private originalUnavailable = false;
  private copyFault = "";
  private volatile: ModelAction[] = [];
  private closing = false;
  private busy = false;
  private undoHistory: History[] = [];
  private redoHistory: History[] = [];
  private creating: Envelope<CreationPayload> | null = null;
  private creationUncertain = false;
  readonly confirmNewModel = true;
  readonly exportDiagram = publishInBrowser;
  readonly exportModelPdf = downloadInBrowser;

  constructor(
    private readonly initial: HostedSnapshot & { csrf?: string },
    private readonly proof: LoginProof,
    private readonly offlineReady: boolean,
    recovered: Journal | null,
  ) {
    this.record = recovered;
    const hasPending = !!(
      recovered?.actions.length ||
      recovered?.flight ||
      recovered?.localOnly ||
      recovered?.copy
    );
    this.view = {
      ...emptyView(),
      model: recovered?.working ?? initial.model,
      revision: hasPending ? recovered.baseRevision + recovered.actions.length : initial.revision,
      session: initial.id,
      dirty: hasPending,
      recoveryStatus: hasPending ? "pending" : undefined,
    };
  }
  private get url() {
    return "/api/models/" + this.initial.id;
  }
  private get writeCredential() {
    return this.refreshedWriteCredential ?? this.initial.csrf;
  }
  get unsavedLocally() {
    return this.volatile.length > 0;
  }
  get hasUndurableWork() {
    return this.view.recoveryStatus === "unsaved" || this.view.recoveryStatus === "checkpoint-only";
  }
  async start() {
    if (this.record) return this.record;
    this.ready ??= newJournal(this.initial, this.proof)
      .then((record) => {
        this.record = record;
        return record;
      })
      .catch((cause: unknown) => {
        this.ready = null;
        throw cause;
      });
    return this.ready;
  }
  detach() {
    this.closing = true;
    this.refreshedWriteCredential = undefined;
    this.publish({ ...emptyView(), message: "This browser’s sign-in changed." });
  }
  async read() {
    return this.view;
  }
  subscribe(listener: (view: View) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private publish(change: Partial<View>) {
    this.view = { ...this.view, ...change };
    for (const listener of this.listeners) listener(this.view);
  }
  private async verify() {
    if (this.closing || !(await validateProfile(this.proof))) {
      this.detach();
      throw new RecoveryFenceError();
    }
  }
  private getBranch(csrf: string) {
    if (!this.branch)
      this.branch = hostedPost<{ branchId: string }>(this.url + "/branch", csrf)
        .then(({ branchId }) => verifiedId(branchId))
        .catch((error: unknown) => {
          this.branch = null;
          throw error;
        });
    return this.branch;
  }
  private writeJournal(amend: (before: Journal) => Partial<Journal>) {
    const next = this.writes.then(() => this.commitJournal(amend));
    this.writes = next.catch(() => {});
    return next;
  }
  private async commitJournal(amend: (before: Journal) => Partial<Journal>) {
    if (this.closing) throw new RecoveryFenceError();
    const previous = await this.start();
    try {
      const stored = await checkpoint(
        { id: previous.id, holder: previous.holder, lease: previous.lease, proof: this.proof },
        previous.sequence,
        amend,
        previous.pristine ? previous : undefined,
      );
      if (this.closing) throw new RecoveryFenceError();
      this.record = stored;
      return stored;
    } catch (cause) {
      if (cause instanceof RecoveryFenceError) this.detach();
      throw cause;
    }
  }
  async create(name: string, previous?: Stamp, theme?: SuppliedTheme) {
    if (previous) requireCurrent(this.view, previous);
    if (!this.initial.csrf || !navigator.onLine)
      throw Error("Open the library online to create a model.");
    if (this.busy || this.pending || this.unsavedLocally || this.record?.copy)
      throw Error("Resolve the current save before opening another model.");
    this.busy = true;
    try {
      await this.verify();
      const payload: CreationPayload = {
        version: 1,
        name: name.trim(),
        ...(theme ? { theme } : {}),
      };
      if (this.creating && this.creating.payload.name !== payload.name)
        throw new HostedRequestError(
          "Retry the original model name to check whether it was saved.",
          true,
        );
      this.creating ??= await hostedEnvelope(payload);
      const result = await hostedPost<HostedReceipt>(
        "/api/models",
        this.initial.csrf,
        this.creating,
        this.creationUncertain,
      );
      const id = await verifiedCreation(result, this.creating);
      await this.verify();
      window.location.assign("/models/" + id);
    } catch (cause) {
      this.creationUncertain ||= cause instanceof HostedRequestError && cause.uncertain;
      if (!this.creationUncertain) this.creating = null;
      throw cause;
    } finally {
      this.busy = false;
    }
  }

  private async write(action: ModelAction, next: Model) {
    if (this.busy) throw Error("Wait for the current edit.");
    if (this.record?.copy)
      throw Error("This recovered copy is pending. Export it or continue in a local draft.");
    if (this.record?.copiedTo) throw Error("Open the saved copy to edit it.");

    if (
      action.kind !== "intent" &&
      (this.record?.actions.length ||
        this.unsavedLocally ||
        !navigator.onLine ||
        this.record?.localOnly)
    )
      throw Error("This history action needs the saved online revision.");
    this.busy = true;
    const localRevision = this.view.revision + 1;
    const stagedActions = [...this.volatile, action];
    this.publish({ phase: "saving", problem: null, message: "" });
    try {
      await this.verify();
      let saved;
      try {
        saved = await this.writeJournal((before) => {
          if (before.copy) throw new RecoveryFenceError();
          return {
            actions: before.localOnly ? [] : [...before.actions, ...stagedActions],
            working: next,
          };
        });
      } catch (cause) {
        if (cause instanceof RecoveryFenceError) throw cause;
        this.volatile = stagedActions;
        if (!this.closing)
          this.publish({
            model: next,
            revision: localRevision,
            phase: "ready",
            dirty: true,
            recoveryStatus: "unsaved",
            problem: "save",
            message:
              "The browser could not store this edit. Export an editable model before closing.",
          });
        return;
      }
      this.volatile = [];
      const csrf = this.writeCredential;
      this.publish({
        model: next,
        revision: localRevision,
        dirty: true,
        recoveryStatus: this.offlineReady ? "pending" : "checkpoint-only",
      });
      if (
        !csrf ||
        !navigator.onLine ||
        saved.localOnly ||
        saved.conflict ||
        this.reconciling ||
        saved.actions.length !== 1 ||
        saved.flight ||
        stagedActions.length !== 1
      ) {
        this.publish({ phase: "ready" });
        return;
      }
      const branchId = await this.getBranch(csrf);
      const envelope = await hostedEnvelope<SavePayload>({
        version: 1,
        baseRevision: saved.baseRevision,
        branchId,
        actions: [action],
      });
      const storedFlight = await this.writeJournal((before) => {
        if (before.flight) throw new RecoveryFenceError();
        return {
          flight: {
            envelope,
            count: 1,
            first: (before.acknowledged ?? 0) + 1,
          },
        };
      });
      this.pending = {
        flight: storedFlight.flight!,
        next,
        afterHash: await digestJson(next),
        uncertain: false,
      };
      await this.sendPending();
    } catch (cause) {
      if (!this.pending && !this.closing) this.publish({ phase: "ready" });
      throw cause;
    } finally {
      this.busy = false;
    }
  }
  private async sendPending() {
    const pending = this.pending,
      csrf = this.writeCredential;
    if (!pending || !csrf) return;
    const { flight } = pending;
    const { envelope } = flight;
    let received = false;
    try {
      await this.writeJournal((before) => {
        if (!sameFlight(before, flight)) throw new RecoveryFenceError();
        return {};
      });
      const saved = await hostedPost<HostedReceipt>(this.url, csrf, envelope, pending.uncertain);
      received = true;
      if (
        saved?.id !== this.initial.id ||
        saved.requestId !== envelope.requestId ||
        saved.revision !== envelope.payload.baseRevision + flight.count ||
        saved.afterHash !== pending.afterHash
      )
        throw new HostedRequestError(
          "Save result could not be confirmed. Retry the same request.",
          true,
        );
      await this.completeSave(
        flight,
        { kind: "saved", revision: saved.revision, model: pending.next },
        [{ action: envelope.payload.actions[0], before: this.record!.base, after: pending.next }],
      );
    } catch (cause) {
      if (cause instanceof RecoveryFenceError || this.closing) throw cause;
      const uncertain = received || !(cause instanceof HostedRequestError) || cause.uncertain;
      if (uncertain) pending.uncertain = true;
      else this.pending = null; // Keep the journal and its original envelope for reconciliation.
      this.publish({
        phase: "ready",
        problem: "save",
        dirty: true,
        fileRecovery: uncertain ? "save" : null,
        message: received
          ? "The save could not be settled locally. Retry the same request."
          : cause instanceof Error
            ? cause.message
            : "The edit could not be saved.",
      });
      throw cause;
    }
  }
  private async completeSave(
    flight: Flight,
    result: Parameters<typeof settleSaveFlight>[2],
    changes: readonly SaveChange[],
  ) {
    // A frozen request can be acknowledged after another editor instance
    // reopens it, but its former branch must not become this editor's Undo.
    const branch = await this.branch;
    const settled = await this.writeJournal((before) => settleSaveFlight(before, flight, result));
    if (result.kind === "saved" && branch === flight.envelope.payload.branchId) {
      changes.forEach(({ action, before, after }, index) => {
        if (action.kind === "intent") {
          const previous = this.undoHistory.at(-1)?.after ?? this.redoHistory.at(-1)?.before;
          this.undoHistory.push({
            label: describeIntent(before, action.intent),
            requestId: flight.envelope.requestId,
            ...(flight.count > 1 ? { sourceAction: index } : {}),
            ...historyRevision(before, after, previous),
          });
          this.redoHistory.length = 0;
          return;
        }
        const from = action.kind === "undo" ? this.undoHistory : this.redoHistory;
        const to = action.kind === "undo" ? this.redoHistory : this.undoHistory;
        const entry = from.at(-1);
        if (
          entry?.requestId === action.sourceReceipt &&
          entry.sourceAction === action.sourceAction
        ) {
          from.pop();
          to.push(entry);
        }
      });
    }
    if (this.pending?.flight.envelope.requestId === flight.envelope.requestId) this.pending = null;
    this.publish({
      model: this.unsavedLocally ? this.view.model : settled.working,
      revision: Math.max(this.view.revision, settled.baseRevision),
      dirty: this.unsavedLocally || !!settled.actions.length,
      phase: "ready",
      problem: null,
      recoveryStatus: this.unsavedLocally
        ? "unsaved"
        : settled.actions.length
          ? this.offlineReady
            ? "pending"
            : "checkpoint-only"
          : undefined,
      fileRecovery: null,
      message: "",
      undoLabel: this.undoHistory.at(-1)?.label ?? null,
      redoLabel: this.redoHistory.at(-1)?.label ?? null,
    });
    return settled;
  }

  get recoveryNotice(): RecoveryNotice | null {
    const current = this.record;
    if (!current) return null;
    if (current.copy)
      return {
        kind: "copy",
        detail: this.copyFault,
        name: current.copy.envelope.payload.model.name,
      };
    if (current.localOnly)
      return { kind: "local", detail: this.copyFault, name: current.working.name };
    if (current.conflict)
      return {
        kind: "conflict",
        detail: this.copyFault || this.recoveryFault,
        name: current.working.name,
      };
    if (this.reconciling) return { kind: "checking" };
    if (this.recoveryFault)
      return {
        kind: this.originalUnavailable ? "unavailable" : "retry",
        detail: this.recoveryFault,
      };
    if (current.copiedTo) return { kind: "copied", destination: current.copiedTo };
    return null;
  }

  async reconnect(retry = false) {
    const before = this.record;
    if (
      this.closing ||
      this.reconciling ||
      this.recoveringCopy ||
      this.busy ||
      this.pending ||
      this.unsavedLocally ||
      !before ||
      !navigator.onLine ||
      (!retry && (this.recoveryFault || this.copyFault))
    )
      return;
    if (before.copy) {
      await this.sendCopy(before.copy);
      return;
    }
    if (before.localOnly || before.conflict || !before.actions.length) return;
    this.reconciling = true;
    this.recoveryFault = "";
    this.originalUnavailable = false;
    this.publish({});
    try {
      const csrf = await recoveryCredential(this.proof);
      if (this.closing) return;
      // A cached shell bootstraps without a write token. Use its newly verified
      // credential for normal saves and history operations after reconnecting.
      this.refreshedWriteCredential = csrf;
      while (!this.closing && navigator.onLine && !this.unsavedLocally) {
        let current = this.record!;
        if (!current.actions.length || current.copy || current.localOnly || current.conflict) break;
        if (!current.flight) {
          const flight = await planPrefix(current, await this.getBranch(csrf));
          const original = current;
          current = await this.writeJournal((latest) => {
            if (
              latest.flight ||
              latest.copy ||
              latest.localOnly ||
              latest.conflict ||
              latest.baseRevision !== original.baseRevision ||
              canonicalJson(latest.actions.slice(0, flight.count)) !==
                canonicalJson(flight.envelope.payload.actions)
            )
              throw new RecoveryFenceError();
            return { flight };
          });
        }
        const flight = current.flight!;
        const changes = traceSaveActions(current.base, flight.envelope.payload.actions);
        const expected = changes.at(-1)!.after;
        const { id, holder, lease } = current;
        const result = await recoverPrefix(this.initial.id, csrf, flight, expected, () =>
          checkWriter({ id, holder, lease, proof: this.proof }, (opened) =>
            sameFlight(opened, flight),
          ),
        );
        const stored = await this.completeSave(
          flight,
          result.kind === "conflict"
            ? { kind: "conflict" }
            : { kind: "saved", revision: result.revision, model: expected },
          changes,
        );
        if (stored.conflict) break;
      }
    } catch (cause) {
      if (cause instanceof RecoveryFenceError) this.detach();
      else if (this.record?.flight)
        this.recoveryFault = "The save result is unconfirmed. Retry checks the same request.";
      else if (cause instanceof HostedRequestError && cause.status === 404 && !cause.uncertain) {
        this.originalUnavailable = true;
        this.recoveryFault = "The draft is still in this browser.";
      } else if (retry) {
        this.recoveryFault = "Could not reach the hosted model. The draft is still pending.";
      }
    } finally {
      this.reconciling = false;
      if (!this.closing) this.publish({});
    }
  }

  async makeCopy(name: string) {
    if (
      this.closing ||
      this.busy ||
      this.reconciling ||
      this.recoveringCopy ||
      this.unsavedLocally ||
      !this.record ||
      this.record.copy ||
      (!this.record.conflict && !this.record.localOnly)
    )
      throw Error("This drawing is not ready to copy.");
    this.busy = true;
    const before = this.record;
    try {
      const chosen = name.trim();
      if (!chosen || chosen.length > 140 || /[\u0000-\u001f\u007f]/u.test(chosen))
        throw Error("Enter a model name of up to 140 characters.");
      const copy = await planCopy(before, chosen);
      await this.writeJournal((current) => {
        if (
          current.sequence !== before.sequence ||
          current.copy ||
          (!current.conflict && !current.localOnly)
        )
          throw new RecoveryFenceError();
        return { copy };
      });
      this.copyFault = "";
      this.publish({});
    } finally {
      this.busy = false;
    }
    if (navigator.onLine) void this.reconnect();
  }

  private async sendCopy(copy: FrozenCopy) {
    this.recoveringCopy = true;
    this.copyFault = "";
    try {
      const csrf = await recoveryCredential(this.proof);
      const { id, holder, lease } = this.record!;
      await checkWriter(
        { id, holder, lease, proof: this.proof },
        (opened) =>
          opened.copy?.envelope.requestId === copy.envelope.requestId &&
          opened.copy.envelope.payloadHash === copy.envelope.payloadHash,
      );
      const response = await recoverCopy(csrf, copy);
      const stored = await this.writeJournal((current) => {
        const frozen = current.copy;
        const expected = copy.envelope.payload;
        if (
          !frozen ||
          frozen.envelope.requestId !== copy.envelope.requestId ||
          frozen.envelope.payloadHash !== copy.envelope.payloadHash ||
          frozen.afterHash !== copy.afterHash ||
          current.id !== expected.branchId ||
          current.sequence !== expected.copiedThrough + 1 ||
          canonicalJson({ ...current.working, name: expected.model.name }) !==
            canonicalJson(expected.model)
        )
          throw new RecoveryFenceError();
        if (response.kind !== "copied") return { copy: null };
        return {
          copy: null,
          copiedTo: response.id,
          actions: [],
          flight: null,
          conflict: false,
          localOnly: false,
          base: current.working,
        };
      });
      if (response.kind !== "copied") {
        this.copyFault =
          response.kind === "deleted"
            ? "The copy was deleted. The local drawing is still here; choose another name."
            : "That destination is unavailable. Choose a new copy.";
        if (!this.closing) this.publish({});
        return;
      }
      this.publish({ dirty: false, recoveryStatus: undefined, message: "", problem: null });
      // The user chooses whether to open the new model.
      if (!stored.copiedTo) throw new RecoveryFenceError();
    } catch (cause) {
      if (cause instanceof RecoveryFenceError) this.detach();
      else this.copyFault = "The copy result is unconfirmed. Retry checks the same request.";
    } finally {
      this.recoveringCopy = false;
      if (!this.closing) this.publish({});
    }
  }

  async independentDraft() {
    const record = this.record;
    if (this.closing || !record || this.unsavedLocally)
      throw Error("There is no durable draft to continue from.");
    return cloneLocalDraft(
      { id: record.id, holder: record.holder, lease: record.lease, proof: this.proof },
      record.copy?.envelope.requestId,
    );
  }

  async edit(stamp: Stamp, intent: EditIntent) {
    requireCurrent(this.view, stamp);
    const before = this.view.model!;
    const prepared = prepareDrawingEdit(before, intent);
    await this.write({ kind: "intent", intent: prepared.intent }, prepared.model);
  }
  private async restore(kind: "undo" | "redo") {
    const from = kind === "undo" ? this.undoHistory : this.redoHistory;
    const entry = from.at(-1);
    if (!entry) return;
    const model = kind === "undo" ? entry.before : entry.after;
    await this.write(
      {
        kind,
        model,
        sourceReceipt: entry.requestId,
        ...(entry.sourceAction === undefined ? {} : { sourceAction: entry.sourceAction }),
      },
      model,
    );
  }
  async undo() {
    await this.restore("undo");
  }
  async redo() {
    await this.restore("redo");
  }

  async exportPortable() {
    await this.verify();
    const model = this.record?.copy?.envelope.payload.model ?? this.view.model;
    if (!model) return;
    const file = new Blob([encodeModel(model)], { type: "application/yaml" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = (model.name.replace(/[^\p{L}\p{N}._ -]/gu, "_") || "Archie") + ".archie.yaml";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  readonly files: NonNullable<EditorPort["files"]> = {
    canSaveAs: false,
    open: async () => {
      if (this.busy || this.unsavedLocally)
        throw Error("Finish or export the unsaved work before leaving.");
      const hash = this.record?.localOnly ? "draft-" + this.record.id : this.initial.id;
      window.location.assign(navigator.onLine ? "/" : "/archie-offline/v1#" + hash);
    },
    save: async () => {
      if (this.busy) throw Error("Wait for the current edit.");
      if (!this.pending) {
        await this.reconnect(true);
        return;
      }
      this.busy = true;
      this.publish({ phase: "saving" });
      try {
        await this.sendPending();
      } finally {
        this.busy = false;
      }
    },
    retrySave: async () => this.files.save(),
    check: async () => this.files.save(),
  };
}
