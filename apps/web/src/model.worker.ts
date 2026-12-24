import { DeletionReviews } from "@archie/editor/deletion-review";
import { prepareDrawingEdit } from "@archie/editor/drawing-edit";
import { newModel } from "@archie/model/context";
import { EditHistory, describeIntent } from "@archie/model/history";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { validateModel } from "@archie/model/schema";
import { emptyView, requireCurrent } from "@archie/editor/authority";
import type { Request, Reply } from "./protocol";
let view = emptyView();
const review = new DeletionReviews(() => crypto.randomUUID());
// This worker has a single editor/message channel; the actor is not supplied by callers.
const actor = "browser-canvas";
// One history per activated model, in-memory only (ADR 0007); reset on every
// create/import so a fresh model starts with fresh histories.
let history = new EditHistory();
function labels() {
  return { undoLabel: history.undoLabel ?? null, redoLabel: history.redoLabel ?? null };
}
function record(label: string, model: NonNullable<typeof view.model>) {
  history.record(label, view.model!, model);
  view = { ...view, model, revision: view.revision + 1, dirty: true, ...labels() };
}
self.onmessage = ({ data }: { data: Request }) => {
  const { id, command } = data;
  try {
    if (command.kind === "create" || command.kind === "import" || command.kind === "restore") {
      // Reject a replacement if an edit landed after the UI checked what it
      // was about to leave. Never clear the current model or history on failure.
      if (command.previous) requireCurrent(view, command.previous);
      const model =
        command.kind === "create"
          ? newModel(command.name, command.theme)
          : command.kind === "import"
            ? decodeModel(command.bytes)
            : validateModel(command.model);
      history = new EditHistory();
      view = {
        ...emptyView(),
        model,
        session: crypto.randomUUID(),
        dirty: command.kind !== "restore",
        ...labels(),
      };
    } else if (command.kind === "inspect-import") {
      decodeModel(command.bytes);
    } else if (command.kind === "edit") {
      requireCurrent(view, command.stamp);
      const before = view.model!;
      const { model } = prepareDrawingEdit(before, command.intent);
      record(describeIntent(before, command.intent), model);
    } else if (command.kind === "deletion:activate") {
      review.activate(view, actor, command.session, command.diagram);
    } else if (command.kind === "deletion:preview") {
      const deletion = review.preview(view, actor, command.stamp, command.diagram, command.element);
      self.postMessage({ id, view, deletion } satisfies Reply);
      return;
    } else if (command.kind === "deletion:cancel") {
      review.cancel(actor, command.token);
    } else if (command.kind === "deletion:confirm") {
      const { model, impact } = review.confirm(view, actor, command.token);
      record("Delete " + impact.target.label + " from model", model);
    } else if (command.kind === "undo") {
      if (!view.model) throw Error("No model is open.");
      const entry = history.undo();
      if (!entry) return void self.postMessage({ id, view } satisfies Reply);
      view = {
        ...view,
        model: entry.before,
        revision: view.revision + 1,
        dirty: true,
        ...labels(),
      };
    } else if (command.kind === "redo") {
      if (!view.model) throw Error("No model is open.");
      const entry = history.redo();
      if (!entry) return void self.postMessage({ id, view } satisfies Reply);
      view = {
        ...view,
        model: entry.after,
        revision: view.revision + 1,
        dirty: true,
        ...labels(),
      };
    } else if (command.kind === "export") {
      // Browser save (archie #73): encode the active model as portable YAML;
      // the client publishes it through the File System Access API. The view
      // is untouched — the client owns the dirty flag after a successful write.
      if (!view.model) throw Error("No model is open.");
      self.postMessage({
        id,
        view,
        export: { bytes: encodeModel(view.model), name: view.model.name },
      } satisfies Reply);
      return;
    }
    self.postMessage({ id, view } satisfies Reply);
  } catch (e) {
    self.postMessage({
      id,
      view,
      error: e instanceof Error ? e.message : String(e),
    } satisfies Reply);
  }
};
