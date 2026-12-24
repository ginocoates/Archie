import { DeletionReviews } from "@archie/editor/deletion-review";
import { randomUUID } from "node:crypto";
import { dirname, basename, join } from "node:path";
import { realpath } from "node:fs/promises";
import { prepareDrawingEdit } from "@archie/editor/drawing-edit";
import { newModel, type Model } from "@archie/model/context";
import { EditHistory, describeIntent } from "@archie/model/history";
import { encodeModel, decodeModel } from "@archie/model/portable";
import {
  emptyView,
  requireCurrent,
  type DesktopFileOperation,
  type DesktopFileOutcome,
  type DesktopFileResult,
  type Stamp,
  type EditIntent,
  type View,
} from "@archie/editor/authority";
import type { LibraryStore } from "./library";
import {
  FileSessionOwnership,
  type FileRequest,
  type FilePublicationOwner,
} from "./file-session-ownership";
import {
  publish,
  readBound,
  reconcile,
  inspect,
  SaveCancelled,
  filePathKey,
  adoptBound,
  sameFile,
  ChangedBoundFile,
  UncertainSave,
  type Fingerprint,
  type SaveRequest,
} from "./files";

type Binding = { path: string; fingerprint: Fingerprint };
type Candidate = { model: Model; binding: Binding | null };
class ChangedOpenCandidate extends Error {
  constructor() {
    super("The file changed before opening. Choose it again.");
  }
}
async function checkOpenBinding(binding: Binding) {
  const now = await inspect(binding.path).catch(() => null);
  if (
    !now ||
    now.identity !== binding.fingerprint.identity ||
    now.digest !== binding.fingerprint.digest
  )
    throw new ChangedOpenCandidate();
}

type SaveOperation = Exclude<DesktopFileOperation, "close">;
type Publication = {
  operation: SaveOperation;
  session: string;
  owner: FilePublicationOwner;
  revision: number;
  name: string;
  registers: boolean;
};
type PendingSave = {
  publication: Publication;
  failure: UncertainSave;
  previous: PendingSave | null;
};
export const AUTOSAVE_DELAY_MS = 1000;
function failedSaveMessage(error: unknown) {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "EACCES" || code === "EPERM" || code === "EROFS")
    return "This location is not writable. Your changes are still open.";
  if (code === "ENOSPC") return "This disk is full. Your changes are still open.";
  return error instanceof Error ? error.message : String(error);
}
const defaultTimer = {
  after(ms: number, fn: () => void) {
    const handle = setTimeout(fn, ms);
    return () => clearTimeout(handle);
  },
};
interface DesktopPorts {
  locks: string;
  chooseOpen(): Promise<string | null>;
  chooseSave(name: string): Promise<string | null>;
  discardForReload?(name: string): Promise<boolean>;
  watchBound?(path: string, changed: () => void): () => void;
  decision(name: string, allowSave: boolean): Promise<"save" | "discard" | "return">;
  updated(view: View): void;
  openingChanged?(active: boolean): void;
  write?: typeof publish;
  read?: typeof readBound;
  timer?: { after(ms: number, fn: () => void): () => void };
  library?: Pick<LibraryStore, "remember">;
}
export class DesktopSession {
  private view = emptyView();
  private readonly ownership = new FileSessionOwnership();
  private binding: Binding | null = null;
  private stopWatching: (() => void) | undefined;
  private watchGeneration = 0;
  private diskCheckQueued = false;
  private checkingDisk = false;
  private active: Promise<DesktopFileResult | null> | null = null;
  private pending: PendingSave | null = null;
  private autosave: (() => void) | null = null;
  private suspended = false;
  private openPickers = 0;
  private opening: FileRequest | null = null;
  // One undo history per activated model, in-memory only (ADR 0007); reset on
  // every activate so a fresh or reopened model starts with fresh histories.
  private history = new EditHistory();
  private readonly deletionReviews = new DeletionReviews(() => randomUUID());
  constructor(private ports: DesktopPorts) {}
  read() {
    return structuredClone(this.view);
  }
  private historyLabels() {
    return { undoLabel: this.history.undoLabel ?? null, redoLabel: this.history.redoLabel ?? null };
  }
  private update(change: Partial<View>) {
    if (!this.ownership.alive) return;
    this.view = { ...this.view, ...change };
    this.ports.updated(this.read());
  }
  edit(stamp: Stamp, intent: EditIntent) {
    requireCurrent(this.view, stamp);
    if (this.openPickers) throw Error("Finish opening the drawing before editing.");
    const before = this.view.model!;
    const { model } = prepareDrawingEdit(before, intent);
    this.recordEdit(describeIntent(before, intent), before, model);
  }
  editAgentBatch<T>(
    stamp: Stamp,
    label: string,
    plan: (stage: (intent: EditIntent) => Model) => T,
  ): T {
    requireCurrent(this.view, stamp);
    if (this.openPickers) throw Error("Finish opening the drawing before editing.");
    const before = this.view.model!;
    let model = before;
    const result = plan((intent) => (model = prepareDrawingEdit(model, intent).model));
    // Validate every operation before publishing the combined edit.
    this.recordEdit(label, before, model);
    return result;
  }
  activateDeletionScope(actor: string, session: string, diagram: string) {
    this.deletionReviews.activate(this.view, actor, session, diagram);
  }
  previewDeletion(actor: string, stamp: Stamp, diagram: string, element: string) {
    if (this.openPickers) throw Error("Finish opening the drawing before reviewing deletion.");
    return this.deletionReviews.preview(this.view, actor, stamp, diagram, element);
  }
  cancelDeletion(actor: string, token: string) {
    this.deletionReviews.cancel(actor, token);
  }
  releaseDeletionScope(actor: string) {
    this.deletionReviews.release(actor);
  }
  confirmDeletion(actor: string, token: string) {
    if (this.openPickers) throw Error("Finish opening the drawing before editing.");
    const before = this.view.model!;
    const { model, impact } = this.deletionReviews.confirm(this.view, actor, token);
    this.recordEdit("Delete " + impact.target.label + " from model", before, model);
  }
  private recordEdit(label: string, before: Model, model: Model) {
    this.history.record(label, before, model);
    this.update({
      model,
      revision: this.view.revision + 1,
      dirty: true,
      ...this.historyLabels(),
    });
    this.cancelAutosave();
    this.resumeAutosave();
  }
  /** Step the active model's history back one entry. No-op when nothing is undoable. */
  undo() {
    if (!this.view.model) throw Error("No model is open.");
    if (this.view.switching) throw Error("The model is switching.");
    const entry = this.history.undo();
    if (!entry) return;
    this.update({
      model: entry.before,
      revision: this.view.revision + 1,
      dirty: true,
      ...this.historyLabels(),
    });
    this.cancelAutosave();
    this.resumeAutosave();
  }
  /** Step the active model's history forward one entry. No-op when nothing is redoable. */
  redo() {
    if (!this.view.model) throw Error("No model is open.");
    if (this.view.switching) throw Error("The model is switching.");
    const entry = this.history.redo();
    if (!entry) return;
    this.update({
      model: entry.after,
      revision: this.view.revision + 1,
      dirty: true,
      ...this.historyLabels(),
    });
    this.cancelAutosave();
    this.resumeAutosave();
  }
  private cancelAutosave() {
    this.autosave?.();
    this.autosave = null;
  }
  private canAutosave() {
    return (
      this.ownership.alive &&
      !!this.binding &&
      this.view.dirty &&
      this.view.phase === "ready" &&
      !this.suspended &&
      !this.pending &&
      !this.active &&
      !this.openPickers &&
      !this.opening?.isCurrent() &&
      !this.view.switching
    );
  }
  private resumeAutosave() {
    this.inspectPendingChange();
    if (this.autosave || !this.canAutosave()) return;
    const { session, revision } = this.view;
    const stillObserving = this.ownership.observation();
    const binding = this.binding;
    const cancel = (this.ports.timer ?? defaultTimer).after(AUTOSAVE_DELAY_MS, () => {
      if (this.autosave !== cancel) return;
      this.autosave = null;
      if (
        !stillObserving() ||
        this.view.session !== session ||
        this.view.revision !== revision ||
        this.binding !== binding ||
        !this.canAutosave()
      )
        return;
      void this.startSave(false, "autosave");
    });
    this.autosave = cancel;
  }
  private watchBinding(binding: Binding | null) {
    const changedTarget = this.binding?.path !== binding?.path;
    this.binding = binding;
    if (changedTarget) {
      this.stopWatching?.();
      this.stopWatching = undefined;
      this.diskCheckQueued = false;
      const watch = ++this.watchGeneration;
      if (binding && this.ports.watchBound) {
        try {
          this.stopWatching = this.ports.watchBound(binding.path, () => {
            if (watch !== this.watchGeneration) return;
            this.diskCheckQueued = true;
            this.inspectPendingChange();
          });
        } catch {
          // Locked publication preflight is still the authority on a missed change.
        }
      }
    }
  }
  dispose() {
    this.ownership.dispose();
    if (this.opening) {
      this.opening = null;
      this.ports.openingChanged?.(false);
    }
    this.watchBinding(null);
    this.cancelAutosave();
    this.suspended = true;
  }
  private inspectPendingChange() {
    const binding = this.binding;
    if (
      !this.ownership.alive ||
      !binding ||
      this.view.fileConflict ||
      !this.diskCheckQueued ||
      this.checkingDisk ||
      this.active ||
      this.view.switching ||
      this.pending ||
      this.openPickers ||
      this.opening !== null ||
      this.view.phase !== "ready"
    )
      return;
    this.diskCheckQueued = false;
    this.checkingDisk = true;
    const stillObserving = this.ownership.observation();
    const changed = (message?: string) => {
      if (this.binding === binding && stillObserving() && !this.active && !this.pending)
        this.reportConflict(message);
      else if (this.binding?.path === binding.path) this.diskCheckQueued = true;
    };
    void inspect(binding.path)
      .then(
        (found) => {
          if (!sameFile(found, binding.fingerprint)) changed();
        },
        () => changed("Could not verify the file on disk. Autosave is paused."),
      )
      .finally(() => {
        this.checkingDisk = false;
        this.inspectPendingChange();
      });
  }
  private reportConflict(
    message = "The model file changed on disk. Autosave is paused. Your drawing is still open.",
    fileResult?: DesktopFileResult,
  ) {
    this.suspended = true;
    this.cancelAutosave();
    if (this.view.fileConflict && this.view.message === message && !fileResult) return;
    this.update({
      phase: "ready",
      fileConflict: true,
      fileRecovery: null,
      problem: "save",
      message,
      ...(fileResult ? { fileResult } : {}),
    });
  }
  private activate(candidate: Candidate) {
    this.watchBinding(candidate.binding);
    if (this.ports.watchBound && candidate.binding) this.diskCheckQueued = true;
    this.pending = null;
    this.suspended = false;
    this.ownership.fence();
    // A fresh model means a fresh history (ADR 0007): model-scoped and reopen-fresh.
    this.history = new EditHistory();
    this.update({
      ...emptyView(),
      switching: this.view.switching,
      fileConflict: false,
      fileResult: null,
      fileRecovery: null,
      session: randomUUID(),
      model: candidate.model,
      path: this.binding?.path ?? null,
      dirty: !this.binding,
    });
  }
  private remember(path: string, name: string) {
    this.ports.library?.remember(path, name).catch((e) => {
      console.error("Could not record the model in the local library.", e);
    });
  }
  createInitialFromAgent(name: string, permitted: () => boolean) {
    const empty = () =>
      this.ownership.alive &&
      !this.view.model &&
      !this.view.session &&
      !this.view.switching &&
      !this.pending &&
      !this.active &&
      !this.openPickers &&
      this.opening === null;
    if (!empty()) return false;
    const model = newModel(name);
    if (!empty() || !permitted()) return false;
    this.ownership.beginRequest();
    this.activate({ model, binding: null });
    return true;
  }
  async create(name: string, theme?: Parameters<typeof newModel>[1]) {
    if (!this.ownership.alive || this.view.switching || this.pending) return false;
    const model = newModel(name, theme);
    return this.transition(this.ownership.beginRequest(), () =>
      this.activate({ model, binding: null }),
    );
  }
  async open(osPath?: string, fromLibrary = false) {
    if (!this.ownership.alive) return false;
    if (this.view.switching) {
      if (fromLibrary) throw Error("The model is switching. Try again in a moment.");
      return false;
    }
    if (this.pending) return false;
    const token = this.ownership.beginRequest();
    const start = this.view;
    const current = () =>
      token.isCurrent() &&
      this.view.session === start.session &&
      this.view.revision === start.revision;
    this.opening = token;
    this.ports.openingChanged?.(true);
    this.cancelAutosave();
    let path = osPath;
    try {
      if (path === undefined) {
        this.openPickers++;
        try {
          path = (await this.ports.chooseOpen()) ?? undefined;
        } finally {
          this.openPickers--;
        }
      }
      if (!path || !current()) return false;
      const canonical = join(await realpath(dirname(path)), basename(path));
      if (!current()) return false;
      const candidate = await (this.ports.read ?? readBound)(canonical);
      if (!current()) return false;
      let model: Model;
      try {
        model = decodeModel(candidate.bytes);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw Error("Could not read Archie drawing " + path + ". " + reason);
      }
      const binding = { path: canonical, fingerprint: candidate.fingerprint };
      const opened = await this.transition(token, () => this.activate({ model, binding }), binding);
      if (opened && this.ownership.alive) this.remember(canonical, model.name);
      return opened;
    } catch (error) {
      if (!current()) return false;
      const code = (error as NodeJS.ErrnoException)?.code;
      let message = error instanceof Error ? error.message : String(error);
      if (path && (code === "ENOENT" || code === "ENOTDIR")) message = "File not found: " + path;
      else if (path && !message.includes(path)) message = path + ": " + message;
      this.update({ problem: "open", message: "Could not open file. " + message });
      if (fromLibrary) throw Error(message);
      return false;
    } finally {
      if (this.opening === token) {
        this.opening = null;
        this.ports.openingChanged?.(false);
      }
      this.resumeAutosave();
    }
  }
  async loadDisk() {
    const binding = this.binding;
    if (
      !this.ownership.alive ||
      !binding ||
      !this.view.model ||
      !this.view.fileConflict ||
      this.view.switching ||
      this.pending ||
      this.active ||
      this.opening !== null
    )
      return false;
    const token = this.ownership.beginRequest();
    this.ownership.fence();
    this.cancelAutosave();
    this.update({ switching: true });
    const stillCurrent = () => token.isCurrent() && binding === this.binding;
    try {
      const candidate = await readBound(binding.path);
      if (!stillCurrent()) return false;
      decodeModel(candidate.bytes);
      if (this.view.dirty && !(await this.ports.discardForReload?.(this.view.model.name)))
        return false;
      if (!stillCurrent()) return false;
      const adopted = await adoptBound(
        binding.path,
        this.ports.locks,
        candidate.fingerprint,
        (bytes, fingerprint) => {
          if (!stillCurrent()) return false;
          const model = decodeModel(bytes);
          this.activate({ model, binding: { path: binding.path, fingerprint } });
          this.remember(binding.path, model.name);
          return true;
        },
      );
      return adopted;
    } catch (error) {
      if (stillCurrent())
        this.reportConflict(
          "Could not load the disk version. " +
            (error instanceof Error ? error.message : String(error)) +
            " Your drawing is still open.",
        );
      return false;
    } finally {
      if (token.isCurrent()) {
        this.update({ switching: false });
        this.resumeAutosave();
      }
    }
  }
  async close(onApproved: () => void) {
    if (!this.ownership.alive || this.view.switching) return false;
    if (this.pending) {
      this.update({
        message:
          this.pending.failure.message + " Check the save result or use Save As before closing.",
        fileResult: this.fileResult("close", "unresolved", this.view),
      });
      return false;
    }
    return this.transition(
      this.ownership.beginRequest(),
      () => {
        onApproved();
        this.suspended = true;
      },
      undefined,
      true,
    );
  }
  private async transition(
    token: FileRequest,
    commit: () => void,
    binding?: Binding,
    closing = false,
  ) {
    this.cancelAutosave();
    this.ownership.fence();
    this.update({ switching: true });
    try {
      if (this.active) await this.active;
      if (!token.isCurrent()) return false;
      const stamp = this.view;
      const closeOutcome = (outcome: DesktopFileOutcome, savedRevision?: number) => {
        if (closing)
          this.update({
            fileResult: this.fileResult("close", outcome, stamp, this.view.path, savedRevision),
          });
      };
      if (this.pending) {
        closeOutcome("unresolved");
        return false;
      }
      let result: DesktopFileOutcome = "closed";
      let savedRevision: number | undefined;
      if (this.view.dirty) {
        const allowSave = !this.view.fileConflict;
        const decision = await this.ports.decision(this.view.model!.name, allowSave);
        if (!token.isCurrent()) return false;
        if (decision === "return" || (decision === "save" && !allowSave)) {
          closeOutcome("returned");
          return false;
        }
        if (decision === "save") {
          const beforeWrite = binding ? () => checkOpenBinding(binding) : undefined;
          await beforeWrite?.();
          if (!token.isCurrent()) return false;
          const receipt = await this.startSave(false, this.saveOperation(), beforeWrite);
          if (!token.isCurrent()) return false;
          if (receipt?.outcome !== "saved" || this.view.dirty) {
            const attempted = receipt?.outcome;
            closeOutcome(
              attempted === "cancelled" || attempted === "unresolved" || attempted === "conflict"
                ? attempted
                : "failed",
            );
            return false;
          }
          result = "saved";
          savedRevision = receipt.savedRevision;
        } else result = "discarded";
      }
      if (binding) await checkOpenBinding(binding);
      if (!token.isCurrent() || this.pending) return false;
      closeOutcome(result, savedRevision);
      commit();
      return true;
    } finally {
      if (token.isCurrent()) {
        this.update({ switching: false });
        this.resumeAutosave();
      }
    }
  }
  private fileResult(
    operation: DesktopFileOperation,
    outcome: DesktopFileOutcome,
    stamp: Stamp,
    path = this.view.path,
    savedRevision?: number,
  ): DesktopFileResult {
    return {
      operation,
      outcome,
      session: stamp.session,
      revision: stamp.revision,
      path,
      ...(savedRevision === undefined ? {} : { savedRevision }),
    };
  }
  private saveOperation(): SaveOperation {
    return this.view.fileRecovery === "save" ? "retry" : "save";
  }
  save(another = false, retry = false) {
    if (
      !this.ownership.alive ||
      this.view.switching ||
      this.active ||
      this.openPickers > 0 ||
      this.opening?.isCurrent() ||
      this.view.phase === "checking" ||
      !this.view.model ||
      (retry && (another || this.view.fileRecovery !== "save" || this.view.fileConflict)) ||
      (this.pending && !another)
    )
      // Busy refusal: a prompt or writer owns the session. The refusal changes
      // no state, so the existing transition stays valid (plan R5, Task 2).
      return Promise.resolve(false);
    return this.startSave(
      another,
      another ? "save-as" : retry ? "retry" : this.saveOperation(),
    ).then((receipt) => receipt?.outcome === "saved");
  }
  private startSave(
    another: boolean,
    operation: SaveOperation = this.saveOperation(),
    beforeWrite?: () => Promise<void>,
  ) {
    if (this.view.fileConflict && !another) return Promise.resolve(null);
    this.cancelAutosave();
    const changesTarget = another && !!this.binding;
    if (changesTarget) {
      this.ownership.beginRequest();
      this.ownership.fence();
      this.update({ switching: true });
    }
    const pendingWrite = this.write(another, operation, beforeWrite).finally(() => {
      this.active = null;
      if (changesTarget) this.update({ switching: false });
      this.resumeAutosave();
    });
    this.active = pendingWrite;
    return pendingWrite;
  }
  private confirm(publication: Publication, path: string, fingerprint: Fingerprint) {
    if (!publication.owner.canReport(this.view)) return null;
    // A switch waits for a write that already installed its bytes. Once verified,
    // that write owns its physical result even if a close prompt started meanwhile.
    this.watchBinding({ path, fingerprint });
    if (this.ports.watchBound) this.diskCheckQueued = true;
    this.pending = null;
    this.suspended = false;
    if (publication.registers) this.remember(path, publication.name);
    const fileResult = this.fileResult(
      publication.operation,
      "saved",
      publication,
      path,
      publication.revision,
    );
    this.update({
      phase: "ready",
      fileConflict: false,
      fileRecovery: null,
      fileResult,
      path,
      dirty: this.view.revision !== publication.revision,
      problem: null,
      message: "",
    });
    return fileResult;
  }
  private async write(
    another: boolean,
    operation: SaveOperation,
    beforeWrite?: () => Promise<void>,
  ): Promise<DesktopFileResult | null> {
    const { model, revision, session, message, problem } = this.view;
    if (!model) return null;
    const baseline = another ? null : this.binding;
    const publication: Publication = {
      operation,
      session,
      revision,
      owner: this.ownership.publication(this.view),
      name: model.name,
      registers: !baseline,
    };
    const current = () => publication.owner.canInstall(this.view);
    const previous = this.pending;
    this.update({ phase: "saving" });
    let path = baseline?.path ?? null;
    try {
      const chosen = baseline?.path ?? (await this.ports.chooseSave(model.name));
      if (!chosen || !current()) throw new SaveCancelled();
      const target = join(await realpath(dirname(chosen)), basename(chosen));
      path = target;
      if (
        another &&
        this.view.fileConflict &&
        this.binding &&
        filePathKey(target) === filePathKey(this.binding.path)
      )
        throw Error("Choose a different file to preserve the version on disk.");
      for (let pending = previous; pending; pending = pending.previous) {
        if (filePathKey(target) === filePathKey(pending.failure.target))
          throw Error("Choose a different file while the original save is unresolved.");
      }
      await beforeWrite?.();
      if (!current()) throw new SaveCancelled();
      const request: SaveRequest = {
        target,
        bytes: encodeModel(model),
        baseline: baseline?.fingerprint ?? null,
        locks: this.ports.locks,
        current,
        onCommit: () => {},
        beforeInstall: beforeWrite,
      };
      const fingerprint = await (this.ports.write ?? publish)(request);
      return this.confirm(publication, target, fingerprint);
    } catch (error) {
      if (!publication.owner.canReport(this.view)) return null;
      if (error instanceof ChangedOpenCandidate) {
        this.update({ phase: previous ? "unresolved" : "ready" });
        throw error;
      }
      if (error instanceof ChangedBoundFile && baseline) {
        const receipt = this.fileResult(operation, "conflict", publication, path);
        this.reportConflict(undefined, receipt);
        return receipt;
      }
      if (error instanceof UncertainSave) {
        this.pending = { publication, failure: error, previous };
        return this.resolvePending();
      }
      const phase = previous ? "unresolved" : "ready";
      if (error instanceof SaveCancelled) {
        const fileResult = this.fileResult(operation, "cancelled", publication, path);
        this.update({ phase, problem, message, fileResult });
        return fileResult;
      }
      this.suspended = true;
      const fileResult = this.fileResult(operation, "failed", publication, path);
      this.update({
        phase,
        problem: "save",
        fileRecovery: operation === "save-as" ? "save-as" : "save",
        fileResult,
        message: failedSaveMessage(error),
      });
      return fileResult;
    }
  }
  async check() {
    if (
      !this.ownership.alive ||
      this.active ||
      this.view.switching ||
      !this.pending ||
      this.view.phase === "checking"
    )
      return false;
    try {
      return (await this.resolvePending())?.outcome === "saved";
    } finally {
      this.resumeAutosave();
    }
  }
  private async resolvePending() {
    const pending = this.pending;
    if (!pending) return null;
    const { failure, publication } = pending;
    this.update({ phase: "checking" });
    let fingerprint: Fingerprint;
    try {
      fingerprint = await reconcile(failure);
    } catch {
      const original = await inspect(failure.target).catch(() => undefined);
      const staged = await inspect(failure.stage).catch(() => undefined);
      const unchanged =
        original !== undefined &&
        (failure.prior
          ? original?.identity === failure.prior.identity &&
            original.digest === failure.prior.digest
          : original === null);
      if (!publication.owner.canReport(this.view) || this.pending !== pending) return null;
      const notInstalled =
        unchanged &&
        staged?.identity === failure.installed.identity &&
        staged.digest === failure.installed.digest;
      if (notInstalled) {
        this.pending = pending.previous;
        this.suspended = true;
      }
      const fileResult = this.fileResult(
        publication.operation,
        this.pending === pending ? "unresolved" : "failed",
        publication,
        failure.target,
      );
      this.update({
        phase: this.pending ? "unresolved" : "ready",
        fileRecovery: this.pending
          ? null
          : publication.operation === "save-as"
            ? "save-as"
            : "save",
        fileResult,
        dirty: true,
        problem: "save",
        message:
          this.pending?.failure.message ??
          "The save did not replace the file. Your edits are still open.",
      });
      return fileResult;
    }
    return this.confirm(publication, failure.target, fingerprint);
  }
}
