import { downloadInBrowser, publishInBrowser } from "@archie/editor/export-publish";
import {
  emptyView,
  SavePickerCancelled,
  type Stamp,
  type View,
  type EditorPort,
  type EditIntent,
} from "@archie/editor/authority";
import type { Request, Reply, Command } from "./protocol";
import { MAX_BYTES } from "@archie/model/portable";
import { listDocuments, loadDocument, type BrowserDocument } from "./browser-documents";
import { BrowserRecovery, browserModelParameter } from "./browser-recovery";
import { chooseLocalFile, type LocalFileHandle } from "./local-file-picker";

// The File System Access API surface the browser save uses (Chrome/Edge).
// Typed structurally so the build does not depend on lib.dom's experimental
// declarations.
type SaveFilePicker = {
  showSaveFilePicker(options?: { suggestedName?: string }): Promise<LocalFileHandle>;
};
const savePicker = (): SaveFilePicker | null => {
  const w = window as unknown as { showSaveFilePicker?: SaveFilePicker["showSaveFilePicker"] };
  return typeof w.showSaveFilePicker === "function" ? (w as SaveFilePicker) : null;
};

// These commands can change unsaved model data before the worker sends a view.
const modelMutation = (command: Command) =>
  command.kind === "edit" ||
  command.kind === "undo" ||
  command.kind === "redo" ||
  command.kind === "deletion:confirm" ||
  command.kind === "create" ||
  command.kind === "import";

export class BrowserAuthority implements EditorPort {
  readonly confirmNewModel = true;
  private sequence = 0;
  private closed = false;
  private inFlightMutations = 0;
  private listeners = new Set<(v: View) => void>();
  private pending = new Map<
    number,
    {
      resolve: (reply: Reply) => void;
      reject: (err: Error) => void;
      restored?: BrowserDocument;
      mutation: boolean;
    }
  >();
  private latest = emptyView();
  private saving = false;
  private activating = false;
  private saved: (Stamp & { name: string; handle?: LocalFileHandle }) | null = null;

  private readonly recovery?: BrowserRecovery;
  readonly browserModels?: EditorPort["browserModels"];
  readonly exportPortable?: () => Promise<void>;

  constructor(
    private worker: Worker,
    localRecovery = false,
  ) {
    if (localRecovery) {
      this.recovery = new BrowserRecovery(() => this.publish());
      this.browserModels = {
        list: listDocuments,
        candidate: (id, name) => ({
          name,
          validate: async () => {
            await this.getBrowserDocument(id);
          },
          open: async (previous) => {
            const stored = await this.getBrowserDocument(id);
            await this.activate({ kind: "restore", model: stored.model, previous }, stored);
          },
        }),
        retry: () => {
          this.recovery?.save(this.latest);
          this.publish();
        },
      };
      this.exportPortable = () => this.downloadYaml();
    }
    worker.onmessage = ({ data }: { data: Reply }) => {
      const call = this.pending.get(data.id);
      if (!call) return;
      this.pending.delete(data.id);
      if (data.error) {
        if (call.mutation) this.finishMutation();
        call.reject(Error(data.error));
        return;
      }
      const previous = this.latest;
      this.latest = data.view;
      this.recovery?.accepted(this.latest, previous, call.restored);
      // A handle belongs to the model session that acquired it, never to
      // whichever model happens to be active the next time Save is pressed.
      if (this.saved && this.saved.session !== data.view.session) this.saved = null;
      if (call.mutation) this.finishMutation();
      else this.publish();
      call.resolve(data);
    };
    worker.onerror = () => this.fail("The model worker stopped.");
  }
  private view(): View {
    const saved = this.saved?.session === this.latest.session ? this.saved : null;
    const browserSave = this.recovery?.status;
    return {
      ...this.latest,
      path: saved?.name ?? this.latest.path,
      dirty: this.latest.dirty && saved?.revision !== this.latest.revision,
      phase: this.saving ? "saving" : this.latest.phase,
      ...(browserSave && { browserSave }),
    };
  }
  get unloadProtected() {
    const view = this.view();
    return (
      this.inFlightMutations > 0 ||
      Boolean(view.model && view.dirty && view.browserSave?.state !== "saved")
    );
  }

  private finishMutation() {
    this.inFlightMutations--;
    this.publish();
  }

  private publish() {
    const view = this.view();
    for (const listener of this.listeners) listener(view);
  }
  private fail(message: string) {
    for (const call of this.pending.values()) call.reject(Error(message));
    this.pending.clear();
    this.inFlightMutations = 0;
    this.publish();
  }
  close() {
    this.closed = true;
    this.recovery?.close();
    this.worker.terminate();
    this.fail("Editor closed.");
    this.listeners.clear();
  }
  private send(command: Command, restored?: BrowserDocument) {
    if (this.closed) return Promise.reject(Error("Editor closed."));
    const id = ++this.sequence;
    const mutation = Boolean(this.recovery) && modelMutation(command);
    return new Promise<Reply>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, restored, mutation });
      try {
        if (mutation) {
          // Set the unload fence synchronously. The editor may still be clean
          // until the worker accepts this edit and starts the checkpoint.
          this.inFlightMutations++;
          this.publish();
        }
        this.worker.postMessage({ id, command } satisfies Request);
      } catch (error) {
        this.pending.delete(id);
        if (mutation) this.finishMutation();
        reject(error);
      }
    });
  }
  async read() {
    await this.send({ kind: "read" });
    return this.view();
  }
  subscribe(listener: (v: View) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private async activate(
    command: Extract<Command, { kind: "create" | "import" | "restore" }>,
    restored?: BrowserDocument,
  ) {
    if (this.saving || this.activating)
      throw Error("Wait for the current file operation to finish.");
    this.activating = true;
    try {
      return await this.send(command, restored);
    } finally {
      this.activating = false;
    }
  }
  async restoreBrowserModel() {
    if (!this.recovery) return;
    const requested = new URL(window.location.href).searchParams.get(browserModelParameter);
    try {
      const document = await loadDocument(requested ?? undefined);
      if (!document && requested !== null)
        throw Error(
          "This browser doesn't have that saved model. Open another browser model or a YAML file.",
        );
      if (document) await this.activate({ kind: "restore", model: document.model }, document);
    } catch (error) {
      const message =
        error instanceof Error && error.message.startsWith("This browser doesn't")
          ? error.message
          : "Could not restore a browser model. You can still open or export YAML files.";
      this.recovery.failToRestore(message);
    }
  }

  private async getBrowserDocument(id: string) {
    const document = await loadDocument(id);
    if (!document) throw Error("This browser no longer has that model.");
    return document;
  }

  private async downloadYaml() {
    const reply = await this.send({ kind: "export", another: true });
    if (!("export" in reply)) throw Error("Could not export an editable model.");
    const filename = reply.export.name
      .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/gu, "-")
      .trim()
      .slice(0, 78);
    const url = URL.createObjectURL(new Blob([reply.export.bytes], { type: "application/yaml" }));
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = (filename || "Archie model") + ".yaml";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  readonly exportDiagram = publishInBrowser;
  readonly exportModelPdf = downloadInBrowser;

  async create(
    name: string,
    previous?: Stamp,
    theme?: Extract<Command, { kind: "create" }>["theme"],
  ) {
    await this.activate({ kind: "create", name, previous, theme });
  }
  async edit(stamp: Stamp, intent: EditIntent) {
    await this.send({ kind: "edit", stamp, intent });
  }
  readonly deletion: NonNullable<EditorPort["deletion"]> = {
    activate: async (session, diagram) => {
      await this.send({ kind: "deletion:activate", session, diagram });
    },
    preview: async (stamp, diagram, element) => {
      const reply = await this.send({ kind: "deletion:preview", stamp, diagram, element });
      if (!("deletion" in reply)) throw Error("Could not review deletion.");
      return reply.deletion;
    },
    cancel: async (token) => {
      await this.send({ kind: "deletion:cancel", token });
    },
    confirm: async (token) => {
      await this.send({ kind: "deletion:confirm", token });
    },
  };
  async undo() {
    await this.send({ kind: "undo" });
  }
  async redo() {
    await this.send({ kind: "redo" });
  }
  async importPortable(bytes: Uint8Array) {
    await this.activate({ kind: "import", bytes });
  }
  private async prepareOpen() {
    const selected = await chooseLocalFile();
    if (!selected) return null;
    const { handle } = selected;
    const readCandidate = async () => {
      const file = await selected.read();
      if (file.size > MAX_BYTES) throw Error("The selected file exceeds 4 MiB.");
      return { file, bytes: new Uint8Array(await file.arrayBuffer()) };
    };
    const validate = async () => {
      const { bytes } = await readCandidate();
      await this.send({ kind: "inspect-import", bytes });
    };
    await validate();
    return {
      name: selected.name,
      validate,
      open: async (previous?: Stamp) => {
        // A successful Save may have written to this same handle.
        const { file, bytes } = await readCandidate();
        const { view } = await this.activate({ kind: "import", bytes, previous });
        this.saved = { handle, name: file.name, session: view.session, revision: view.revision };
        this.publish();
      },
    };
  }
  // Browser save (archie #73): the File menu's Save / Save As… items. The
  // worker encodes the active model as portable YAML; this side publishes it
  // through the File System Access API and clears the dirty flag on success.
  // A browser without showSaveFilePicker explains through the rejection — the
  // editor routes it to its shared error path.
  files = {
    prepareOpen: () => this.prepareOpen(),
    open: async () => {
      const selected = await this.prepareOpen();
      if (!selected) return;
      const current = await this.read();
      if (current.dirty) throw Error("Save changes to the active model before opening another.");
      await selected.open(current.model ? current : undefined);
    },
    save: async (another = false, beforeWrite?: () => Promise<void>) => {
      if (this.saving || this.activating)
        throw Error("Wait for the current file operation to finish.");
      const model = this.latest.model;
      if (!model) throw Error("No model is open.");
      const { session, revision } = this.latest;
      this.saving = true;
      this.publish();
      try {
        let handle = this.saved?.session === session ? this.saved.handle : null;
        if (another || !handle) {
          const picker = savePicker();
          if (!picker)
            throw Error(
              "This browser cannot save files directly — try Chrome or Edge, or the desktop app.",
            );
          // Open the picker directly from the user gesture, before awaiting
          // the worker. A cancelled picker leaves the model and binding intact.
          try {
            handle = await picker.showSaveFilePicker({ suggestedName: model.name + ".yaml" });
          } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError")
              throw new SavePickerCancelled();
            throw error;
          }
        } else if (handle.requestPermission) {
          // Opening may have granted read-only access. Request permission
          // from the Save gesture, before waiting for the worker export.
          if ((await handle.requestPermission({ mode: "readwrite" })) !== "granted")
            throw Error(
              "Write permission was not granted. Choose another location to save a copy.",
            );
        }
        const reply = await this.send({ kind: "export", another });
        if (
          !("export" in reply) ||
          reply.view.session !== session ||
          (beforeWrite && reply.view.revision !== revision)
        )
          throw Error("The model changed before it could be saved.");
        if (beforeWrite) {
          await beforeWrite();
          if (this.latest.session !== session || this.latest.revision !== revision)
            throw Error("The model changed before it could be saved.");
        }
        const writable = await handle.createWritable();
        await writable.write(new TextEncoder().encode(reply.export.bytes));
        await writable.close();
        // If an edit arrived during the write, only the exported revision is
        // saved. Never announce the newer revision as clean.
        this.saved = { handle, name: handle.name, session, revision: reply.view.revision };
      } finally {
        this.saving = false;
        this.publish();
      }
    },
    check: async () => {
      throw Error("There is no pending save result to check.");
    },
  };
}
