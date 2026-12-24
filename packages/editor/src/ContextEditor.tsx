import { includeDiagramTitle, layoutDiagramTitle } from "./DiagramTitleBlock";
import {
  advanceArrowTool,
  arrowEndpointForSelection,
  type ArrowArm,
  type ArrowToolEvent,
} from "./arrow-tool";
import type { CanvasSelection, StepSelection } from "./canvas-selection";
import type { ArrowAnchor, ArrowEndpointSlot, ElbowSlot } from "@archie/model/context";
import { measurePaintedLabels } from "./painted-labels";
import type { LocalAgentFrame } from "./authority";
import { useDrawingExport } from "./export/ExportDrawing";
import { Modal } from "./Modal";
import { BrowserModelsDialog } from "./BrowserModelsDialog";
import { DockResizeHandle, useDockedPanels } from "./docked-panels";
import { DiagramLint } from "./DiagramLint";
import { lintDiagram } from "./diagram-lint";
import { diagramKeyVisible, drawingCaption, elementCaption } from "./diagram-presentation";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  breadcrumbTrail,
  canRemoveDepiction,
  canRelocateComponent,
  expandDiagramId,
  isSharedLandscapeArrow,
  modelDrawingPresentation,
  drawingFontSizes,
  ownedChildDiagramId,
  placementHomeId,
  placementOwnerId,
  suggestedId,
  type Diagram,
  type ArrowLayoutPatch,
  type ArrowRoute,
  type Element,
  type Model,
  type Point,
  type SelectionLayout,
  type Intent,
  type Step,
  type SequenceItem,
  type SequenceMessageKind,
  type TextAlignment,
} from "@archie/model/context";
import {
  emptyView,
  requireCurrent,
  SavePickerCancelled,
  type EditorPort,
  type LibraryEntry,
  type LocalAgentRoute,
  type LocalAgentRouteProof,
  type OpenCandidate,
  type Stamp,
  type View,
} from "./authority";
import { Breadcrumb } from "./Breadcrumb";
import {
  fitZoom,
  stepZoom,
  useInfiniteCanvasPan,
  zoomLabel,
  zoomLevels,
  type CanvasBounds,
  type CanvasZoom,
} from "./canvas-viewport";
import { ComponentRelocationForm } from "./ComponentRelocationForm";
import {
  PaletteGlyph,
  getNotationSamples,
  includeDiagramKey,
  layoutDiagramKey,
} from "./DiagramKey";
import { DiagramProperties, type DiagramDetailField } from "./DiagramProperties";
import { StickyNoteProperties } from "./StickyNoteProperties";
import {
  DiagramKeyProperties,
  keyFieldValue,
  keyNotes,
  type DiagramKeyField,
} from "./DiagramKeyProperties";
import { Drawing, MOVE_THRESHOLD, type CanvasFrameHold } from "./Drawing";
import {
  canvasMoveIntent,
  createCanvasGestureAuthority,
  requireGestureDestination,
  type CanvasMove,
} from "./canvas-gesture-authority";
import { ModelDeletionReview } from "./ModelDeletionReview";
import type { DeletionPreview } from "./deletion-review";
import { NavigatorPanel } from "./NavigatorPanel";
import { ViewMenu } from "./ViewMenu";
import { EditorToolbar, useToolbarVisibility } from "./EditorToolbar";
import { FileMenu } from "./FileMenu";
import { EditMenu } from "./EditMenu";
import { LocalAgentStatus } from "./LocalAgentStatus";

import { THEMES, preferredTheme, rememberTheme, resolvedTheme, type Theme } from "./themes";
import { ShapeAppearance, type ShapeAppearanceValues } from "./ShapeAppearance";
import { clampCurvePoint } from "./arrow-edit-bounds";
import { buildScene, dynamicParticipantPitch, projectConnectorEdit } from "./scene";
import { placeContextMenu } from "./place-context-menu";
import { shapeEdit, type ElementDraft } from "./shape-properties";
import type { DrawingTextTarget } from "./DrawingText";
import { PropertiesEditForm } from "./PropertiesEditForm";
import {
  SequenceItemProperties,
  SequenceMessageProperties,
  sequenceItemChoices,
  singleEndpoint,
} from "./SequenceProperties";
import { PropertiesInspector } from "./PropertiesInspector";
import { inspectSelection } from "./inspector-selection";
import type {
  ArrowDraft,
  ArrowPropertyPatch,
  PendingArrowProperties,
  PropertyDraft as Draft,
} from "./property-drafts";

function notice(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
type ContextMenuTarget = {
  anchor: Point | null;
  stamp: Stamp;
  diagramId: string;
};

type ContextMenu = ContextMenuTarget &
  (
    | { kind: "step"; stepId: string }
    | { kind: "instance"; instanceId: string }
    | { kind: "shape"; elementId: string; depiction: "card" | "ghost" }
    | { kind: "arrow"; arrowId: string }
    | { kind: "entry"; diagramRow: boolean }
    | { kind: "navigator-background" }
    | { kind: "navigator-element"; elementId: string }
    | { kind: "visual-group"; groupId: string }
    | { kind: "note"; noteId: string }
    | { kind: "diagram-key" }
    | { kind: "diagram-title" }
  );

type AnnotationForm = Pick<ContextMenuTarget, "diagramId" | "stamp"> & {
  value: string;
  error?: string;
  members: string[];
};

type DiagramProperty =
  | { field: DiagramDetailField; value: string; before: string }
  | { field: "keyVisible"; value: boolean }
  | { field: "keyContent"; keyField: DiagramKeyField; value: string; before: string };
type KeyVisibilityPreview = {
  stamp: Stamp;
  diagramId: string;
  visible: boolean;
  settled: Promise<Stamp | null>;
};
type PendingDiagramProperty = DiagramProperty & {
  resolve: (stamp: Stamp) => void;
  reject: (error: unknown) => void;
};
type DiagramPropertyWrite = {
  stamp: Stamp;
  diagramId: string;
  queued: PendingDiagramProperty[];
};

type ModelDeleteCapture = ContextMenuTarget & { elementId: string; depiction: "card" | "ghost" };
type OpenDeletion = { capture: ModelDeleteCapture; review: DeletionPreview };

const navigatorDragType = "application/x-archie-model-element";

const focus = (el: HTMLElement | null | undefined) => requestAnimationFrame(() => el?.focus());
function useNarrow() {
  const [n, set] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(max-width: 960px)");
    const sync = () => set(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return n;
}
const MISSING_PREFIX = "Could not open file. File not found: ";
// QA-07: the missing-file banner offers an actionable removal route beside
// "Choose another file…". The button appears only when the attempted path
// parsed from the session's exact missing message matches a genuine Open
// Recent entry, so an invalid-file or unknown-entry failure never offers a
// removal. It forgets only the recent-membership row: the original error,
// the active drawing and any draft stay untouched. The generation fence
// keeps a late list or removal reply from clobbering the instance after
// unmount or a new missing message.
function RemoveRecentRoute({
  library,
  message,
  announce,
  revision = 0,
}: {
  library: NonNullable<EditorPort["library"]>;
  message: string;
  announce: (text: string) => void;
  // QA-07 follow-up: bumped when a forget is confirmed elsewhere (File >
  // Open Recent), so the route re-checks membership and a now-stale button
  // hides itself instead of offering an entry the store already dropped.
  revision?: number;
}) {
  const [entry, setEntry] = useState<LibraryEntry | null>(null),
    [removing, setRemoving] = useState(false),
    [failure, setFailure] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    const id = ++generation.current;
    setEntry(null);
    setRemoving(false);
    setFailure("");
    if (!message.startsWith(MISSING_PREFIX)) return;
    const path = message.slice(MISSING_PREFIX.length);
    library
      .list()
      .then((list) => {
        if (generation.current !== id) return;
        setEntry(list.find((e) => e.path === path) ?? null);
      })
      .catch(() => {
        if (generation.current !== id) return;
        setEntry(null);
      });
    return () => {
      generation.current++;
    };
  }, [library, message, revision]);
  async function remove() {
    if (!entry || removing) return;
    setRemoving(true);
    // A retry starts clean: any previous failure text clears.
    setFailure("");
    const id = generation.current;
    try {
      await library.forget(entry.path);
      if (generation.current !== id) return;
      // The durable store has dropped the row: the route disappears and the
      // confirmed removal is announced.
      setEntry(null);
      announce(`Removed ${entry.name} from Open Recent`);
    } catch (e) {
      if (generation.current !== id) return;
      // The entry is kept and the button stays for a retry. The failure
      // shows as visible text in the alert below and clears on the next attempt.
      const text = notice(e);
      setFailure(text);
    } finally {
      if (generation.current === id) setRemoving(false);
    }
  }
  if (!entry) return null;
  return (
    <>
      {failure && <span role="alert">{failure} </span>}
      <button
        disabled={removing}
        aria-label={`Remove ${entry.name} from Open Recent (${entry.path})`}
        onClick={() => void remove()}
      >
        Remove from Open Recent
      </button>
    </>
  );
}
type ShapeWrite = {
  stamp: Stamp;
  diagramId: string;
  elementId: string;
  originalId: string;
  queued: ElementDraft[];
  pendingSelection?: () => void;
};

// Click-to-place default names (archie #8, N1): each palette shape lands as a
// real card with the canonical C4 default name for its kind (and shape) and a
// blank responsibility — no editor dialog first, no dashed ghost. The palette
// drag-to-place gesture (#58) is removed (N5); shape-move and connect gestures
// are preserved.
const DEFAULT_NAMES = {
  person: "Person",
  system: "Software System",
  container: "Container",
  database: "Database",
  component: "Component",
  // Deployment kinds (archie #16) land on a deployment view with the canonical
  // default name for their kind.
  node: "Node",
  infrastructure: "Infrastructure",
  // Code constructs (archie #10) land on a code view with the canonical
  // default name for their kind.
  class: "Class",
  interface: "Interface",
  function: "Function",
  type: "Type",
  table: "Table",
} as const;
type LabelEdit = DrawingTextTarget & {
  text: string;
  initial: string;
  stamp: Stamp;
  diagramId: string;
};
export function ContextEditor({ port }: { port: EditorPort }) {
  const [view, set] = useState<View>(emptyView),
    [error, setError] = useState(""),
    [naming, setNaming] = useState(false),
    [confirmNew, setConfirmNew] = useState(false),
    [savingBeforeNew, setSavingBeforeNew] = useState(false),
    [creatingModel, setCreatingModel] = useState(false),
    [openingFile, setOpeningFile] = useState(false),
    [browserModelsOpen, setBrowserModelsOpen] = useState(false),
    [openCandidate, setOpenCandidate] = useState<OpenCandidate | null>(null),
    [openFailure, setOpenFailure] = useState(""),
    [discardedRevision, setDiscardedRevision] = useState<Stamp | null>(null),
    [name, setName] = useState(""),
    [note, setNote] = useState(""),
    // QA-07 follow-up: bumped when File > Open Recent confirms a forget, so
    // the missing-file recovery route re-checks membership locally (no
    // global store); the drawing and draft are never touched.
    [membershipRev, setMembershipRev] = useState(0),
    // Startup file-problem alert: the view whose open-problem message was
    // dismissed (Close or Escape). A fresh error always re-opens the alert;
    // the same dismissed view never shows it again.
    [startDismissed, setStartDismissed] = useState<View | null>(null);
  const [entryTheme, setEntryTheme] = useState(THEMES[0]);
  useEffect(() => {
    if (!view.model) setEntryTheme(preferredTheme());
  }, [view.model]);
  const createButton = useRef<HTMLButtonElement>(null),
    nameField = useRef<HTMLInputElement>(null),
    startFileButton = useRef<HTMLButtonElement>(null),
    workspaceFileButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let live = true,
      received = false;
    const off = port.subscribe((s) => {
      received = true;
      if (live) set(s);
    });
    port
      .read()
      .then((s) => {
        if (live && !received) set(s);
      })
      .catch((e) => {
        if (live) setError(notice(e));
      });
    return () => {
      live = false;
      off();
    };
  }, [port]);
  const openNaming = () => {
    setName("");
    setDiscardedRevision(null);
    setError("");
    setNaming(true);
  };
  const returnToDrawing = () => {
    if (creatingModel) return;
    setConfirmNew(false);
    setOpenCandidate(null);
    setNaming(false);
    setDiscardedRevision(null);
    setError("");
    focus(view.model ? workspaceFileButton.current : createButton.current);
  };
  const askBeforeNew = () => {
    setError("");
    setConfirmNew(true);
  };
  const startNew = () => {
    if (port.confirmNewModel && view.phase !== "ready") return;
    if (port.confirmNewModel && view.dirty) {
      setName("");
      setDiscardedRevision(null);
      askBeforeNew();
    } else {
      openNaming();
    }
  };
  const proceedToName = (discarded: Stamp | null = null) => {
    setDiscardedRevision(discarded);
    setConfirmNew(false);
    setError("");
    setNaming(true);
  };
  const applyOpen = async (candidate: OpenCandidate, previous?: Stamp) => {
    try {
      await candidate.open(previous);
    } catch (error) {
      setOpenFailure(notice(error));
    } finally {
      setOpenCandidate(null);
    }
  };
  const discardBeforeOpen = async () => {
    if (!openCandidate || savingBeforeNew) return;
    setSavingBeforeNew(true);
    try {
      await applyOpen(openCandidate, { session: view.session, revision: view.revision });
    } finally {
      setSavingBeforeNew(false);
    }
  };
  const saveBeforeReplace = async () => {
    if (savingBeforeNew || !port.files) return;
    setError("");
    setSavingBeforeNew(true);
    let invalidCandidate = false;
    const recheck = openCandidate?.validate;
    try {
      // Browser permission/picker must be requested in the click, before
      // awaiting the candidate again. Recheck runs before any write.
      await port.files.save(
        false,
        recheck &&
          (async () => {
            try {
              await recheck();
            } catch (e) {
              invalidCandidate = true;
              throw e;
            }
          }),
      );
      const current = await port.read();
      if (current.dirty) {
        setError("The drawing changed while saving. Save the latest changes before continuing.");
        return;
      }
      if (openCandidate) await applyOpen(openCandidate, current);
      else proceedToName();
    } catch (e) {
      if (invalidCandidate) {
        setOpenCandidate(null);
        setOpenFailure(notice(e));
      } else if (!(e instanceof SavePickerCancelled)) setError(notice(e));
    } finally {
      setSavingBeforeNew(false);
    }
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (creatingModel) return;
    if (!name.trim()) {
      setError("Enter a model name.");
      focus(nameField.current);
      return;
    }
    setCreatingModel(true);
    let previous: Stamp | undefined;
    try {
      if (port.confirmNewModel) {
        // An in-flight edit may have landed after the name dialog opened.
        const current = await port.read();
        if (current.model) {
          previous = { session: current.session, revision: current.revision };
          if (
            current.dirty &&
            (discardedRevision?.session !== current.session ||
              discardedRevision.revision !== current.revision)
          ) {
            askBeforeNew();
            return;
          }
        }
      }
      await port.create(name, previous, preferredTheme().modelId);
      setNaming(false);
      setError("");
    } catch (ex) {
      if (previous) {
        const current = await port.read().catch(() => null);
        if (
          current?.dirty &&
          (current.session !== previous.session || current.revision !== previous.revision)
        ) {
          askBeforeNew();
          return;
        }
      }
      setError(notice(ex));
    } finally {
      setCreatingModel(false);
    }
  }
  const dismissOpenFailure = () => {
    setOpenFailure("");
    focus(view.model ? workspaceFileButton.current : startFileButton.current);
  };
  const open = async () => {
    const files = port.files;
    if (!files) return;
    if (!files.prepareOpen) {
      await files.open().catch((e) => setError(notice(e)));
      return;
    }
    if (openingFile || view.phase !== "ready") return;
    setOpeningFile(true);
    setOpenFailure("");
    setError("");
    try {
      const candidate = await files.prepareOpen();
      if (!candidate) {
        dismissOpenFailure();
        return;
      }
      const current = await port.read();
      if (current.dirty) setOpenCandidate(candidate);
      else await applyOpen(candidate, current.model ? current : undefined);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") dismissOpenFailure();
      else setOpenFailure(notice(e));
    } finally {
      setOpeningFile(false);
    }
  };
  const closeBrowserModels = () => {
    setBrowserModelsOpen(false);
    focus(view.model ? workspaceFileButton.current : startFileButton.current);
  };
  const chooseBrowserModel = async (candidate: OpenCandidate) => {
    closeBrowserModels();
    setOpeningFile(true);
    try {
      const current = await port.read();
      if (current.dirty && current.browserSave?.state !== "saved") setOpenCandidate(candidate);
      else await applyOpen(candidate, current.model ? current : undefined);
    } catch (error) {
      setOpenFailure(notice(error));
    } finally {
      setOpeningFile(false);
    }
  };
  // Startup file-problem alert (start screen only): an error or an open
  // problem with a message opens the alertdialog; ordinary statuses never do.
  // Close or Escape dismisses it, clears the error, and returns focus to the
  // File control — or Create model when there is no File menu.
  const startText = error || (!view.model && view.problem === "open" ? view.message : "");
  const startAlert = !view.model && !!startText && (!!error || view !== startDismissed);
  const closeStartAlert = () => {
    setError("");
    setStartDismissed(view);
    focus(startFileButton.current ?? createButton.current);
  };
  // Choosing another file dismisses the stale alert before invoking the
  // native picker, so the picker is never stranded behind an open dialog.
  const chooseAnotherFile = () => {
    setError("");
    setStartDismissed(view);
    open();
  };
  return (
    <main
      className="archie"
      data-entry-theme={view.model ? undefined : entryTheme.id}
      style={
        view.model
          ? undefined
          : {
              ...entryTheme.cssVars,
              colorScheme: entryTheme.scheme,
              background: entryTheme.cssVars["--archie-paper"],
              color: entryTheme.cssVars["--archie-ink"],
            }
      }
    >
      {!view.model ? (
        <>
          {/* Start screen keeps the File menu (ticket #6 R4 G5): Open and
              Open Recent work offline with no drawing active; Save and
              Save As stay disabled until a model is active. The browser
              surface has no library but does expose files (archie #73), so
              the gate accepts either port capability. */}
          {(port.library || port.files) && (
            <div className="menu-bar">
              <FileMenu
                buttonRef={startFileButton}
                library={port.library}
                switching={view.switching}
                announce={setNote}
                onMembershipChange={() => setMembershipRev((n) => n + 1)}
                items={[
                  { label: "New Model", onSelect: openNaming },
                  { label: "Open…", disabled: view.switching || openingFile, onSelect: open },
                  ...(port.browserModels
                    ? [
                        {
                          label: "Browser models…",
                          disabled: openingFile,
                          onSelect: () => setBrowserModelsOpen(true),
                        },
                      ]
                    : []),
                  { label: "Save", disabled: true, onSelect: () => undefined },
                  { label: "Save As…", disabled: true, onSelect: () => undefined },
                ]}
              />
            </div>
          )}
          <section className="entry">
            <div className="entry-content">
              <h1>Archie</h1>
              <button ref={createButton} className="primary" onClick={openNaming}>
                Create model
              </button>
              {view.browserSave?.message && <p role="status">{view.browserSave.message}</p>}
              {port.files && (
                <button disabled={openingFile} onClick={open}>
                  Open local file…
                </button>
              )}
            </div>
          </section>
          {view.localAgents?.length ? (
            <footer className="editor-status-bar">
              <LocalAgentStatus port={port} view={view} />
            </footer>
          ) : null}
          <span role="status" className="sr-only">
            {note}
          </span>
        </>
      ) : (
        <Workspace
          key={view.session}
          port={port}
          view={view}
          fileButton={workspaceFileButton}
          openingFile={openingFile}
          onNew={startNew}
          onOpen={open}
          onOpenBrowserModels={() => setBrowserModelsOpen(true)}
        />
      )}
      {confirmNew || openCandidate ? (
        <Modal
          key="confirm-replacement"
          title={
            openCandidate
              ? "Save changes before opening another model?"
              : "Save changes before creating a new model?"
          }
          onCancel={() => {
            if (!savingBeforeNew) returnToDrawing();
          }}
        >
          <p>
            {openCandidate
              ? `Save changes to ${view.model?.name}, or discard them and open ${openCandidate.name}.`
              : `Save changes to ${view.model?.name}, or discard them and start a new model.`}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button
              className="primary"
              disabled={savingBeforeNew}
              onClick={() => void saveBeforeReplace()}
            >
              {savingBeforeNew ? "Saving…" : "Save"}
            </button>
            <button
              disabled={savingBeforeNew}
              onClick={() =>
                openCandidate
                  ? void discardBeforeOpen()
                  : proceedToName({ session: view.session, revision: view.revision })
              }
            >
              Discard
            </button>
            <button autoFocus disabled={savingBeforeNew} onClick={returnToDrawing}>
              Cancel
            </button>
          </div>
        </Modal>
      ) : naming ? (
        <Modal key="name-model" title="Create model" onCancel={returnToDrawing}>
          <form onSubmit={submit}>
            <label>
              Model name
              <input
                ref={nameField}
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p role="alert">{error}</p>
            <div className="actions">
              <button className="primary" disabled={creatingModel}>
                Create
              </button>
              <button type="button" disabled={creatingModel} onClick={returnToDrawing}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      ) : openFailure ? (
        <Modal
          key="open-failure"
          title="Could not open file"
          fileAlert
          onCancel={dismissOpenFailure}
        >
          <p role="alert">{openFailure}</p>
          <div className="actions">
            <button className="primary" onClick={dismissOpenFailure}>
              Close
            </button>
          </div>
        </Modal>
      ) : startAlert ? (
        <Modal title="Could not open file" fileAlert onCancel={closeStartAlert}>
          <p role="alert">{startText}</p>
          <div className="actions">
            {view.problem === "open" && (
              <>
                <button onClick={chooseAnotherFile}>Choose another file…</button>
                {port.library && (
                  <RemoveRecentRoute
                    library={port.library}
                    message={view.message}
                    announce={setNote}
                    revision={membershipRev}
                  />
                )}
              </>
            )}
            <button className="primary" onClick={closeStartAlert}>
              Close
            </button>
          </div>
        </Modal>
      ) : browserModelsOpen && port.browserModels ? (
        <BrowserModelsDialog
          library={port.browserModels}
          onClose={closeBrowserModels}
          onOpen={(candidate) => void chooseBrowserModel(candidate)}
        />
      ) : null}
    </main>
  );
}

function Workspace({
  port,
  view,
  fileButton,
  openingFile,
  onNew,
  onOpen,
  onOpenBrowserModels,
}: {
  port: EditorPort;
  view: View;
  fileButton: React.RefObject<HTMLButtonElement | null>;
  openingFile: boolean;
  onNew: () => void;
  onOpen: () => void;
  onOpenBrowserModels: () => void;
}) {
  const model = view.model!,
    narrow = useNarrow();
  // A legacy model inherits the device appearance once per model session.
  const [legacyTheme] = useState(preferredTheme);
  const theme = resolvedTheme(model.theme, legacyTheme);
  const stylePending = useRef(false);
  const [appearanceBusy, setAppearanceBusy] = useState(false);
  const [current, setCurrent] = useState(model.diagrams.find((d) => d.kind === "context")!.id);
  const [modelDeletion, showModelDeletion] = useState<OpenDeletion | null>(null);
  const [modelDeletionPending, setModelDeletionPending] = useState(false);
  const [modelDeletionError, setModelDeletionError] = useState("");
  const deletionGeneration = useRef(0);
  const deletionCommits = useRef(false);
  const deletionTrigger = useRef<HTMLElement | SVGElement | null>(null);
  const activatedDeletionScope = useRef("");
  const deletionPort = port.deletion;
  function activateDeletionScope(diagramId: string) {
    if (!deletionPort || view.switching) return;
    const key = view.session + ":" + diagramId;
    if (key === activatedDeletionScope.current) return;
    activatedDeletionScope.current = key;
    void deletionPort.activate(view.session, diagramId).catch(() => {
      if (activatedDeletionScope.current === key) activatedDeletionScope.current = "";
    });
  }
  useLayoutEffect(() => {
    activateDeletionScope(current);
  }, [deletionPort, current, view.session, view.switching]);
  const activeDestination = useRef({ session: view.session, diagramId: current });
  const [removalSettled, setRemovalSettled] = useState<
    | (ContextMenuTarget & {
        navigator?: {
          trigger: HTMLElement | SVGElement | null;
          panel: globalThis.Element | null;
          elementId: string;
        };
      })
    | null
  >(null);
  useLayoutEffect(() => {
    activeDestination.current = { session: view.session, diagramId: current };
  }, [view.session, current]);
  // Render-time fallback (archie #8, D1b): `current` can point at a diagram
  // that no longer exists — undo of the expansion that created it — and the
  // crash path is this render (scene.ts reads drawing.placements before any
  // effect runs). Rendering the context instead is total: exactly one context
  // diagram exists (schema.ts). The sync effect below moves the cursor back.
  const drawing =
      model.diagrams.find((d) => d.id === current) ??
      model.diagrams.find((d) => d.kind === "context")!,
    scene = buildScene(model, drawing);
  const presentation = modelDrawingPresentation(model);
  const localAgent = port.localAgent;
  const [geometryResting, setGeometryResting] = useState(true);
  const [geometryFrame, setGeometryFrame] = useState<LocalAgentFrame | null>(null);
  const localControl = JSON.stringify(view.localAgents ?? []);
  const humanAgentGesture = useRef(0);
  const activeAgentPointers = useRef(new Set<number>());
  const navigationGate = useRef<(route: LocalAgentRoute, proof?: LocalAgentRouteProof) => boolean>(
    () => false,
  );
  const triedAgentRoute = useRef("");
  type SourceViewport = {
    drawingId: string;
    zoom: CanvasZoom;
    left: number;
    top: number;
    bounds: CanvasBounds | null;
    selection: CanvasSelection | null;
    group: string[];
  };
  const routedView = useRef<{
    route: LocalAgentRoute;
    proof: LocalAgentRouteProof;
    source: SourceViewport;
    activation?: Promise<number | null>;
  } | null>(null);
  const agentRollback = useRef<SourceViewport | null>(null);
  useLayoutEffect(() => {
    if (!localAgent) return;
    const pointer = (event: PointerEvent) => {
      humanAgentGesture.current++;
      activeAgentPointers.current.add(event.pointerId);
    };
    const release = (event: PointerEvent) => {
      activeAgentPointers.current.delete(event.pointerId);
    };
    const keyboard = () => {
      humanAgentGesture.current++;
    };
    const blur = () => {
      humanAgentGesture.current++;
      activeAgentPointers.current.clear();
    };
    window.addEventListener("pointerdown", pointer, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("keydown", keyboard, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointerdown", pointer, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("keydown", keyboard, true);
      window.removeEventListener("blur", blur);
      blur();
    };
  }, [localAgent]);
  useLayoutEffect(() => {
    if (!localAgent || view.switching) return;
    let frame = 0;
    let cancelled = false;
    const awaiting = routedView.current?.route.target === drawing.id ? routedView.current : null;
    const activation = awaiting
      ? (awaiting.activation ??= localAgent.activate(view.session, drawing.id, awaiting.proof))
      : localAgent.activate(view.session, drawing.id);
    void activation
      .then((generation) => {
        if (cancelled) return;
        if (awaiting && routedView.current === awaiting) {
          routedView.current = null;
          if (typeof generation !== "number") {
            // Our route was rejected before acknowledgement. Undo its viewport
            // effects, but never unwind a newer human selection.
            agentRollback.current = awaiting.source;
            setZoom(awaiting.source.zoom);
            setPanBounds(awaiting.source.bounds);
            setCurrent(awaiting.source.drawingId);
          }
        }
        if (typeof generation !== "number" || !window.requestAnimationFrame) return;
        // First callback is before paint; the next fences the visible frame
        // following this React commit.
        frame = window.requestAnimationFrame(() => {
          frame = window.requestAnimationFrame(() => {
            if (!cancelled) {
              const stamp = {
                session: view.session,
                diagramId: drawing.id,
                revision: view.revision,
                navigationGeneration: generation,
              };
              void localAgent.painted(stamp).catch(() => {});
              setGeometryFrame(stamp);
            }
          });
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (frame) window.cancelAnimationFrame?.(frame);
    };
  }, [localAgent, view.session, view.switching, view.revision, drawing.id, localControl]);
  const [expandedNavigatorBranches, setExpandedNavigatorBranches] = useState(
    () => new Set<string>(),
  );
  const [navigatorReveal, setNavigatorReveal] = useState<{
    elementId: string;
    rowDiagramId?: string;
    session: string;
    drawingId: string;
  } | null>(null);
  const [selection, setSelection] = useState<CanvasSelection | null>(null);
  const selected = selection?.kind === "diagram-item" ? selection.id : null;
  const selectedStepId = selection?.kind === "step" ? selection.id : null;
  const selectedInstanceId = selection?.kind === "instance" ? selection.id : null;
  const selectedNavigatorElement =
    selected ?? drawing.instances?.find((instance) => instance.id === selectedInstanceId)?.element;
  const canvasNavigatorReveal =
    navigatorReveal?.session === view.session &&
    navigatorReveal.drawingId === drawing.id &&
    navigatorReveal.elementId === selectedNavigatorElement
      ? navigatorReveal
      : null;
  const [keySelection, setKeySelection] = useState<string | null>(null);
  const [noteSelection, setNoteSelection] = useState<{ scope: string; id: string } | null>(null);
  const noteScope = view.session + ":" + drawing.id;
  const [sequenceSelection, setSequenceSelection] = useState<{ scope: string; id: string } | null>(
    null,
  );
  const sequenceItem =
    sequenceSelection?.scope === noteScope
      ? drawing.sequenceItems?.find((item) => item.id === sequenceSelection.id)
      : undefined;
  const isSequence = drawing.kind === "dynamic" && drawing.style === "sequence";
  const selectedNote =
    !selected && noteSelection?.scope === noteScope
      ? drawing.notes?.find((note) => note.id === noteSelection.id)
      : undefined;
  const [group, setGroup] = useState<string[]>([]);
  const select = useCallback((next: CanvasSelection | string | null) => {
    setGroup((previous) => (previous.length ? [] : previous));
    setSelection(typeof next === "string" ? { kind: "diagram-item", id: next } : next);
    setKeySelection(null);
    setNoteSelection(null);
    setSequenceSelection(null);
  }, []);
  const activeGroup = group.filter((id) =>
    drawing.placements.some((placement) => placement.element === id),
  );
  useLayoutEffect(() => {
    if (activeGroup.length === group.length) return;
    setGroup(activeGroup.length > 1 ? activeGroup : []);
    if (!selected || !activeGroup.includes(selected)) {
      const id = activeGroup.at(-1);
      setSelection(id ? { kind: "diagram-item", id } : null);
    }
  }, [activeGroup, group, selected]);
  const [draft, setDraft] = useState<Draft | null>(null),
    [changed, setChanged] = useState(false),
    [confirm, askDiscard] = useState(false);
  const [nav, setNav] = useState(false),
    [placing, setPlacing] = useState(false),
    [message, say] = useState(""),
    [selectionDragStatus, setSelectionDragStatus] = useState(""),
    [err, setErr] = useState(""),
    [waiting, setWaiting] = useState(false),
    [addingShape, setAddingShape] = useState(false),
    // QA-07 follow-up: bumped when File > Open Recent confirms a forget, so
    // the missing-file recovery route re-checks membership locally (no
    // global store); the drawing and draft are never touched.
    [membershipRev, setMembershipRev] = useState(0);
  const navigatorDrag = useRef<{ elementId: string; diagramId: string; stamp: Stamp } | null>(null);
  const navigatorPlacementPending = useRef(false);
  const [navigatorFocus, setNavigatorFocus] = useState<CanvasSelection | null>(null);
  const [navigatorDragging, setNavigatorDragging] = useState(false);
  const [placementFrame, setPlacementFrame] = useState<CanvasFrameHold | null>(null);
  // Docked Studio panel state (wide mode only).
  const [leftVisible, setLeftVisible] = useState(true),
    [rightVisible, setRightVisible] = useState(true),
    [focusMode, setFocusMode] = useState(false),
    [showLint, setShowLint] = useState(false);
  const previousPanels = useRef<{ left: boolean; right: boolean } | null>(null);
  const docks = useDockedPanels(!narrow && leftVisible, !narrow && rightVisible);
  const dockId = useId();
  const [toolbarVisible, setToolbarVisible] = useToolbarVisibility();
  const [handTool, setHandTool] = useState(false);
  const [zoom, setZoom] = useState<CanvasZoom>(1);
  const [fitVersion, setFitVersion] = useState(0);
  const [diagramPropertiesFor, setDiagramPropertiesFor] = useState<string | null>(null);
  const [titleFocus, setTitleFocus] = useState<number>();
  const canvasPanPress = useRef(false);
  const canvasPress = useRef<{
    id: number;
    x: number;
    y: number;
    option: boolean;
    moved: boolean;
  } | null>(null);
  const zoomAnchor = useRef<{ diagram: string; screen: Point; diagramPoint: Point } | null>(null);
  const selectionCache = useRef(new Map<string, CanvasSelection | null>());
  const lastFittedDiagram = useRef<string | null>(null);
  const arrivalHighlight = useRef<string | null>(null);
  const navigatorSelection = useRef<string | null>(null);
  const sharedEditPending = useRef(false);
  const propertiesApplyPending = useRef(false);
  const shapeWrite = useRef<ShapeWrite | null>(null);
  const [selectionWaitingForShape, setSelectionWaitingForShape] = useState(false);
  const pendingShape = useRef<ElementDraft | null>(null);
  const pendingArrow = useRef<PendingArrowProperties | null>(null);
  const arrowPropertiesWrite = useRef<{
    stamp: Stamp;
    diagramId: string;
    arrowId: string;
    queued: PendingArrowProperties[];
  } | null>(null);
  const [arrowPropertiesError, setArrowPropertiesError] = useState<{
    id: string;
    diagram: string;
    message: string;
  } | null>(null);
  const confirmingShapeDiscard = useRef(false);

  const stamp = useRef<Stamp>(view),
    invoker = useRef<HTMLElement | null>(null),
    lastField = useRef<HTMLElement | null>(null),
    panel = useRef<HTMLDivElement>(null);
  const [canvasGesture] = useState(createCanvasGestureAuthority);
  const arrowLayoutMovePending = useRef(false);
  // Armed Arrow tool (archie #8 R7-c): the armed state is a mode, not a
  // gesture — window blur and pointercancel never cancel it; Escape, a stale
  // rejection and diagram switches return to ordinary select mode. The target
  // click commits the arrow immediately; there is no provisional form.
  const [arm, setArm] = useState<ArrowArm | null>(null);
  const arrowWrite = useRef(false);
  const [arrowWriting, setArrowWriting] = useState(false);
  // Delete-arrow confirmation (archie #12, feature :36): the arrow id whose
  // removal awaits confirmation in the modal (null when closed). Deleting a
  // summary arrow clears its children's grouping but never their endpoints.
  const [deleteArrowId, setDeleteArrowId] = useState<string | null>(null);
  const [labelEdit, setLabelEdit] = useState<LabelEdit | null>(null);
  const labelEditRef = useRef<LabelEdit | null>(null);
  const [labelSaving, setLabelSaving] = useState(false);
  const labelPending = useRef(false);
  const labelField = useRef<HTMLInputElement>(null);
  // Landscape maintenance (archie #13): the create/rename form (null when
  // closed), its own inline error and the write wait. Deletion is immediate —
  // undo is the recovery route (feature landscapes.feature:37). The same form
  // also creates deployment environments. Editing an existing title happens
  // in the target drawing’s Properties.
  const [landscapeForm, setLandscapeForm] = useState<
    { mode: "create"; title: string } | { mode: "create-deployment"; title: string } | null
  >(null);
  const [landscapeError, setLandscapeError] = useState(""),
    [landscapeBusy, setLandscapeBusy] = useState(false);
  // Dynamic-diagram maintenance (archie #14): the create form (title only — the
  // numbered-arrow style is fixed at creation), and the right-click menu on a
  // numbered step: its id, the anchor in viewport content coordinates and the
  // stamp revalidated before any write.
  const [dynamicForm, setDynamicForm] = useState<{
    title: string;
    style: "numbered" | "sequence";
  } | null>(null);
  const [dynamicError, setDynamicError] = useState(""),
    [dynamicBusy, setDynamicBusy] = useState(false);
  const relocationPending = useRef(false);
  const [relocation, setRelocation] = useState<{
    stamp: Stamp;
    diagramId: string;
    elementId: string;
  } | null>(null);
  // Canvas and navigator context menus share one slot, regardless of input source.
  const [contextMenu, setContextMenu] = useState<ContextMenu | null>(null);
  const stepMenu = contextMenu?.kind === "step" ? contextMenu : null;
  const instanceMenu = contextMenu?.kind === "instance" ? contextMenu : null;
  const shapeMenu = contextMenu?.kind === "shape" ? contextMenu : null;
  const arrowMenu = contextMenu?.kind === "arrow" ? contextMenu : null;
  const entryMenu = contextMenu?.kind === "entry" ? contextMenu : null;
  const navigatorBackgroundMenu = contextMenu?.kind === "navigator-background" ? contextMenu : null;
  const navigatorElementMenu = contextMenu?.kind === "navigator-element" ? contextMenu : null;
  const visualGroupMenu = contextMenu?.kind === "visual-group" ? contextMenu : null;
  const noteMenu = contextMenu?.kind === "note" ? contextMenu : null;
  const metadataPending = useRef(false);
  const diagramPropertyWrite = useRef<DiagramPropertyWrite | null>(null);
  const keyMenuTarget = useRef<SVGGElement>(null);
  const keyMovePending = useRef(false);
  const keyMenu = contextMenu?.kind === "diagram-key" ? contextMenu : null;
  const titleMenu = contextMenu?.kind === "diagram-title" ? contextMenu : null;
  const diagramTitleTarget = useRef<SVGGElement>(null);
  const titleBlockPending = useRef(false);
  const keyPreviewRef = useRef<KeyVisibilityPreview | null>(null);
  // Retain the exact receipt because the edit promise can settle before React
  // renders the accepted revision. A different drawing or stamp cannot use it.
  const keyVisibilityReceipt = useRef<KeyVisibilityPreview | null>(null);
  const [keyPreview, setKeyPreview] = useState<KeyVisibilityPreview | null>(null);
  const showKey =
    keyPreview?.stamp.session === view.session && keyPreview.diagramId === drawing.id
      ? keyPreview.visible
      : diagramKeyVisible(drawing);
  const keySelected = showKey && keySelection === noteScope;
  if (!showKey && keySelection) setKeySelection(null);
  const notationSamples = keySelected
    ? getNotationSamples(drawing, scene, theme.relationshipPattern)
    : [];
  const keyLayout = showKey ? layoutDiagramKey(drawing, scene, theme.relationshipPattern) : null;
  const canvasTitle = layoutDiagramTitle(drawing, scene, keyLayout);
  const [annotationForm, setAnnotationForm] = useState<AnnotationForm | null>(null);
  const [addingNote, setAddingNote] = useState(false);
  const noteCreationPending = useRef(false);
  const [annotationBusy, setAnnotationBusy] = useState(false);
  const annotationPending = useRef(false);
  const canChooseCanvasTool =
    !draft &&
    !placing &&
    !confirm &&
    !labelEdit &&
    !labelSaving &&
    !deleteArrowId &&
    !landscapeForm &&
    !dynamicForm &&
    !annotationForm &&
    !addingNote &&
    !relocation;
  const canCreateDrawing = canChooseCanvasTool && !arm;
  const canActOnCanvas = canCreateDrawing && !nav;
  // An authoring mode owns the canvas until it finishes. In particular, a
  // diagram switch must not silently clear a draft that opened beside the menu.
  if (
    (navigatorBackgroundMenu && !canCreateDrawing) ||
    (keyMenu && !showKey) ||
    (titleMenu && !canvasTitle)
  )
    setContextMenu(null);
  const contextMenuRoot = useRef<HTMLDivElement>(null);
  const contextMenuTrigger = useRef<HTMLElement | SVGElement | null>(null);
  const drawingCreationInvoker = useRef<HTMLElement | SVGElement | null>(null);

  // Reveal the path when the active drawing or its ancestry changes. Opening
  // the same navigator again must not undo a deliberate collapse.
  const navigatorPath = JSON.stringify(
    breadcrumbTrail(model, current).flatMap((view) => {
      const owner = placementOwnerId(model, view);
      return owner ? [owner] : [];
    }),
  );
  useEffect(() => {
    const ancestors: string[] = JSON.parse(navigatorPath);
    setExpandedNavigatorBranches((expanded) =>
      ancestors.every((ancestor) => expanded.has(ancestor))
        ? expanded
        : new Set([...expanded, ...ancestors]),
    );
  }, [current, navigatorPath]);

  useEffect(() => {
    if (!narrow && nav) {
      setNav(false);
      setContextMenu((menu) =>
        menu?.kind === "entry" ||
        menu?.kind === "navigator-element" ||
        menu?.kind === "navigator-background"
          ? null
          : menu,
      );
    }
  }, [narrow, nav]);

  function showContextMenu(target: ContextMenu, trigger = document.activeElement) {
    if (
      trigger !== document.body &&
      (trigger instanceof HTMLElement || trigger instanceof SVGElement) &&
      !contextMenuRoot.current?.contains(trigger)
    ) {
      contextMenuTrigger.current = trigger;
    } else if (!contextMenu) {
      contextMenuTrigger.current = null;
    }
    setContextMenu(target);
  }

  function dismissContextMenu() {
    setContextMenu(null);
    const trigger = contextMenuTrigger.current;
    contextMenuTrigger.current = null;
    // Unmount first: restoring focus while a replica input still exists
    // would blur it and commit a value that Escape was meant to discard.
    requestAnimationFrame(() => {
      if (!contextMenuRoot.current && trigger?.isConnected) {
        trigger.focus({ preventScroll: true });
      }
    });
  }

  useEffect(() => {
    if (!contextMenu) return;
    const dismissOutside = (event: MouseEvent) => {
      const menu = contextMenuRoot.current;
      if (menu && event.composedPath().includes(menu)) return;
      // Click, not pointerdown: allow an edited replica count to blur normally.
      // Unlike Escape, do not restore focus over the user's next click target.
      contextMenuTrigger.current = null;
      setContextMenu((shown) => (shown === contextMenu ? null : shown));
    };
    // Capture also sees canvas clicks that intentionally stop bubbling. An
    // outside right-click can still open the next menu through its own handler.
    document.addEventListener("click", dismissOutside, true);
    document.addEventListener("contextmenu", dismissOutside, true);
    return () => {
      document.removeEventListener("click", dismissOutside, true);
      document.removeEventListener("contextmenu", dismissOutside, true);
    };
  }, [contextMenu]);

  const narrowNavigatorSurface = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null),
    navigatorButton = useRef<HTMLButtonElement>(null),
    drawingHeading = useRef<HTMLHeadingElement>(null);
  const navigationHeading = useRef<HTMLElement | SVGElement | null>(null);
  function focusDiagramHeading() {
    requestAnimationFrame(() => {
      const heading = diagramTitleTarget.current ?? drawingHeading.current;
      heading?.focus({ preventScroll: true });
      navigationHeading.current = document.activeElement === heading ? heading : null;
    });
  }
  useLayoutEffect(() => {
    if (
      !localAgent ||
      !geometryFrame ||
      view.switching ||
      geometryFrame.session !== view.session ||
      geometryFrame.revision !== view.revision ||
      geometryFrame.diagramId !== drawing.id
    )
      return;
    if (!geometryResting) {
      void localAgent.geometry(geometryFrame, null).catch(() => {});
      return;
    }
    let cancelled = false;
    let frame = 0;
    const capture = () => {
      if (cancelled) return;
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (!cancelled)
            void localAgent
              .geometry(geometryFrame, measurePaintedLabels(viewport.current))
              .catch(() => {});
        });
      });
    };
    if (document.fonts) void document.fonts.ready.then(capture, capture);
    else capture();
    return () => {
      cancelled = true;
      if (frame) cancelAnimationFrame(frame);
    };
  }, [
    localAgent,
    geometryFrame,
    geometryResting,
    view.session,
    view.revision,
    view.switching,
    drawing.id,
  ]);
  useLayoutEffect(() => {
    const menu = contextMenuRoot.current;
    if (!contextMenu || !menu) return;
    const anchor = contextMenu.anchor;
    const bounds =
      contextMenu.kind === "entry" ||
      contextMenu.kind === "navigator-element" ||
      contextMenu.kind === "navigator-background"
        ? null
        : viewport.current;
    const place = () => placeContextMenu(menu, anchor, bounds);
    place();
    const item = menu.querySelector<HTMLElement>("input, button");
    (item ?? menu).focus({ preventScroll: true });
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [contextMenu]);
  useLayoutEffect(() => {
    if (!removalSettled) return;
    if (!stillOnDrawing(removalSettled)) {
      setRemovalSettled(null);
      return;
    }
    if (view.revision <= removalSettled.stamp.revision) return;
    const selectable = new Set([
      ...scene.cards.map((card) => card.item.id),
      ...scene.edges.map((edge) => edge.arrow.id),
      ...scene.subduedEdges.map((edge) => edge.arrow.id),
    ]);
    const persistent =
      selection?.kind === "step"
        ? scene.stepEdges.some((edge) => edge.step.id === selection.id)
        : selection?.kind === "instance"
          ? scene.instanceCards.some(({ instance }) => instance.id === selection.id)
          : !!selection && selectable.has(selection.id);
    select(persistent ? selection : null);
    setRemovalSettled(null);
    if (!draft && !labelEdit) {
      const navigation = removalSettled.navigator;
      requestAnimationFrame(() => {
        const trigger = navigation?.trigger;
        const replacement = Array.from(
          navigation?.panel?.querySelectorAll<HTMLElement>("[data-nav-element]") ?? [],
        ).find((row) => row.dataset.navElement === navigation?.elementId);
        const currentEntry = navigation?.panel?.querySelector<HTMLElement>('[aria-current="page"]');
        const target = [trigger, replacement, currentEntry, viewport.current].find(
          (candidate) => candidate?.isConnected && candidate.getClientRects().length > 0,
        );
        target?.focus({ preventScroll: true });
      });
    }
  }, [removalSettled, view.revision, scene, draft, labelEdit, selection, select]);

  // Restore selection on arrival. The incoming drawing gets a fresh
  // camera; a rejected agent navigation instead restores the exact source.
  useLayoutEffect(() => {
    const highlight = arrivalHighlight.current;
    const explicitSelection = navigatorSelection.current;
    arrivalHighlight.current = null;
    navigatorSelection.current = null;
    const v = viewport.current;
    const rollback = agentRollback.current;
    if (rollback?.drawingId === current) {
      agentRollback.current = null;
      lastFittedDiagram.current = current;
      if (v) {
        v.scrollLeft = rollback.left;
        v.scrollTop = rollback.top;
      }
      setGroup(rollback.group);
      setSelection(rollback.selection);
      return;
    }
    if (v) {
      v.scrollLeft = 0;
      v.scrollTop = 0;
    }
    if (diagramPropertiesFor === view.session + ":" + current) return;
    select(explicitSelection ?? selectionCache.current.get(current) ?? highlight ?? null);
    if (explicitSelection) itemFocus(explicitSelection);
  }, [current, select]);
  // Guard sync (archie #8, D1b): when the model no longer contains `current`
  // (undo of the expansion that created it), the render-time fallback already
  // shows the context; move the cursor back and announce. Redo restores the
  // view; the author re-drills — no auto re-drill.
  useEffect(() => {
    if (model.diagrams.some((d) => d.id === current)) return;
    selectDiagram(model.diagrams.find((d) => d.kind === "context")!.id);
    say("That diagram was closed. Returned to the system context.");
  }, [current, model]);
  const centre = (): Point => {
    const v = viewport.current;
    return {
      x: Math.round(scene.left + (v ? (v.scrollLeft + v.clientWidth / 2) / zoom : 410)),
      y: Math.round(scene.top + (v ? (v.scrollTop + v.clientHeight / 2) / zoom : 245)),
    };
  };
  function canvasPoint(clientX: number, clientY: number, precise = false): Point | null {
    const svg = viewport.current?.querySelector<SVGSVGElement>("svg.drawing");
    const matrix = svg?.getScreenCTM?.();
    if (!matrix || typeof DOMPoint === "undefined") return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return Number.isFinite(point.x) && Number.isFinite(point.y)
      ? { x: precise ? point.x : Math.round(point.x), y: precise ? point.y : Math.round(point.y) }
      : null;
  }

  function visibleCanvasCentre(): Point {
    const canvas = viewport.current;
    if (!canvas) return centre();
    const bounds = canvas.getBoundingClientRect();
    return (
      canvasPoint(
        bounds.left + canvas.clientLeft + canvas.clientWidth / 2,
        bounds.top + canvas.clientTop + canvas.clientHeight / 2,
      ) ?? centre()
    );
  }

  function changeZoom(next: CanvasZoom, pointer?: Point) {
    if (next === zoom || canvasGesture.has()) return;
    pan.reset();
    const canvas = viewport.current;
    if (canvas) {
      const bounds = canvas.getBoundingClientRect();
      const left = bounds.left + canvas.clientLeft;
      const top = bounds.top + canvas.clientTop;
      const screen = pointer ?? {
        x: left + canvas.clientWidth / 2,
        y: top + canvas.clientHeight / 2,
      };
      const diagramPoint = canvasPoint(screen.x, screen.y, true);
      if (diagramPoint) {
        zoomAnchor.current = { diagram: current, screen, diagramPoint };
        // A zoom-out around an expanded camera needs more world space
        // around the same centre, even if native scroll is already at an edge.
        if (panBounds || pointer) {
          const offsetX = screen.x - left;
          const offsetY = screen.y - top;
          const desired = {
            left: diagramPoint.x - (offsetX + 2) / next,
            top: diagramPoint.y - (offsetY + 2) / next,
            right: diagramPoint.x + (canvas.clientWidth - offsetX + 2) / next,
            bottom: diagramPoint.y + (canvas.clientHeight - offsetY + 2) / next,
          };
          setPanBounds(
            panBounds
              ? {
                  left: Math.min(panBounds.left, desired.left),
                  top: Math.min(panBounds.top, desired.top),
                  right: Math.max(panBounds.right, desired.right),
                  bottom: Math.max(panBounds.bottom, desired.bottom),
                }
              : desired,
          );
        }
      }
    }
    setZoom(next);
    say("Zoom " + zoomLabel(next));
  }

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    zoomAnchor.current = null;
    const canvas = viewport.current;
    if (!canvas || !anchor || anchor.diagram !== current) return;
    const matrix = canvas.querySelector<SVGSVGElement>("svg.drawing")?.getScreenCTM?.();
    if (!matrix) return;
    const now = new DOMPoint(anchor.diagramPoint.x, anchor.diagramPoint.y).matrixTransform(matrix);
    canvas.scrollLeft += now.x - anchor.screen.x;
    canvas.scrollTop += now.y - anchor.screen.y;
  }, [current, zoom, fitVersion]);

  const canPan = !arm && !draft && !nav && !confirm && !labelEdit && !contextMenu;

  const { pan, panBounds, setPanBounds } = useInfiniteCanvasPan(
    viewport,
    zoom,
    canPan,
    canvasGesture.has,
    (direction, point) => changeZoom(stepZoom(zoom, direction), point),
  );

  function fitDiagram(mode: "manual" | "automatic" = "manual") {
    const canvas = viewport.current;
    if (!canvas || canvasGesture.has()) return;
    pan.reset();
    const rect = canvas.getBoundingClientRect();
    const { left, top, right, bottom } = includeDiagramTitle(
      includeDiagramKey(
        mode === "automatic" && scene.contentBounds
          ? scene.contentBounds
          : {
              left: scene.left,
              top: scene.top,
              right: scene.left + scene.width,
              bottom: scene.top + scene.height,
            },
        keyLayout,
      ),
      canvasTitle,
    );
    if (
      mode === "automatic" &&
      right - Math.min(scene.left, left) <= canvas.clientWidth &&
      bottom - Math.min(scene.top, top) <= canvas.clientHeight
    )
      return;
    const next = Math.min(
      mode === "automatic" ? 1 : 2,
      fitZoom(right - left, bottom - top, canvas.clientWidth, canvas.clientHeight),
    );
    zoomAnchor.current = {
      diagram: current,
      screen: {
        x: rect.left + canvas.clientLeft + canvas.clientWidth / 2,
        y: rect.top + canvas.clientTop + canvas.clientHeight / 2,
      },
      diagramPoint: { x: (left + right) / 2, y: (top + bottom) / 2 },
    };
    setPlacementFrame(null);
    const { x, y } = zoomAnchor.current.diagramPoint;
    const halfWidth = Math.max(1, canvas.clientWidth - 2) / (2 * next);
    const halfHeight = Math.max(1, canvas.clientHeight - 2) / (2 * next);
    setPanBounds({
      left: x - halfWidth,
      right: x + halfWidth,
      top: y - halfHeight,
      bottom: y + halfHeight,
    });
    setZoom(next);
    setFitVersion((version) => version + 1);
    if (mode === "manual") say("Fit to diagram, zoom " + zoomLabel(next));
  }

  useLayoutEffect(() => {
    if (view.switching || drawing.id !== current || lastFittedDiagram.current === current) return;
    lastFittedDiagram.current = current;
    fitDiagram("automatic");
  }, [current, view.switching]);

  async function placeWithFrame(expected: Stamp, intent: Intent) {
    const box = viewport.current?.querySelector<SVGSVGElement>("svg.drawing")?.viewBox?.baseVal;
    if (box && box.width > 0 && box.height > 0) {
      // A newly placed card can replace a faraway context ghost. Retain the
      // displayed origin so shrinking scene bounds don't pull it off centre.
      setPlacementFrame({
        diagram: current,
        stepsKey: drawing.kind === "dynamic" ? JSON.stringify(drawing.steps ?? []) : null,
        left: box.x,
        top: box.y,
        width: box.width,
        height: box.height,
      });
    }
    try {
      await port.edit(expected, intent);
    } catch (problem) {
      setPlacementFrame(placementFrame);
      throw problem;
    }
  }

  const currentPlacementOwner = placementOwnerId(model, drawing);
  function canPlaceFromNavigator(elementId: string) {
    return drawing.kind !== "context" && elementId !== currentPlacementOwner;
  }

  function canAddFromNavigator(elementId: string) {
    return (
      canPlaceFromNavigator(elementId) &&
      (drawing.kind === "deployment" ||
        !drawing.placements.some((placement) => placement.element === elementId))
    );
  }

  function canShowNavigatorPlacementMenu(elementId: string) {
    return canAddFromNavigator(elementId) || canRemoveDepiction(drawing, elementId, model);
  }

  function navigatorPlacementAllowed(elementId: string) {
    return (
      canPlaceFromNavigator(elementId) &&
      !draft &&
      !placing &&
      !confirm &&
      !arm &&
      !labelEdit &&
      !deleteArrowId &&
      !landscapeForm &&
      !dynamicForm &&
      !relocation &&
      !waiting &&
      !view.switching &&
      !canvasGesture.has("shape") &&
      !sharedEditPending.current &&
      !navigatorPlacementPending.current
    );
  }

  function openNavigatorElementMenu(elementId: string, anchor: Point, trigger: HTMLButtonElement) {
    if (!canShowNavigatorPlacementMenu(elementId) || !navigatorPlacementAllowed(elementId)) return;
    showContextMenu(
      {
        kind: "navigator-element",
        elementId,
        diagramId: current,
        stamp: { session: view.session, revision: view.revision },
        anchor,
      },
      trigger,
    );
  }

  function endNavigatorDrag() {
    navigatorDrag.current = null;
    setNavigatorDragging(false);
  }

  useLayoutEffect(() => {
    // Removing or hiding the native source can suppress its dragend event.
    if (narrow || !rightVisible) {
      endNavigatorDrag();
      setContextMenu((menu) => (menu?.kind === "navigator-element" ? null : menu));
    }
  }, [narrow, rightVisible]);

  function startNavigatorDrag(elementId: string, event: DragEvent<HTMLButtonElement>) {
    if (narrow || nav || !rightVisible || !navigatorPlacementAllowed(elementId)) {
      event.preventDefault();
      return;
    }
    navigatorDrag.current = {
      elementId,
      diagramId: current,
      stamp: { session: view.session, revision: view.revision },
    };
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(navigatorDragType, elementId);
    setContextMenu(null);
    setNavigatorDragging(true);
  }

  function acceptsNavigatorDrag(event: DragEvent<HTMLDivElement>) {
    const drag = navigatorDrag.current;
    return (
      drag &&
      !narrow &&
      !nav &&
      rightVisible &&
      drag.diagramId === current &&
      drag.stamp.session === view.session &&
      drag.stamp.revision === view.revision &&
      navigatorPlacementAllowed(drag.elementId) &&
      event.dataTransfer.types.includes(navigatorDragType)
    );
  }

  function dropNavigatorElement(event: DragEvent<HTMLDivElement>) {
    const drag = acceptsNavigatorDrag(event) ? navigatorDrag.current : null;
    if (!drag) return;
    event.preventDefault();
    endNavigatorDrag();
    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    const localX = event.clientX - bounds.left - canvas.clientLeft;
    const localY = event.clientY - bounds.top - canvas.clientTop;
    if (
      localX < 0 ||
      localY < 0 ||
      localX >= canvas.clientWidth ||
      localY >= canvas.clientHeight ||
      event.dataTransfer.getData(navigatorDragType) !== drag.elementId
    )
      return;
    const point = canvasPoint(event.clientX, event.clientY);
    if (point) void placeNavigatorElement(drag, point);
  }

  async function placeNavigatorElement(
    captured: { elementId: string; diagramId: string; stamp: Stamp },
    position: Point,
    restoreFocus?: HTMLElement | SVGElement | null,
  ) {
    const { elementId, diagramId, stamp: expected } = captured;
    if (diagramId !== current || !navigatorPlacementAllowed(elementId)) return;
    navigatorPlacementPending.current = true;
    contextMenuTrigger.current = null;
    setContextMenu(null);
    try {
      requireCurrent(view, expected);
      const present = drawing.placements.some((placement) => placement.element === elementId);
      const name = elementName(elementId);
      const instanceId = drawing.kind === "deployment" ? suggestedId(model, "instance") : null;
      if (instanceId) {
        await placeWithFrame(expected, {
          type: "addInstance",
          diagramId,
          instance: { id: instanceId, element: elementId, count: 1, ...position },
        });
      } else if (!present) {
        await placeWithFrame(expected, { type: "placeExisting", diagramId, elementId, position });
      }
      const chosen: CanvasSelection = instanceId
        ? { kind: "instance", id: instanceId }
        : { kind: "diagram-item", id: elementId };
      if (nav) setNav(false);
      setNavigatorFocus(chosen);
      select(chosen);
      if (!instanceId && present) revealPlacement(elementId);
      say(
        instanceId
          ? "Placed an instance of " + name + ", and selected."
          : present
            ? "Selected " + name
            : "Placed " + name + ", and selected.",
      );
    } catch (problem) {
      say(notice(problem));
      requestAnimationFrame(() => {
        if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true });
      });
    } finally {
      navigatorPlacementPending.current = false;
    }
  }

  function itemFocus(id: string, kind?: "step" | "instance" | "diagram-item") {
    // The canvas cards are the selection surface (the element/arrow lists were
    // removed), so selection focus lands on the card or arrow itself. The
    // attribute scan avoids CSS.escape, which jsdom does not implement. A
    // deployment instance (archie #17) carries its own id in data-instance and
    // is matched before the shared element's data-element, so several replicas
    // of one element never steal each other's focus.
    requestAnimationFrame(() => {
      const el = Array.from(
        document.querySelectorAll<HTMLElement | SVGElement>(
          kind === "step"
            ? "[data-step]"
            : kind === "instance"
              ? "[data-instance]"
              : "[data-element]:not([data-instance]), [data-ghost], [data-arrow], [data-diagram-note]",
        ),
      ).find(
        (n) =>
          (n.getAttribute("data-instance") ??
            n.getAttribute("data-element") ??
            n.getAttribute("data-arrow") ??
            n.getAttribute("data-ghost") ??
            n.getAttribute("data-step") ??
            n.getAttribute("data-diagram-note")) === id,
      );
      if (el?.hasAttribute("data-step")) el.focus({ preventScroll: true });
      else el?.focus();
    });
  }
  useEffect(() => {
    if (nav || !navigatorFocus) return;
    // The browser will reject focus on the canvas while the native dialog
    // keeps the document inert. Run after React has unmounted the dialog.
    itemFocus(navigatorFocus.id, navigatorFocus.kind);
    setNavigatorFocus(null);
  }, [nav, navigatorFocus]);
  function revealPlacement(id: string) {
    const point = scene.cards.find((card) => card.item.id === id);
    requestAnimationFrame(() => {
      const canvas = viewport.current;
      if (!canvas || !point) return;
      const matrix = canvas.querySelector<SVGSVGElement>("svg.drawing")?.getScreenCTM?.();
      if (matrix) {
        const centre = new DOMPoint(point.x, point.y).matrixTransform(matrix);
        const bounds = canvas.getBoundingClientRect();
        canvas.scrollLeft += centre.x - bounds.left - canvas.clientLeft - canvas.clientWidth / 2;
        canvas.scrollTop += centre.y - bounds.top - canvas.clientTop - canvas.clientHeight / 2;
      } else {
        canvas.scrollLeft = (point.x - scene.left) * zoom - canvas.clientWidth / 2;
        canvas.scrollTop = (point.y - scene.top) * zoom - canvas.clientHeight / 2;
      }
    });
  }
  function dismissNavigator() {
    if (navigatorPlacementPending.current) return;
    setContextMenu(null);
    setNav(false);
    focus(navigatorButton.current);
  }
  function cancel() {
    confirmingShapeDiscard.current = false;
    pendingShape.current = null;
    pendingArrow.current = null;
    setArrowPropertiesError(null);
    setDraft(null);
    askDiscard(false);
    setChanged(false);
    setErr("");
    setPlacing(false);
    focus(invoker.current);
  }
  function dismiss() {
    if (propertiesApplyPending.current) return;
    if (narrow && changed) {
      const a = document.activeElement as HTMLElement;
      if (a?.matches("input,select,textarea")) lastField.current = a;
      confirmingShapeDiscard.current = true;
      askDiscard(true);
    } else cancel();
  }
  function update(d: Draft, immediate = false, arrowPatch?: ArrowPropertyPatch) {
    const autoShape = d.type === "element" && d.old !== null;
    const autoArrow = d.type === "arrow" && d.old !== null && arrowPatch;
    if (
      labelPending.current ||
      shapeWrite.current?.pendingSelection ||
      (propertiesApplyPending.current &&
        !(autoShape && shapeWrite.current?.originalId === d.old) &&
        !(autoArrow && arrowPropertiesWrite.current)) ||
      arrowWrite.current ||
      (arm && !draft)
    )
      return;
    if (!draft) {
      stamp.current = { session: view.session, revision: view.revision };
      invoker.current = viewport.current;
      setContextMenu(null);
      setArm(null);
      labelEditRef.current = null;
      setLabelEdit(null);
    }
    setChanged(true);
    setDraft(d);
    setErr("");
    if (autoShape) {
      pendingShape.current = d;
      if (immediate) commitShape(d);
    }
    if (autoArrow && d.old) {
      setArrowPropertiesError(null);
      const pending = { arrowId: d.old, patch: autoArrow };
      pendingArrow.current = pending;
      if (immediate) commitArrowProperties(pending);
    }
  }

  function updateArrow(current: ArrowDraft, patch: ArrowPropertyPatch, immediate = false) {
    const { coordinate, layout, appearance: _appearance, ...fields } = patch;
    update(
      {
        ...current,
        ...fields,
        ...(layout || coordinate
          ? {
              layout: {
                ...current.layout,
                ...layout,
                ...(coordinate
                  ? {
                      label: {
                        ...coordinate.fallback,
                        [coordinate.axis]: coordinate.value,
                      },
                    }
                  : {}),
              },
            }
          : {}),
      },
      immediate,
      patch,
    );
  }

  function commitArrowProperties(candidate = pendingArrow.current) {
    if (!candidate || (propertiesApplyPending.current && !arrowPropertiesWrite.current)) return;
    if (pendingArrow.current === candidate) pendingArrow.current = null;
    const active = arrowPropertiesWrite.current;
    if (active) {
      if (active.arrowId === candidate.arrowId) active.queued.push(candidate);
      return;
    }
    const job = {
      stamp: stamp.current,
      arrowId: candidate.arrowId,
      diagramId: current,
      queued: [candidate],
    };
    const pendingKey = keyVisibilityReceipt.current;
    const waitForKey =
      candidate.patch.appearance &&
      pendingKey?.diagramId === current &&
      pendingKey.stamp.session === view.session &&
      pendingKey.stamp.revision === job.stamp.revision
        ? pendingKey.settled
        : undefined;
    arrowPropertiesWrite.current = job;
    propertiesApplyPending.current = true;
    sharedEditPending.current =
      !candidate.patch.appearance && isSharedLandscapeArrow(model, current, job.arrowId);
    setPlacementFrame(null);
    setWaiting(true);
    void (async () => {
      let accepted = view;
      try {
        if (waitForKey) {
          const stamp = await waitForKey;
          if (!stamp || !stillOnDrawing(job))
            throw Error("The drawing changed. Try the edit again.");
          job.stamp = stamp;
          accepted = await port.read();
        }
        while (job.queued.length) {
          const { patch } = job.queued.shift()!;
          if (!stillOnDrawing(job)) return;
          requireCurrent(accepted, job.stamp);
          const latest = accepted.model;
          const diagram = latest?.diagrams.find(({ id }) => id === job.diagramId);
          const previous = latest?.relationships.find(({ id }) => id === job.arrowId);
          if (!diagram?.relationships.includes(job.arrowId) || !previous)
            throw Error("The selected relationship is no longer on this drawing.");
          const protocol = (patch.protocol ?? previous.protocol ?? "").trim();
          const currentLayout = diagram.arrowLayouts?.find((entry) => entry.arrow === job.arrowId);
          const coordinate = patch.coordinate;
          const layout = coordinate
            ? {
                ...patch.layout,
                label: {
                  ...(currentLayout?.label ?? coordinate.fallback),
                  [coordinate.axis]: coordinate.value,
                },
              }
            : patch.layout;
          const layoutChanged =
            layout &&
            Object.entries(layout).some(
              ([key, value]) =>
                JSON.stringify(value ?? null) !==
                JSON.stringify(currentLayout?.[key as keyof ArrowLayoutPatch] ?? null),
            );
          const arrow = {
            id: job.arrowId,
            source: patch.from ?? previous.source,
            target: patch.to ?? previous.target,
            label: patch.label ?? previous.label,
            ...(protocol ? { protocol } : {}),
            ...(previous.parent ? { parent: previous.parent } : {}),
          };
          if (
            previous.source === arrow.source &&
            previous.target === arrow.target &&
            previous.label === arrow.label &&
            (previous.protocol ?? "") === protocol &&
            !layoutChanged
          )
            continue;
          if (patch.appearance) {
            await port.edit(job.stamp, {
              type: "setArrowAppearance",
              diagramId: job.diagramId,
              arrowId: job.arrowId,
              ...(layout?.colour !== undefined ? { colour: layout.colour } : {}),
              ...(layout?.lineStyle !== undefined ? { lineStyle: layout.lineStyle } : {}),
            });
          } else {
            await port.edit(job.stamp, {
              type: "editArrow",
              diagramId: job.diagramId,
              arrow,
              ...(layoutChanged ? { layout } : {}),
            });
          }
          job.stamp = { ...job.stamp, revision: job.stamp.revision + 1 };
          if (job.queued.length) accepted = await port.read();
        }
        if (!stillOnDrawing(job)) return;
        if (pendingArrow.current) stamp.current = job.stamp;
        else {
          setDraft(null);
          setChanged(false);
        }
      } catch (error) {
        if (stillOnDrawing(job)) {
          pendingArrow.current = null;
          setDraft(null);
          setChanged(false);
          setArrowPropertiesError({
            id: job.arrowId,
            diagram: job.diagramId,
            message: notice(error),
          });
        }
      } finally {
        arrowPropertiesWrite.current = null;
        propertiesApplyPending.current = false;
        sharedEditPending.current = false;
        setWaiting(false);
      }
    })();
  }

  // Move the inspector after the old shape's submitted changes settle. Once
  // requested, no more input can enter the old draft; later picks supersede it.
  function deferSelectionForShape(next: () => void) {
    const job = shapeWrite.current;
    if (!job || !stillOnDrawing(job)) return false;
    commitShape(); // Preserve an in-progress sibling field before hiding it.
    job.pendingSelection = next;
    setSelectionWaitingForShape(true);
    return true;
  }

  function commitShape(candidate = pendingShape.current) {
    if (!candidate?.old || (propertiesApplyPending.current && !shapeWrite.current)) return;
    if (pendingShape.current === candidate) pendingShape.current = null;
    if (shapeWrite.current) {
      const job = shapeWrite.current;
      if (stillOnDrawing(job) && candidate.old === job.originalId) job.queued.push(candidate);
      return;
    }
    const job: ShapeWrite = {
      stamp: stamp.current,
      diagramId: current,
      elementId: candidate.old,
      originalId: candidate.old,
      queued: [candidate],
    };
    shapeWrite.current = job;
    propertiesApplyPending.current = true;
    setPlacementFrame(null);
    setWaiting(true);
    void (async () => {
      let accepted = view;
      try {
        while (job.queued.length) {
          const next = job.queued.shift()!;
          if (accepted.revision !== job.stamp.revision) accepted = await port.read();
          if (!stillOnDrawing(job)) return;
          requireCurrent(accepted, job.stamp);
          const intent = shapeEdit(accepted, job.diagramId, job.elementId, next);
          if (!intent) continue;
          await port.edit(job.stamp, intent);
          job.stamp = { ...job.stamp, revision: job.stamp.revision + 1 };
          job.elementId = intent.element.id;
          if (job.queued.length) accepted = await port.read();
        }
        if (!stillOnDrawing(job)) return;
        // A sibling field can still dispatch from the previous React render.
        // Fence that input at our acknowledged edit, never at a newer foreign one.
        stamp.current = job.stamp;
        setErr("");
        if (candidate.old !== job.elementId) select(job.elementId);
        if (!pendingShape.current) {
          setDraft(null);
          setChanged(false);
        } else {
          // A field may already be receiving input while a previous property
          // saves. Keep that input but fence it at our own accepted revision.
          if (pendingShape.current.old !== job.elementId) {
            pendingShape.current = { ...pendingShape.current, old: job.elementId };
            setDraft(pendingShape.current);
          }
        }
      } catch (error) {
        if (stillOnDrawing(job)) {
          // Roll back the input, not the model. A rejected value must not
          // poison subsequent edits or keep navigation locked.
          pendingShape.current = null;
          setDraft(null);
          setChanged(false);
          if (candidate.old !== job.elementId) select(job.elementId);
          setErr(notice(error));
        }
      } finally {
        shapeWrite.current = null;
        propertiesApplyPending.current = false;
        setWaiting(false);
        setSelectionWaitingForShape(false);
        if (stillOnDrawing(job)) job.pendingSelection?.();
      }
    })();
  }
  // Click-to-place (archie #8, N1/N2): clicking a palette shape commits exactly
  // one addElement at the viewport centre with the kind's default name and a
  // blank responsibility — no editor dialog first, no dashed ghost. The first
  // software system becomes focal (R7-b). Expandable kinds get their scoped
  // child diagram auto-created by the model in the same undoable changeset (N2);
  // the add does not navigate — double-click is the navigation.
  function defaultPlacement(): Point {
    const point = visibleCanvasCentre();
    if (drawing.kind !== "dynamic" || !scene.cards.length) return point;
    return {
      ...point,
      x: Math.max(point.x, ...scene.cards.map((card) => card.x + dynamicParticipantPitch)),
    };
  }

  function add(kind: Element["kind"], shape?: "box" | "cylinder") {
    if (addingShape || waiting) return;
    if (draft) {
      say("Apply or cancel changes before adding a shape.");
      return;
    }
    setPlacementFrame(null);
    const name =
      kind === "container" && shape === "cylinder" ? DEFAULT_NAMES.database : DEFAULT_NAMES[kind];
    const element: Element = {
      id: suggestedId(model, kind),
      name,
      kind,
      responsibility: "",
      ...(shape ? { shape } : {}),
    };
    const focal =
      drawing.kind === "context" &&
      kind === "system" &&
      model.focalSystem === null &&
      !drawing.placements.some((p) =>
        model.elements.some((e) => e.id === p.element && e.kind === "system"),
      );
    const expected = { session: view.session, revision: view.revision };
    setAddingShape(true);
    port
      .edit(expected, {
        type: "addElement",
        diagramId: current,
        element,
        position: defaultPlacement(),
        focal,
      })
      .then(() => {
        if (!stillOnDrawing({ stamp: expected, diagramId: current })) return;
        select(element.id);
        itemFocus(element.id);
        say("Selected " + element.name);
      })
      .catch((ex) => setErr(notice(ex)))
      .finally(() => setAddingShape(false));
  }
  // Panel toggles. When Focus mode is on the panels reflect hidden state;
  // toggling an individual panel exits Focus implicitly and applies to that
  // panel only (design.md row 5).
  function toggleLeft() {
    if (focusMode) {
      previousPanels.current = null;
      setFocusMode(false);
      setLeftVisible(true);
      setRightVisible(false);
    } else setLeftVisible((v) => !v);
  }
  function toggleRight() {
    if (focusMode) {
      previousPanels.current = null;
      setFocusMode(false);
      setLeftVisible(false);
      setRightVisible(true);
    } else setRightVisible((v) => !v);
  }
  function toggleFocus() {
    if (focusMode) {
      const prev = previousPanels.current;
      setLeftVisible(prev?.left ?? true);
      setRightVisible(prev?.right ?? true);
      previousPanels.current = null;
      setFocusMode(false);
    } else {
      previousPanels.current = { left: leftVisible, right: rightVisible };
      setLeftVisible(false);
      setRightVisible(false);
      setFocusMode(true);
    }
  }
  function propertiesFor(id: string): Draft | null {
    const e = model.elements.find((x) => x.id === id);
    if (e) {
      // The draft needs a placement to carry through the full-object edit. A
      // selection whose element is not placed on this drawing (a ghost's shared
      // element, or a card just added elsewhere) has none — it stays read-only.
      const p = drawing.placements.find((p) => p.element === id);
      if (!p) return null;
      return {
        type: "element",
        old: id,
        item: { ...e },
        focal: model.focalSystem === id,
        position: { x: p.x, y: p.y },
        alignment: p.alignment,
        size: p.size,
        idEdited: true,
      };
    } else {
      const a = model.relationships.find((a) => a.id === id);
      if (a)
        return {
          type: "arrow",
          old: id,
          from: a.source,
          to: a.target,
          label: a.label,
          // The edit draft carries the existing protocol through the
          // full-object editArrow replacement (D6); the id stays immutable.
          protocol: a.protocol ?? "",
          identifier: a.id,
          pick: "from",
        };
    }
    return null;
  }
  function pick(id: string, additive = false) {
    if (draft?.type === "arrow" && !draft.old && drawing.placements.some((p) => p.element === id)) {
      update(
        draft.pick === "from"
          ? { ...draft, from: id, pick: "to" }
          : { ...draft, to: id, pick: "from" },
      );
      return;
    }
    if (shapeWrite.current && !shapeWrite.current.pendingSelection && id === selected && !additive)
      return;
    if (deferSelectionForShape(() => selectCanvasItem(id, additive))) return;
    if (draft) return;
    // Armed Arrow tool (archie #8 R7-c): while armed, the next ordinary click
    // on a placed shape sets the source (when the tool was armed with none) or
    // is the target selection that commits the arrow; invalid targets explain
    // and preserve the armed state.
    if (arm) {
      chooseTarget(id);
      return;
    }
    selectCanvasItem(id, additive);
  }
  function pickStep(target: StepSelection) {
    if (arm || !drawing.steps?.some((step) => step.id === target.id)) return;
    if (deferSelectionForShape(() => select(target))) return;
    if (!canActOnCanvas) return;
    select(target);
    say("Selected interaction step.");
  }
  function revealCanvasElementInNavigator(element: Element) {
    const home = placementHomeId(model, element.id, element.kind);
    const rowDiagramId =
      drawing.kind !== "dynamic" &&
      drawing.kind !== "landscape" &&
      drawing.placements.some(({ element: id }) => id === element.id)
        ? drawing.id
        : home;
    const branches = rowDiagramId
      ? breadcrumbTrail(model, rowDiagramId).flatMap((view) => {
          const owner = placementOwnerId(model, view);
          return owner ? [owner] : [];
        })
      : [];
    if (ownedChildDiagramId(model, element.id)) branches.push(element.id);
    setExpandedNavigatorBranches((previous) =>
      branches.every((id) => previous.has(id)) ? previous : new Set([...previous, ...branches]),
    );
    setNavigatorReveal({
      elementId: element.id,
      rowDiagramId,
      session: view.session,
      drawingId: drawing.id,
    });
  }

  function selectCanvasItem(id: string, additive: boolean) {
    if (
      additive &&
      drawing.kind !== "dynamic" &&
      drawing.placements.some((placement) => placement.element === id)
    ) {
      if (canvasGesture.has("shape")) return;
      const selectedHere =
        selected && drawing.placements.some((placement) => placement.element === selected)
          ? [selected]
          : [];
      const prior = activeGroup.length ? activeGroup : selectedHere;
      const next = prior.includes(id) ? prior.filter((member) => member !== id) : [...prior, id];
      setGroup(next.length > 1 ? next : []);
      const last = next.at(-1);
      setSelection(last ? { kind: "diagram-item", id: last } : null);
      setKeySelection(null);
      setNoteSelection(null);
      say(
        next.length
          ? `Selected ${next.length} ${next.length === 1 ? "card" : "cards"}.`
          : "Selection cleared.",
      );
      return;
    }
    select(id);
    // The announcement resolves in order: element name, relationship label, then
    // a numbered step's own order (archie #14) — each lookup guarded so an id
    // that matches nothing falls through to the raw id instead of announcing a
    // phantom "Step 0".
    const element = model.elements.find((e) => e.id === id);
    if (!additive && element) revealCanvasElementInNavigator(element);
    const relationship = model.relationships.find((a) => a.id === id);
    const stepIndex = (drawing.steps ?? []).findIndex((s) => s.id === id);
    say(
      "Selected " +
        (element?.name ?? relationship?.label ?? (stepIndex >= 0 ? "Step " + (stepIndex + 1) : id)),
    );
  }
  // An instance click (archie #17): the selection is the INSTANCE, not the
  // shared element — several instances of one element coexist on a deployment
  // view, so each carries its own identity. The announcement names the shared
  // element and the replica count.
  function pickInstance(instanceId: string) {
    if (deferSelectionForShape(() => selectInstance(instanceId))) return;
    if (draft) return;
    if (arm) {
      const endpoint = drawing.instances?.find((instance) => instance.id === instanceId)?.element;
      if (endpoint) chooseTarget(endpoint);
      return;
    }
    selectInstance(instanceId);
  }
  function selectInstance(instanceId: string) {
    select({ kind: "instance", id: instanceId });
    const inst = (drawing.instances ?? []).find((i) => i.id === instanceId);
    const element = inst && model.elements.find((item) => item.id === inst.element);
    if (element) revealCanvasElementInNavigator(element);
    say(
      "Selected an instance of " +
        elementName(inst?.element ?? "") +
        (inst && inst.count > 1 ? ", " + inst.count + " replicas." : "."),
    );
  }
  function dragStart(id: string) {
    if (labelPending.current) return false;
    if (!canvasGesture.begin(view, current, { kind: "shape", id })) return false;
    setSelectionDragStatus("");
    setPlacementFrame(null);
    return true;
  }

  async function dragEnd(move: CanvasMove) {
    const capture = canvasGesture.take({ kind: "shape", id: move.id });
    if (!capture) return false;
    try {
      requireGestureDestination(view, current, capture);
      const intent = canvasMoveIntent(capture.diagramId, move);
      if (!intent) return false;
      await port.edit(capture.stamp, intent);
      return true;
    } catch (error) {
      if (stillOnDrawing(capture)) {
        if (move.kind === "selection") setSelectionDragStatus(notice(error));
        else setErr(notice(error));
      }
      return false;
    }
  }
  const selectionLayoutPending = useRef(false);
  function selectionLayoutAllowed(layout: SelectionLayout) {
    return (
      activeGroup.length >= (layout.type === "distribute-x" ? 3 : 2) &&
      !canvasGesture.has() &&
      !navigatorPlacementPending.current &&
      !deletionCommits.current &&
      !draft &&
      !labelEdit &&
      !arm &&
      !confirm &&
      !nav &&
      !contextMenu &&
      !landscapeForm &&
      !dynamicForm &&
      !relocation &&
      !deleteArrowId &&
      !view.switching &&
      view.phase === "ready" &&
      !selectionLayoutPending.current &&
      !annotationForm
    );
  }
  async function arrangeSelection(layout: SelectionLayout) {
    if (!selectionLayoutAllowed(layout)) return;
    selectionLayoutPending.current = true;
    const expected = { session: view.session, revision: view.revision };
    try {
      await placeWithFrame(expected, {
        type: "layoutSelection",
        diagramId: current,
        elements: activeGroup,
        layout,
      });
      if (stillOnDrawing({ stamp: expected, diagramId: current }))
        say(
          layout.type === "align-left"
            ? "Aligned selection left."
            : "Distributed selection horizontally.",
        );
    } catch (error) {
      if (stillOnDrawing({ stamp: expected, diagramId: current })) say(notice(error));
    } finally {
      selectionLayoutPending.current = false;
    }
  }
  function dragCancel() {
    canvasGesture.cancel("shape");
  }
  /* ---- armed Arrow tool ---- */
  function elementName(id: string) {
    return (
      model.elements.find((e) => e.id === id)?.name.trim() ||
      model.relationships.find((a) => a.id === id)?.label.trim() ||
      id
    );
  }
  function selectedArrowSource() {
    return activeGroup.length > 1 ? null : arrowEndpointForSelection(selection, scene);
  }
  function arrowCapture() {
    return { stamp: { session: view.session, revision: view.revision }, diagramId: current };
  }
  function dispatchArrow(event: ArrowToolEvent) {
    const decision = advanceArrowTool(arm, event, scene);
    switch (decision.kind) {
      case "armed":
        setArm(decision.arm);
        say("Arrow tool armed. Click a placed shape to set the source; Escape cancels.");
        break;
      case "source":
        setArm(decision.arm);
        say(
          `${elementName(decision.elementId)} is the source. Click a different placed shape to finish; Escape cancels.`,
        );
        break;
      case "same":
        say(`An arrow cannot start and end on ${elementName(decision.elementId)}.`);
        break;
      case "unplaced":
        say(`${elementName(decision.elementId)} is not placed on this drawing.`);
        break;
      case "stale":
        setArm(null);
        say("The drawing changed. Review the current drawing and try again.");
        break;
      case "connect":
        void commitArrow(decision.from, decision.to, decision.arm.stamp, decision.arm.diagramId);
        break;
      case "cancelled":
        setArm(null);
        say("Arrow tool disarmed.");
        break;
    }
  }
  function beginArrow(source: string | null) {
    if (arrowWrite.current) return;
    setHandTool(false);
    setGroup([]);
    dispatchArrow({ kind: "arm", source, capture: arrowCapture() });
  }
  // The click path also handles Option held before focus entered the canvas.
  function armFromOptionClick(pressed: CanvasSelection | null) {
    if (arm) return;
    const sameDepiction =
      pressed && pressed.kind === selection?.kind && pressed.id === selection.id;
    beginArrow(sameDepiction ? selectedArrowSource() : null);
  }
  function openShapeMenu(elementId: string, anchor: Point | null) {
    const menu = {
      kind: "shape",
      elementId,
      depiction: "card",
      anchor,
      stamp: { session: view.session, revision: view.revision },
      diagramId: current,
    } as const;
    if (
      canRemoveDepiction(drawing, elementId, model) ||
      canDeleteFromModel(menu) ||
      canRelocate(elementId)
    )
      showContextMenu(menu);
  }
  function stillOnDrawing({ diagramId, stamp }: Pick<ContextMenuTarget, "diagramId" | "stamp">) {
    return (
      activeDestination.current.diagramId === diagramId &&
      activeDestination.current.session === stamp.session
    );
  }
  async function removeFromDrawing(
    menu: Extract<ContextMenu, { kind: "shape" | "navigator-element" }>,
  ) {
    if (draft || labelEdit || confirm || (menu.kind === "shape" && menu.depiction !== "card"))
      return;
    const { elementId, diagramId, stamp: expected } = menu;
    const trigger = contextMenuTrigger.current;
    const panel = trigger?.closest("dialog, .panel-right") ?? null;
    contextMenuTrigger.current = null;
    setContextMenu(null);
    try {
      if (diagramId !== current || !canRemoveDepiction(drawing, elementId, model)) {
        throw new Error("This shape is no longer on the current drawing.");
      }
      requireCurrent(view, expected);
      await port.edit(expected, { type: "removeDepiction", diagramId, elementId });
      say("Removed " + elementName(elementId) + " from " + drawing.title + ".");
      if (!stillOnDrawing(menu)) return;
      setPlacementFrame(null);
      setRemovalSettled({
        ...menu,
        navigator: menu.kind === "navigator-element" ? { trigger, panel, elementId } : undefined,
      });
    } catch (problem) {
      say(notice(problem));
      requestAnimationFrame(() => {
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
      });
    }
  }

  function canDeleteFromModel({ elementId, depiction }: ModelDeleteCapture) {
    return (
      !!deletionPort &&
      depiction === "card" &&
      !draft &&
      !labelEdit &&
      !confirm &&
      !arm &&
      drawing.placements.some((placement) => placement.element === elementId)
    );
  }

  async function requestDeletion(capture: ModelDeleteCapture, previous?: DeletionPreview) {
    if (
      !deletionPort ||
      deletionCommits.current ||
      !stillOnDrawing(capture) ||
      capture.depiction !== "card"
    )
      return;
    const request = ++deletionGeneration.current;
    try {
      requireCurrent(view, capture.stamp);
      if (previous) void deletionPort.cancel(previous.token).catch(() => {});
      const review = await deletionPort.preview(
        capture.stamp,
        capture.diagramId,
        capture.elementId,
      );
      if (request !== deletionGeneration.current || !stillOnDrawing(capture)) {
        await deletionPort.cancel(review.token);
        return;
      }
      setModelDeletionError("");
      showModelDeletion({ capture, review });
    } catch (problem) {
      if (request !== deletionGeneration.current || !stillOnDrawing(capture)) return;
      if (previous) setModelDeletionError(notice(problem));
      else say(notice(problem));
    }
  }

  function beginModelDeletion(
    capture: ModelDeleteCapture,
    trigger: HTMLElement | SVGElement | null,
  ) {
    if (!canDeleteFromModel(capture)) return;
    deletionTrigger.current = trigger;
    contextMenuTrigger.current = null;
    setContextMenu(null);
    void requestDeletion(capture);
  }

  function openModelDeletion() {
    if (shapeMenu) beginModelDeletion(shapeMenu, contextMenuTrigger.current);
  }

  function dismissModelDeletion(returnFocus: boolean) {
    if (deletionCommits.current) return;
    ++deletionGeneration.current;
    const deletion = modelDeletion;
    if (deletion && deletionPort) void deletionPort.cancel(deletion.review.token).catch(() => {});
    showModelDeletion(null);
    setModelDeletionError("");
    const trigger = deletionTrigger.current;
    deletionTrigger.current = null;
    if (returnFocus)
      requestAnimationFrame(() => {
        if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        else if (deletion) itemFocus(deletion.capture.elementId);
      });
  }

  function refreshModelDeletion() {
    if (!modelDeletion || deletionCommits.current) return;
    const { capture, review } = modelDeletion;
    if (!canDeleteFromModel(capture)) {
      setModelDeletionError("That shape is no longer on this drawing.");
      return;
    }
    void requestDeletion(
      {
        ...capture,
        stamp: { session: view.session, revision: view.revision },
      },
      review,
    );
  }

  async function confirmModelDeletion() {
    if (!modelDeletion || !deletionPort || deletionCommits.current) return;
    const { capture, review } = modelDeletion;
    if (!stillOnDrawing(capture) || !canDeleteFromModel(capture)) return;
    try {
      requireCurrent(view, capture.stamp);
    } catch (problem) {
      setModelDeletionError(notice(problem));
      return;
    }
    deletionCommits.current = true;
    setModelDeletionPending(true);
    try {
      await deletionPort.confirm(review.token);
      showModelDeletion(null);
      deletionTrigger.current = null;
      setRemovalSettled(capture);
      setPlacementFrame(null);
      say("Deleted " + review.impact.target.label + " from the model.");
    } catch (problem) {
      setModelDeletionError(notice(problem));
    } finally {
      deletionCommits.current = false;
      setModelDeletionPending(false);
    }
  }
  function canRelocate(elementId: string) {
    return !draft && !labelEdit && canRelocateComponent(model, current, elementId);
  }

  function openRelocation() {
    if (!shapeMenu || !canRelocate(shapeMenu.elementId)) return;
    const { stamp, diagramId, elementId } = shapeMenu;
    try {
      if (diagramId !== current) throw Error("The drawing changed.");
      requireCurrent(view, stamp);
    } catch (problem) {
      dismissContextMenu();
      say(notice(problem));
      return;
    }
    setContextMenu(null);
    setRelocation({ stamp, diagramId, elementId });
  }

  function cancelRelocation() {
    if (relocationPending.current) return;
    if (relocation?.diagramId === current) itemFocus(relocation.elementId);
    setRelocation(null);
  }

  async function commitRelocation(
    intent: Extract<Intent, { type: "relocateComponent" }>,
    targetId: string,
  ) {
    if (!relocation || relocation.diagramId !== current) throw Error("The drawing changed.");
    requireCurrent(view, relocation.stamp);
    if (relocationPending.current) return;
    relocationPending.current = true;
    try {
      await port.edit(relocation.stamp, intent);
      setRelocation(null);
      openNavigatorDrawingAt(targetId, intent.componentId);
      say(
        "Moved " +
          elementName(intent.componentId) +
          " to " +
          elementName(intent.targetContainerId) +
          ".",
      );
    } finally {
      relocationPending.current = false;
    }
  }

  /* ---- arrow context menu (archie #74) ---- */
  // Open the placed arrow's right-click menu at the client-space anchor.
  function openArrowMenu(arrowId: string, anchor: Point | null) {
    showContextMenu({
      kind: "arrow",
      arrowId,
      anchor,
      stamp: { session: view.session, revision: view.revision },
      diagramId: current,
    });
  }
  async function routeFromArrowMenu(route: ArrowRoute | null, reset?: "elbows" | "curve") {
    const menu = arrowMenu;
    if (!menu || stylePending.current) return;
    const arrow = model.relationships.find((item) => item.id === menu.arrowId);
    dismissContextMenu();
    if (!arrow || !drawing.relationships.includes(arrow.id)) return;
    try {
      if (!stillOnDrawing(menu)) throw Error("The drawing changed. Open the connector menu again.");
      requireCurrent(view, menu.stamp);
      if (
        !reset &&
        (drawing.arrowLayouts?.find((item) => item.arrow === arrow.id)?.route ?? null) === route
      )
        return;
      stylePending.current = true;
      await port.edit(menu.stamp, {
        type: "editArrow",
        diagramId: menu.diagramId,
        arrow,
        layout: reset
          ? projectConnectorEdit(
              model,
              drawing,
              scene,
              arrow.id,
              reset === "curve" ? { curve: null } : { bends: null },
            ).layout
          : { route },
      });
      if (stillOnDrawing(menu))
        say(
          reset
            ? "Reset connector " + reset + "."
            : "Connector route set to " + (route ?? "automatic") + ".",
        );
    } catch (error) {
      say(notice(error));
    } finally {
      stylePending.current = false;
    }
  }
  // The menu's Delete opens the existing confirmation modal for this arrow.
  function deleteFromArrowMenu() {
    const menu = arrowMenu;
    if (!menu) return;
    try {
      if (current !== menu.diagramId)
        throw new Error("The drawing changed. Review the current drawing and try again.");
      requireCurrent(view, menu.stamp);
    } catch (ex) {
      setContextMenu(null);
      say(notice(ex));
      return;
    }
    setContextMenu(null);
    select(menu.arrowId);
    setDeleteArrowId(menu.arrowId);
  }
  /* ---- diagram entry menu (archie #64) ---- */
  // Open the model navigator entry menu at the pointer or keyboard anchor.
  function openEntryMenu(
    diagramId: string,
    anchor: Point,
    trigger: HTMLButtonElement,
    diagramRow = true,
  ) {
    showContextMenu(
      {
        kind: "entry",
        diagramRow,
        diagramId,
        anchor,
        stamp: { session: view.session, revision: view.revision },
      },
      trigger,
    );
  }
  function openNavigatorBackgroundMenu(anchor: Point, trigger: HTMLElement) {
    if (!canCreateDrawing) return;
    showContextMenu(
      {
        kind: "navigator-background",
        anchor,
        diagramId: current,
        stamp: { session: view.session, revision: view.revision },
      },
      trigger,
    );
  }

  function handleNavigatorContextMenu(event: ReactMouseEvent<HTMLElement>) {
    if (
      event.defaultPrevented ||
      !canCreateDrawing ||
      !(event.target instanceof Element) ||
      event.target.closest("button, input, textarea, select, a, .properties, [role=menu]")
    )
      return;
    event.preventDefault();
    const trigger = narrowNavigatorSurface.current ?? event.currentTarget;
    openNavigatorBackgroundMenu({ x: event.clientX, y: event.clientY }, trigger);
  }

  function handleNavigatorMenuKey(event: ReactKeyboardEvent<HTMLElement>) {
    if (
      !canCreateDrawing ||
      event.target !== event.currentTarget ||
      (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))
    )
      return;
    event.preventDefault();
    const trigger = event.currentTarget;
    const bounds = trigger.getBoundingClientRect();
    openNavigatorBackgroundMenu({ x: bounds.left, y: bounds.top }, trigger);
  }

  function renameFromEntryMenu() {
    const menu = entryMenu;
    if (!menu || !canCreateDrawing || view.switching || view.phase !== "ready") return;
    try {
      requireCurrent(view, menu.stamp);
      if (!model.diagrams.some((item) => item.id === menu.diagramId)) return;
    } catch (error) {
      dismissContextMenu();
      say(notice(error));
      return;
    }
    if (!selectDiagram(menu.diagramId, "human", true)) return;
    contextMenuTrigger.current = null;
    if (!narrow && !rightVisible) toggleRight();
  }
  // Delete the entry's diagram: one guarded write, then the announcement. A
  // stale capture closes and explains (same contract as the canvas menus).
  async function deleteFromEntryMenu() {
    const menu = entryMenu;
    if (!menu) return;
    try {
      requireCurrent(view, menu.stamp);
    } catch (ex) {
      setContextMenu(null);
      say(notice(ex));
      return;
    }
    setContextMenu(null);
    await removeLandscape(menu.diagramId);
  }
  function chooseTarget(elementId: string) {
    dispatchArrow({ kind: "pick", elementId, capture: arrowCapture() });
  }
  function isEndpoint(elementId: string) {
    return scene.arrowAnchors.has(elementId);
  }
  // An invalid connect gesture (blank canvas, the source itself) or blank
  // click: explain through the status region only; the armed state persists.
  function connectInvalid(reason: string) {
    say(reason);
  }
  function armArrowTool() {
    if (draft) {
      say("Apply or cancel changes before connecting shapes.");
      return;
    }
    if (arm) {
      disarm();
      return;
    }
    beginArrow(selectedArrowSource());
  }
  // Commit the arrow immediately (archie #8 R7-c): revalidate the captured
  // stamp and diagram once more, then write exactly one addArrow with a blank
  // label and an auto-generated deterministic identifier — no form, no
  // intermediate state. The new arrow is selected and announced.
  async function commitArrow(from: string, to: string, captured: Stamp, diagramId: string) {
    if (arrowWrite.current) return;
    try {
      if (current !== diagramId)
        throw new Error("The drawing changed. Review the current drawing and try again.");
      requireCurrent(view, captured);
    } catch (ex) {
      setArm(null);
      say(notice(ex));
      return;
    }
    const id = suggestedId(model, "arrow");
    arrowWrite.current = true;
    setArrowWriting(true);
    try {
      // On a dynamic diagram (archie #14) the armed tool authors an ordered
      // interaction step — diagram-local per ADR 0010 — instead of a structural
      // arrow: the same two-click gesture, the same immediate commit. The id is
      // computed once so the write and the selection resolve the same object.
      if (drawing.kind === "dynamic") {
        const stepId = suggestedId(model, "step");
        await port.edit(captured, {
          type: "addStep",
          diagramId,
          step: { id: stepId, from, to, label: "" },
        });
        if (!stillOnDrawing({ diagramId, stamp: captured })) return;
        setArm(null);
        select({ kind: "step", id: stepId });
        say(`Step added from ${elementName(from)} to ${elementName(to)}, and selected.`);
        itemFocus(stepId, "step");
        return;
      }
      await port.edit(captured, {
        type: "addArrow",
        diagramId,
        arrow: {
          id,
          source: from,
          target: to,
          label: "",
        },
      });
      if (!stillOnDrawing({ diagramId, stamp: captured })) return;
      setArm(null);
      select(id);
      say(`Arrow added from ${elementName(from)} to ${elementName(to)}, and selected.`);
      itemFocus(id);
    } catch (ex) {
      if (stillOnDrawing({ diagramId, stamp: captured })) say(notice(ex));
    } finally {
      arrowWrite.current = false;
      setArrowWriting(false);
    }
  }
  function disarm() {
    dispatchArrow({ kind: "cancel" });
  }
  /* ---- parent and child arrows (archie #12, ADR 0004) ---- */
  // Delete one arrow (feature structural-relationships :36): confirmed in the
  // modal, then a single deleteArrow edit. The arrow leaves every drawing; its
  // children keep their endpoints and only lose the grouping pointer. Undo is
  // the recovery route.
  async function removeArrow(arrowId: string) {
    setDeleteArrowId(null);
    const label = model.relationships.find((a) => a.id === arrowId)?.label ?? arrowId;
    try {
      await port.edit(view, { type: "deleteArrow", diagramId: current, arrowId });
      select(null);
      say("Deleted " + label);
    } catch (ex) {
      say(notice(ex));
    }
  }
  function canGroupSelection() {
    return (
      selectionLayoutAllowed({ type: "align-left" }) &&
      !(drawing.visualGroups ?? []).some((g) => g.members.some((id) => activeGroup.includes(id)))
    );
  }

  function beginGroupSelection() {
    if (!canGroupSelection()) return;
    setAnnotationForm({
      members: [...activeGroup],
      value: "",
      diagramId: current,
      stamp: { session: view.session, revision: view.revision },
    });
  }

  async function addStickyNote() {
    if (noteCreationPending.current || !canActOnCanvas || waiting || canvasGesture.has()) return;
    const destination = {
      diagramId: current,
      stamp: { session: view.session, revision: view.revision },
    };
    const id = suggestedId(model, "note");
    const text = "Note";
    const point = visibleCanvasCentre();
    noteCreationPending.current = true;
    setAddingNote(true);
    setContextMenu(null);
    const selectNote = () => {
      select(null);
      setNoteSelection({ scope: destination.stamp.session + ":" + destination.diagramId, id });
    };
    try {
      await placeWithFrame(destination.stamp, {
        type: "addDiagramNote",
        diagramId: destination.diagramId,
        note: { id, text, ...point },
      });
      if (!stillOnDrawing(destination)) return;
      selectNote();
      const accepted = await port.read();
      if (
        !stillOnDrawing(destination) ||
        accepted.session !== destination.stamp.session ||
        accepted.revision !== destination.stamp.revision + 1 ||
        !accepted.model?.diagrams
          .find((diagram) => diagram.id === destination.diagramId)
          ?.notes?.some((note) => note.id === id && note.text === text)
      )
        return;
      beginInlineText({ kind: "note", id }, text, {
        session: accepted.session,
        revision: accepted.revision,
      });
      say("Sticky note added. Edit its text on the canvas.");
    } catch (problem) {
      say(notice(problem));
    } finally {
      noteCreationPending.current = false;
      setAddingNote(false);
    }
  }

  async function submitAnnotation(event: React.FormEvent) {
    event.preventDefault();
    const form = annotationForm;
    const value = form?.value.trim();
    if (!form || !value || annotationPending.current) return;
    annotationPending.current = true;
    setAnnotationBusy(true);
    try {
      if (!stillOnDrawing(form))
        throw new Error("The drawing changed. Reopen the dialog to try again.");
      requireCurrent(view, form.stamp);
      await placeWithFrame(form.stamp, {
        type: "addVisualGroup",
        diagramId: form.diagramId,
        group: { id: suggestedId(model, value), label: value, members: form.members },
      });
      setAnnotationForm(null);
    } catch (error) {
      setAnnotationForm({ ...form, error: notice(error) });
    } finally {
      annotationPending.current = false;
      setAnnotationBusy(false);
    }
  }

  function pickVisualGroup(id: string) {
    if (!canActOnCanvas) return;
    const group = drawing.visualGroups?.find((g) => g.id === id);
    if (!group) return;
    const last = group.members.at(-1);
    setSelection(last ? { kind: "diagram-item", id: last } : null);
    setKeySelection(null);
    setNoteSelection(null);
    setGroup([...group.members]);
  }

  function openVisualGroupMenu(groupId: string, anchor: Point | null, trigger: SVGGElement) {
    if (!canActOnCanvas) return;
    showContextMenu(
      {
        kind: "visual-group",
        groupId,
        anchor,
        diagramId: current,
        stamp: { session: view.session, revision: view.revision },
      },
      trigger,
    );
  }

  async function ungroupVisualSelection() {
    const menu = visualGroupMenu;
    if (!menu) return;
    dismissContextMenu();
    try {
      if (!stillOnDrawing(menu)) return;
      requireCurrent(view, menu.stamp);
      await port.edit(menu.stamp, {
        type: "removeVisualGroup",
        diagramId: menu.diagramId,
        groupId: menu.groupId,
      });
    } catch (error) {
      if (stillOnDrawing(menu)) say(notice(error));
    }
  }

  function chooseDrawingCreation(openForm: () => void) {
    if (!contextMenu || !canCreateDrawing) return;
    try {
      requireCurrent(view, contextMenu.stamp);
    } catch (error) {
      dismissContextMenu();
      say(notice(error));
      return;
    }
    drawingCreationInvoker.current = contextMenuTrigger.current;
    contextMenuTrigger.current = null;
    setContextMenu(null);
    openForm();
  }

  function finishDrawingCreation(restore: boolean) {
    const trigger = drawingCreationInvoker.current;
    drawingCreationInvoker.current = null;
    if (restore) {
      requestAnimationFrame(() =>
        (trigger?.isConnected ? trigger : (navigatorButton.current ?? viewport.current))?.focus({
          preventScroll: true,
        }),
      );
    }
  }

  function cancelLandscapeForm() {
    if (landscapeBusy) return;
    finishDrawingCreation(true);
    setLandscapeForm(null);
  }

  function cancelDynamicForm() {
    if (dynamicBusy) return;
    setDynamicForm(null);
    finishDrawingCreation(true);
  }

  /* ---- landscape maintenance (archie #13) ---- */
  // Create starts with a title. Delete is immediate and
  // undoable (the model retires the view, never its elements).
  function openNewLandscape() {
    setLandscapeError("");
    setLandscapeForm({ mode: "create", title: "" });
  }
  // Deployment creation (archie #16, feature :3): the environment name IS the
  // diagram title, so the form carries only the title.
  function openNewDeployment() {
    setLandscapeError("");
    setLandscapeForm({ mode: "create-deployment", title: "" });
  }
  async function removeLandscape(diagramId: string) {
    const title = model.diagrams.find((d) => d.id === diagramId)?.title ?? diagramId;
    try {
      await port.edit(view, { type: "deleteDiagram", diagramId });
      say("Deleted " + title);
    } catch (ex) {
      say(notice(ex));
    }
  }
  async function submitLandscape(e: FormEvent) {
    e.preventDefault();
    if (!landscapeForm || landscapeBusy) return;
    const title = landscapeForm.title.trim();
    if (!title) {
      setLandscapeError("Name the landscape.");
      return;
    }
    setLandscapeBusy(true);
    try {
      // The new view's deterministic id is computed BEFORE the edit — while it
      // is still free — so the created view lands on exactly this id and the
      // author navigates straight into it (archie #76).
      const targetId = suggestedId(model, title);
      if (landscapeForm.mode === "create") {
        await port.edit(view, { type: "addLandscape", title });
        say("Created landscape " + title);
        selectDiagram(targetId);
      } else {
        await port.edit(view, { type: "addDeployment", title });
        say("Created deployment diagram " + title);
        selectDiagram(targetId);
      }
      setLandscapeForm(null);
      finishDrawingCreation(false);
    } catch (ex) {
      setLandscapeError(notice(ex));
    } finally {
      setLandscapeBusy(false);
    }
  }
  /* ---- dynamic-diagram maintenance (archie #14/#15, ADR 0010) ---- */
  // Creation fixes the style: the form offers numbered arrows or sequence — the
  // choice is made once and never converted afterwards (feature :8). The
  // participants and steps are authored on the new view afterwards.
  function openNewDynamic() {
    setDynamicError("");
    setDynamicForm({ title: "", style: "numbered" });
  }
  async function submitDynamic(e: FormEvent) {
    e.preventDefault();
    if (!dynamicForm || dynamicBusy) return;
    const title = dynamicForm.title.trim();
    if (!title) {
      setDynamicError("Name the dynamic diagram.");
      return;
    }
    setDynamicBusy(true);
    try {
      // Navigate into the created view straight away (archie #76): the
      // deterministic id is computed before the edit while it is still free.
      const targetId = suggestedId(model, title);
      await port.edit(view, {
        type: "addDynamic",
        title,
        style: dynamicForm.style,
      });
      say("Created dynamic diagram " + title);
      selectDiagram(targetId);
      setDynamicForm(null);
      finishDrawingCreation(false);
    } catch (ex) {
      setDynamicError(notice(ex));
    } finally {
      setDynamicBusy(false);
    }
  }
  // The numbered step menu captures a stamp revalidated before every write.
  function openStepMenu(stepId: string, anchor: Point | null) {
    showContextMenu({
      kind: "step",
      stepId,
      anchor,
      stamp: { session: view.session, revision: view.revision },
      diagramId: current,
    });
  }
  // One guarded write for the menu's actions: revalidate the captured stamp and
  // diagram, dispatch, announce. A stale menu closes and explains.
  async function stepAction(command: (diagramId: string) => Intent, announcement: string) {
    const menu = stepMenu;
    if (!menu) return;
    try {
      if (current !== menu.diagramId)
        throw new Error("The drawing changed. Review the current drawing and try again.");
      requireCurrent(view, menu.stamp);
    } catch (ex) {
      setContextMenu(null);
      say(notice(ex));
      return;
    }
    setContextMenu(null);
    try {
      await port.edit(menu.stamp, command(menu.diagramId));
      say(announcement);
    } catch (ex) {
      say(notice(ex));
    }
  }
  // Reorder one step within the interaction order (feature :43): the participants
  // never move — only the steps array changes.
  function moveStep(stepId: string, before: string | null) {
    void stepAction(
      (diagramId) => ({ type: "moveStep", diagramId, stepId, before }),
      "Reordered the interaction.",
    );
  }
  // Delete one step of several between the same participants (feature :62): the
  // step leaves this diagram only; its participants remain. Undo is the recovery
  // route — deletion is immediate, like the landscape delete.
  function deleteStep(stepId: string) {
    void stepAction(
      (diagramId) => ({ type: "deleteStep", diagramId, stepId }),
      "Deleted the step.",
    );
  }
  /* ---- deployment instances (archie #17): right-click menu on an instance ---- */
  // Open the deployment instance menu at the client-space anchor.
  function openInstanceMenu(instanceId: string, anchor: Point | null) {
    showContextMenu({
      kind: "instance",
      instanceId,
      anchor,
      stamp: { session: view.session, revision: view.revision },
      diagramId: current,
    });
  }
  // One guarded write for the menu's actions (mirrors stepAction): revalidate
  // the captured stamp and diagram, dispatch, announce. A stale menu closes and
  // explains.
  async function instanceAction(command: (diagramId: string) => Intent, announcement: string) {
    const menu = instanceMenu;
    if (!menu) return false;
    try {
      if (current !== menu.diagramId)
        throw new Error("The drawing changed. Review the current drawing and try again.");
      requireCurrent(view, menu.stamp);
    } catch (ex) {
      setContextMenu(null);
      say(notice(ex));
      return false;
    }
    setContextMenu(null);
    try {
      await port.edit(menu.stamp, command(menu.diagramId));
      say(announcement);
      return true;
    } catch (ex) {
      say(notice(ex));
      return false;
    }
  }
  // Set the replica count (feature :52/:59): editInstance changes the count
  // only — the reference to the shared element is fixed at placement. The form
  // lives in the menu itself; this commits it.
  function setInstanceCount(instanceId: string, count: number) {
    const inst = (drawing.instances ?? []).find((i) => i.id === instanceId);
    if (!inst) return;
    void instanceAction(
      (diagramId) => ({
        type: "editInstance",
        diagramId,
        instance: { ...inst, count },
      }),
      "Set the replica count to " + count + ".",
    );
  }
  // Delete one instance (feature :77): the instance leaves this diagram only;
  // the shared element and every other placement remain. Undo is the recovery
  // route — deletion is immediate, like the step delete.
  async function deleteInstance(instanceId: string) {
    const menu = instanceMenu;
    if (!menu || draft || labelEdit || confirm) return;
    if (
      (await instanceAction(
        (diagramId) => ({ type: "deleteInstance", diagramId, instanceId }),
        "Removed the instance from this drawing.",
      )) &&
      stillOnDrawing(menu)
    ) {
      setRemovalSettled(menu);
    }
  }
  function drawingName(target: DrawingTextTarget) {
    const id =
      target.kind === "instance-name"
        ? drawing.instances?.find((instance) => instance.id === target.id)?.element
        : drawing.placements.find((placement) => placement.element === target.id)?.element;
    return model.elements.find((element) => element.id === id)?.name;
  }

  // Inline text drafts capture the drawing and revision at entry.
  function openLabelEdit(target: DrawingTextTarget) {
    if (
      labelEditRef.current ||
      labelPending.current ||
      draft ||
      arm ||
      nav ||
      confirm ||
      propertiesApplyPending.current ||
      canvasGesture.has() ||
      view.switching
    )
      return;
    const text =
      target.kind === "note"
        ? drawing.notes?.find((note) => note.id === target.id)?.text
        : target.kind === "name" || target.kind === "instance-name"
          ? drawingName(target)
          : target.kind === "step"
            ? drawing.steps?.find((step) => step.id === target.id)?.label
            : drawing.relationships.includes(target.id)
              ? model.relationships.find((arrow) => arrow.id === target.id)?.label
              : undefined;
    if (text === undefined) return;
    if (target.kind === "note") pickNote(target.id);
    else if (target.kind === "step" || target.kind === "instance-name")
      select({ kind: target.kind === "step" ? "step" : "instance", id: target.id });
    else select(target.id);
    beginInlineText(target, text, { session: view.session, revision: view.revision });
  }

  function beginInlineText(target: DrawingTextTarget, text: string, stamp: Stamp) {
    const edit: LabelEdit = { ...target, text, initial: text, stamp, diagramId: current };
    labelEditRef.current = edit;
    setLabelEdit(edit);
    setContextMenu(null);
    if (target.kind !== "note") {
      requestAnimationFrame(() => {
        labelField.current?.focus();
        labelField.current?.select();
      });
    }
  }

  async function saveDrawingText(
    target: DrawingTextTarget & Pick<ContextMenuTarget, "diagramId" | "stamp">,
    input: string,
  ) {
    if (!stillOnDrawing(target))
      throw Error("The drawing changed. Review the current drawing and try again.");
    requireCurrent(view, target.stamp);
    if (target.kind === "name" || target.kind === "instance-name") {
      const name = input.trim();
      if (!name) throw Error("Enter a shape name.");
      if (drawingName(target) === name) return;
      await port.edit(target.stamp, {
        type: "renameElement",
        diagramId: target.diagramId,
        target:
          target.kind === "instance-name" ? { instanceId: target.id } : { elementId: target.id },
        name,
      });
    } else if (target.kind === "note") {
      const text = input.trim();
      const note = drawing.notes?.find((item) => item.id === target.id);
      if (!note) throw Error("This note is no longer on the drawing.");
      if (!text) throw Error("Enter some text for the sticky note.");
      if (text === note.text) return;
      await port.edit(target.stamp, {
        type: "editDiagramNote",
        diagramId: target.diagramId,
        noteId: target.id,
        text,
      });
    } else if (target.kind === "arrow") {
      const arrow = model.relationships.find((arrow) => arrow.id === target.id);
      if (!arrow || arrow.label === input || !drawing.relationships.includes(target.id)) return;
      await port.edit(target.stamp, {
        type: "editArrow",
        diagramId: target.diagramId,
        arrow: { ...arrow, label: input },
      });
    } else {
      const step = drawing.steps?.find((step) => step.id === target.id);
      if (!step || step.label === input) return;
      await port.edit(target.stamp, {
        type: "editStep",
        diagramId: target.diagramId,
        step: { ...step, label: input },
      });
    }
  }
  function updateInlineText(text: string) {
    const edit = labelEditRef.current;
    if (!edit) return;
    labelEditRef.current = { ...edit, text };
    setLabelEdit(labelEditRef.current);
  }

  function finishLabelEdit(commit: boolean, returnFocus: boolean) {
    const edit = labelEditRef.current;
    if (!edit) return;
    labelEditRef.current = null;
    setLabelEdit(null);
    if (returnFocus)
      itemFocus(
        edit.id,
        edit.kind === "step" ? "step" : edit.kind === "instance-name" ? "instance" : undefined,
      );
    if (!commit || edit.text === edit.initial) return;
    labelPending.current = true;
    setLabelSaving(true);
    void saveDrawingText(edit, edit.text)
      .catch((error) => say(notice(error)))
      .finally(() => {
        labelPending.current = false;
        setLabelSaving(false);
      });
  }
  function cancelLabelEdit() {
    finishLabelEdit(false, true);
  }
  const arrowPointMoveAllowed =
    !labelSaving &&
    drawing.kind !== "dynamic" &&
    !draft &&
    !arm &&
    !nav &&
    !confirm &&
    !labelEdit &&
    !contextMenu &&
    !waiting;

  function startArrowPointMove(
    arrowId: string,
    kind: "label" | "bend" | "curve" | "anchor" = "label",
  ) {
    if (labelPending.current) return false;
    return (
      !arrowLayoutMovePending.current &&
      drawing.relationships.includes(arrowId) &&
      canvasGesture.begin(view, current, { kind, id: arrowId })
    );
  }

  async function saveArrowLayoutMove(
    arrowId: string,
    kind: "label" | "bend" | "curve" | "anchor",
    layout: ArrowLayoutPatch | null,
    message: string,
  ) {
    const capture = canvasGesture.take({ kind, id: arrowId });
    if (!capture || arrowLayoutMovePending.current || !layout) return;
    const arrow = model.relationships.find((candidate) => candidate.id === arrowId);
    if (!arrow || !stillOnDrawing(capture)) return;
    arrowLayoutMovePending.current = true;
    try {
      requireGestureDestination(view, current, capture);
      await placeWithFrame(capture.stamp, {
        type: "editArrow",
        diagramId: capture.diagramId,
        arrow,
        layout:
          kind === "label"
            ? layout
            : projectConnectorEdit(model, drawing, scene, arrowId, layout).layout,
      });
      if (!stillOnDrawing(capture)) return;
      select(arrowId);
      say(message);
    } catch (error) {
      if (stillOnDrawing(capture)) say(notice(error));
    } finally {
      arrowLayoutMovePending.current = false;
    }
  }

  function commitArrowPointMove(
    arrowId: string,
    position: Point | null,
    kind: "label" | "bend" = "label",
    slot?: ElbowSlot,
  ) {
    if (kind === "label")
      return saveArrowLayoutMove(arrowId, kind, { label: position }, "Moved relationship label.");
    const existing =
      slot && drawing.arrowLayouts?.find((layout) => layout.arrow === arrowId)?.bends?.[slot];
    return saveArrowLayoutMove(
      arrowId,
      kind,
      slot && (existing || position)
        ? { bends: { [slot]: position ? { ...position, free: true } : null } }
        : null,
      position ? "Moved connector elbow." : "Reset connector elbow.",
    );
  }

  function commitArrowCurveMove(arrowId: string, position: Point | null) {
    const existing = drawing.arrowLayouts?.find((layout) => layout.arrow === arrowId)?.curve;
    return saveArrowLayoutMove(
      arrowId,
      "curve",
      position || existing ? { curve: position ? clampCurvePoint(position) : null } : null,
      position ? "Reshaped connector curve." : "Reset connector curve.",
    );
  }

  function commitArrowAnchorMove(
    arrowId: string,
    anchor: ArrowAnchor | null,
    slot: ArrowEndpointSlot,
  ) {
    const existing = drawing.arrowLayouts?.find((layout) => layout.arrow === arrowId)?.anchors?.[
      slot
    ];
    const unchanged = existing?.side === anchor?.side && existing?.offset === anchor?.offset;
    return saveArrowLayoutMove(
      arrowId,
      "anchor",
      unchanged ? null : { anchors: { [slot]: anchor } },
      anchor
        ? `Arrow ${slot} attached to the ${anchor.side} side.`
        : `Arrow ${slot} attachment is automatic.`,
    );
  }

  async function apply(e: FormEvent) {
    e.preventDefault();
    if (draft?.type === "element" && draft.old) {
      commitShape();
      return;
    }
    if (draft?.type === "arrow" && draft.old) {
      commitArrowProperties();
      return;
    }
    if (!draft || !changed || propertiesApplyPending.current) return;
    let command: Intent;
    let id: string;
    if (draft.type === "element") {
      const { item, old, position, focal, size, alignment } = draft;
      id = item.id;
      const duplicate = [...model.elements, ...model.diagrams, ...model.relationships].some(
        (v) => v.id === id && v.id !== old,
      );
      if (!id.trim() || id !== id.trim() || duplicate) {
        setErr(
          duplicate
            ? "That identifier is already used."
            : "Enter a non-blank identifier without surrounding spaces.",
        );
        panel.current?.querySelector<HTMLInputElement>('[name="identifier"]')?.focus();
        return;
      }
      command = old
        ? {
            type: "editElement",
            previousId: old,
            diagramId: current,
            element: item,
            position,
            focal,
            ...(size && item.kind === "container" ? { size } : {}),
            ...(alignment ? { alignment } : {}),
          }
        : {
            type: "addElement",
            diagramId: current,
            element: item,
            position,
            focal,
            ...(alignment ? { alignment } : {}),
          };
    } else {
      // Identifier (archie #8, D7, create mode only): trimmed; blank falls
      // back to the existing suggestedId path; validation mirrors the element
      // form exactly (model-wide duplicate, surrounding spaces). Edit mode
      // keeps the id immutable and never reaches this input.
      const raw = draft.identifier;
      const identifier = raw.trim();
      if (raw !== identifier && identifier !== "") {
        setErr("Enter a non-blank identifier without surrounding spaces.");
        panel.current?.querySelector<HTMLInputElement>('[name="identifier"]')?.focus();
        return;
      }
      if (
        identifier !== "" &&
        [...model.elements, ...model.diagrams, ...model.relationships].some(
          (v) => v.id === identifier,
        )
      ) {
        setErr("That identifier is already used.");
        panel.current?.querySelector<HTMLInputElement>('[name="identifier"]')?.focus();
        return;
      }
      id = identifier || suggestedId(model, draft.label || "arrow");
      // Blank-after-trim protocol normalises to omission everywhere (D6):
      // the intent never carries protocol: "". Edit mode carries the existing
      // arrow's protocol through the full-object replacement.
      const protocol = draft.protocol.trim();
      command = {
        type: "addArrow",
        diagramId: current,
        arrow: {
          id,
          source: draft.from,
          target: draft.to,
          label: draft.label,
          ...(protocol ? { protocol } : {}),
        },
      };
    }
    setPlacementFrame(null);
    propertiesApplyPending.current = true;
    setWaiting(true);
    try {
      await port.edit(stamp.current, command);
      setDraft(null);
      setChanged(false);
      select(id);
      setErr("");
      say("Selected " + (draft.type === "element" ? draft.item.name : draft.label));
      itemFocus(id);
    } catch (ex) {
      setErr(notice(ex));
    } finally {
      propertiesApplyPending.current = false;
      sharedEditPending.current = false;
      setWaiting(false);
    }
  }
  const drawingExport = useDrawingExport({
    port,
    model,
    diagram: drawing,
    theme,
    revision: view.revision,
    blocked: view.switching || view.phase !== "ready",
    onFinish(saved) {
      if (saved) say("Exported " + saved + ".");
      focus(fileButton.current);
    },
  });
  const [dismissed, setDismissed] = useState<View | null>(null);
  const [dismissedConflict, setDismissedConflict] = useState("");
  const conflictKey = view.fileConflict ? view.session + ":" + view.message : "";
  // Do not stack a file warning over an authored form. Inline and Properties
  // edits are not yet in the authority's dirty state, so don't let Reload
  // switch sessions until the author has applied or cancelled them.
  const deferConflictAlert = Boolean(
    view.fileConflict &&
    (confirm ||
      labelEdit ||
      deleteArrowId ||
      (narrow && nav) ||
      landscapeForm ||
      dynamicForm ||
      relocation ||
      drawingExport.isOpen ||
      annotationForm ||
      modelDeletion),
  );
  const unappliedEdit = Boolean(
    changed || waiting || labelEdit || labelSaving || propertiesApplyPending.current,
  );
  const fileAlertVisible =
    !deferConflictAlert &&
    view.message &&
    (conflictKey ? conflictKey !== dismissedConflict : view !== dismissed);
  // Close or Escape on the file-problem alert reuses the Return-to-drawing
  // cleanup: the dismissed view is remembered, stale errors clear, the draft
  // is untouched, and focus lands back on the selected item or the canvas.
  const dismissFileAlert = () => {
    setDismissed(view);
    if (conflictKey) setDismissedConflict(conflictKey);
    setErr("");
    if (selectedStepId) itemFocus(selectedStepId, "step");
    else if (selectedInstanceId) itemFocus(selectedInstanceId, "instance");
    else if (selected) itemFocus(selected);
    else viewport.current?.focus();
  };
  const state =
    view.phase === "checking"
      ? "Checking save result…"
      : view.phase === "saving"
        ? "Saving…"
        : view.phase === "unresolved"
          ? "Save unresolved"
          : view.recoveryStatus === "unsaved"
            ? "Unsaved locally"
            : view.recoveryStatus === "checkpoint-only"
              ? "Pending · offline reopening unavailable"
              : view.recoveryStatus === "pending"
                ? "Pending in this browser"
                : view.fileConflict
                  ? "Autosave paused: file changed on disk"
                  : view.dirty
                    ? view.path
                      ? "Unsaved changes"
                      : "Unsaved"
                    : "Saved";
  const retryFileSave = port.files?.retrySave;
  const canRetryFileSave =
    retryFileSave &&
    view.fileRecovery === "save" &&
    view.problem === "save" &&
    !view.fileConflict &&
    view.phase === "ready" &&
    !view.switching;
  const retrySave = () => {
    if (!canRetryFileSave) return;
    setErr("");
    retryFileSave().catch((e) => setErr(notice(e)));
  };
  const save = (another = false) => {
    setErr("");
    port.files
      ?.save(another)
      .catch((e) => {
        if (!(e instanceof SavePickerCancelled)) setErr(notice(e));
      })
      .finally(() => focus(fileButton.current));
  };
  // History toolbar (archie #7): step the active model's undo/redo history. The
  // action is named in the accessible label and announced after the step; a
  // failure routes through the shared error path like every other command.
  const runHistory = (kind: "undo" | "redo") => {
    if (
      draft ||
      labelPending.current ||
      propertiesApplyPending.current ||
      diagramPropertyWrite.current
    )
      return;
    setPlacementFrame(null);
    const label = kind === "undo" ? view.undoLabel : view.redoLabel;
    setErr("");
    port[kind]()
      .then(() => say((kind === "undo" ? "Undid " : "Redid ") + label))
      .catch((e) => setErr(notice(e)));
  };
  useEffect(() => {
    if (!port.files) return;
    const handle = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (
          !view.switching &&
          view.phase === "ready" &&
          (!port.confirmNewModel || !document.querySelector("dialog[open]"))
        )
          save();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [port, view.phase, view.switching]);
  const inspectorSelection = inspectSelection(model, drawing, scene, selection);
  const selectedCard = inspectorSelection.kind === "item" ? inspectorSelection.card : undefined;
  const selectedInstance =
    inspectorSelection.kind === "item" ? inspectorSelection.instance : undefined;
  const selectedStep = inspectorSelection.kind === "step" ? inspectorSelection.step : undefined;
  // Which surface the open inline label form edits (name vs label), for its
  // accessible name and field label.
  const interactionToolLabel =
    drawing.kind !== "dynamic" ? "Arrow" : drawing.style === "sequence" ? "Message" : "Step";
  // An untouched docked inspector reads the current model. Only an actual
  // edit owns the canvas and captures a revision to submit against.
  const formDraft =
    draft ??
    (!arm && !arrowWriting && !addingShape && activeGroup.length < 2 && selected
      ? propertiesFor(selected)
      : null);
  const editProperties = formDraft && (
    <PropertiesEditForm
      model={model}
      drawing={drawing}
      scene={scene}
      selection={inspectorSelection}
      formDraft={formDraft}
      panel={panel}
      narrow={narrow}
      isEditing={!!draft}
      waiting={waiting}
      changed={changed}
      err={err}
      themeInk={theme.cssVars["--archie-ink"]}
      arrowError={
        arrowPropertiesError?.id === formDraft.old && arrowPropertiesError.diagram === current
          ? arrowPropertiesError.message
          : undefined
      }
      elementName={elementName}
      fieldFocused={(field) => {
        lastField.current = field;
      }}
      commitText={(shown) => {
        if (confirmingShapeDiscard.current) return;
        if (shown.type === "element") commitShape();
        else if (shown.old) commitArrowProperties();
      }}
      apply={apply}
      update={update}
      updateArrow={updateArrow}
      choosePosition={(shown) => {
        if (!draft) {
          update(shown);
          setChanged(false);
        }
        setPlacing(true);
      }}
      dismiss={dismiss}
    />
  );
  function selectDiagram(id: string, origin: "human" | "agent" = "human", editTitle = false) {
    if (
      propertiesApplyPending.current ||
      diagramPropertyWrite.current ||
      navigatorPlacementPending.current ||
      deletionCommits.current
    )
      return;
    if (changed) {
      say("Apply or cancel changes before switching drawings.");
      return;
    }
    if (origin === "human") {
      humanAgentGesture.current++;
      routedView.current = null;
      agentRollback.current = null;
      void localAgent?.navigating(view.session, id).catch(() => {});
    }
    activateDeletionScope(id);
    dismissModelDeletion(false);
    endNavigatorDrag();
    setPlacementFrame(null);
    selectionCache.current.set(current, activeGroup.length > 1 ? null : selection);
    pan.reset();
    zoomAnchor.current = null;
    setZoom(1);
    setPanBounds(null);
    if (id === current) {
      const canvas = viewport.current;
      if (canvas) {
        canvas.scrollLeft = 0;
        canvas.scrollTop = 0;
      }
      fitDiagram("automatic");
    }
    arrivalHighlight.current = returnHighlight(current, id);
    setCurrent(id);
    setDraft(null);
    setDiagramPropertiesFor(editTitle ? view.session + ":" + id : null);
    setTitleFocus((previous) => (editTitle ? (previous ?? 0) + 1 : undefined));
    // A diagram switch ends the armed modes and the anchored label form: the
    // tool disarms and the label form closes, all without writing.
    setArm(null);
    labelEditRef.current = null;
    setLabelEdit(null);
    setRelocation(null);
    setContextMenu(null);
    select(null);
    setNav(false);
    setErr("");
    if (nav && !editTitle) focusDiagramHeading();
    return true;
  }
  useLayoutEffect(() => {
    navigationGate.current = (route, proof) => {
      if (
        view.agentRoute?.token !== route.token ||
        view.session !== route.session ||
        route.from !== current ||
        view.switching ||
        changed ||
        draft ||
        labelEdit ||
        waiting ||
        contextMenu ||
        entryMenu ||
        navigatorElementMenu ||
        relocation ||
        arm ||
        placing ||
        addingShape ||
        navigatorDragging ||
        activeAgentPointers.current.size ||
        canvasGesture.has() ||
        navigatorDrag.current ||
        propertiesApplyPending.current ||
        navigatorPlacementPending.current ||
        deletionCommits.current ||
        document.querySelector("dialog[open]") ||
        !model.diagrams.some((candidate) => candidate.id === route.target)
      )
        return false;
      if (proof) {
        routedView.current = {
          route,
          proof,
          source: {
            drawingId: current,
            zoom,
            left: viewport.current?.scrollLeft ?? 0,
            top: viewport.current?.scrollTop ?? 0,
            bounds: panBounds,
            selection,
            group: [...activeGroup],
          },
        };
        selectDiagram(route.target, "agent");
      }
      return true;
    };
  });
  useEffect(() => {
    const route = view.agentRoute;
    if (!localAgent || !route || triedAgentRoute.current === route.token) return;
    triedAgentRoute.current = route.token;
    if (!navigationGate.current(route)) return;
    const latestHuman = humanAgentGesture.current;
    void (async () => {
      if (
        !(await localAgent.claimRoute(route)) ||
        latestHuman !== humanAgentGesture.current ||
        !navigationGate.current(route)
      )
        return;
      const proof = await localAgent.commitRoute(route);
      if (proof && latestHuman === humanAgentGesture.current) navigationGate.current(route, proof);
    })().catch(() => {});
  }, [localAgent, view.agentRoute]);

  function selectNavigatorElement(elementId: string) {
    const local =
      scene.cards.some((card) => card.item.id === elementId) ||
      scene.ghosts.some((card) => card.item.id === elementId);
    const instance = scene.instanceCards.find((card) => card.item.id === elementId)?.instance;
    const depiction: CanvasSelection | null = local
      ? { kind: "diagram-item", id: elementId }
      : instance
        ? { kind: "instance", id: instance.id }
        : null;
    if (!depiction) return;
    if (
      shapeWrite.current &&
      !shapeWrite.current.pendingSelection &&
      selection?.kind === depiction.kind &&
      selection.id === depiction.id
    )
      return;
    if (deferSelectionForShape(() => revealNavigatorElement(elementId, depiction))) return;
    if (draft || labelEdit) {
      say("Finish or cancel the active edit before inspecting another element.");
      return;
    }
    revealNavigatorElement(elementId, depiction);
  }

  function revealNavigatorElement(elementId: string, depiction: CanvasSelection) {
    select(depiction);
    const selector =
      depiction.kind === "instance"
        ? "[data-instance]"
        : "[data-element]:not([data-instance]), [data-ghost]";
    const card = [...(viewport.current?.querySelectorAll(selector) ?? [])].find(
      (element) =>
        (element.getAttribute("data-instance") ??
          element.getAttribute("data-element") ??
          element.getAttribute("data-ghost")) === depiction.id,
    );
    card?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    say("Selected " + elementName(elementId));
  }

  function openNavigatorDrawingAt(diagramId: string, elementId: string) {
    if (draft || labelEdit) {
      say("Finish or cancel the active edit before inspecting another element.");
      return;
    }
    if (diagramId !== current) {
      if (!selectDiagram(diagramId)) return;
      navigatorSelection.current = elementId;
    } else {
      if (nav) setNav(false);
      select(elementId);
      itemFocus(elementId);
    }
    say("Selected " + elementName(elementId));
  }

  function openNavigatorElement(elementId: string) {
    const element = model.elements.find((item) => item.id === elementId);
    const home = element && placementHomeId(model, element.id, element.kind);
    if (home) openNavigatorDrawingAt(home, elementId);
    else say("No parent drawing for " + elementName(elementId) + ".");
  }

  // Return highlights (plan Task 7 Step 4). One-level return highlights the
  // element whose diagram was drilled into; a multi-level jump highlights the
  // element placed on the destination whose child view is the next diagram in
  // the trail. Anything that is not an ancestor (a drill-down) highlights
  // nothing.
  function returnHighlight(originId: string, targetId: string): string | null {
    const trail = breadcrumbTrail(model, originId);
    const index = trail.findIndex((d) => d.id === targetId);
    if (index === -1 || index >= trail.length - 1) return null;
    const owner = placementOwnerId(model, trail[index + 1]);
    return owner && trail[index].placements.some((placement) => placement.element === owner)
      ? owner
      : null;
  }
  // Canvas drill: same navigation path as the navigator so Task 7's
  // breadcrumb/viewport logic applies to both entry points. The M2 focus
  // contract: a canvas drill moves focus to the new drawing's heading (the
  // canvas title), matching the navigator-dialog path's focus in
  // selectDiagram. Dock navigation keeps focus on its entry — the entry
  // stays visible and aria-current marks the switch.
  function drill(diagramId: string) {
    selectDiagram(diagramId);
    focusDiagramHeading();
  }
  // Expand (archie #8, N3/N4): double-clicking an expandable element that has
  // no child diagram creates it as a recorded, undoable edit on the existing
  // pipeline (authority checks, revision bump, dirty, autosave re-arm, history)
  // and then activates the new view inline. The target is the deterministic
  // child diagram id (expandDiagramId) computed at double-click time — while
  // it is still free — so the created view lands on exactly this id and no
  // queue or post-edit resolve effect is needed (n1). On failure the model's
  // explanation is announced and nothing navigates.
  async function expand(elementId: string) {
    if (waiting || draft) return;
    const name = model.elements.find((e) => e.id === elementId)?.name ?? elementId;
    // Computed before the edit: the deterministic id is still free here.
    const targetId = expandDiagramId(model, elementId);
    try {
      // The stamp is captured at the gesture, not from the draft form's ref:
      // expansion never opens a form, and a second expansion while the first
      // is still the latest revision would otherwise fail the worker's
      // requireCurrent check (same pattern as the move and palette gestures).
      await port.edit(
        { session: view.session, revision: view.revision },
        {
          type: "expandElement",
          diagramId: current,
          elementId,
        },
      );
      selectDiagram(targetId);
      say("Expanded " + name + ".");
    } catch (ex) {
      say(notice(ex));
    }
  }
  function moveContextMenuFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
    ];
    const index = items.findIndex((item) => item === document.activeElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    items[(index + delta + items.length) % items.length]?.focus();
  }

  function renderNavigatorDrawingMenu() {
    if (!entryMenu && !navigatorBackgroundMenu) return null;
    const d = entryMenu && model.diagrams.find((diagram) => diagram.id === entryMenu.diagramId);
    if (entryMenu && !d) return null;
    const maintainable =
      d?.kind === "landscape" || d?.kind === "dynamic" || d?.kind === "deployment";
    // C4 landscape and deployment describe a model/system scope. Dynamic views
    // also make sense at container and component level. This gates menu access,
    // not ownership of the new drawing.
    const creationScope = navigatorBackgroundMenu
      ? "context"
      : entryMenu?.diagramRow
        ? d?.kind
        : null;
    const modelLevel = canCreateDrawing && creationScope === "context";
    const dynamicAllowed =
      modelLevel ||
      (canCreateDrawing && (creationScope === "container" || creationScope === "component"));
    return (
      <div
        ref={contextMenuRoot}
        tabIndex={-1}
        className="step-menu"
        role="menu"
        aria-label={d ? "Diagram " + d.title : "Model navigator"}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            dismissContextMenu();
          } else moveContextMenuFocus(event);
        }}
      >
        {d &&
          (maintainable ? (
            <>
              <button role="menuitem" onClick={renameFromEntryMenu}>
                Rename…
              </button>
              <button role="menuitem" onClick={deleteFromEntryMenu}>
                Delete
              </button>
            </>
          ) : (
            <button
              role="menuitem"
              onClick={() => {
                if (d.id !== current || nav) selectDiagram(d.id);
                if (!nav) dismissContextMenu();
              }}
            >
              Open diagram
            </button>
          ))}
        {d && dynamicAllowed && <hr className="context-menu-divider" role="separator" />}
        {modelLevel && (
          <button role="menuitem" onClick={() => chooseDrawingCreation(openNewLandscape)}>
            New landscape…
          </button>
        )}
        {dynamicAllowed && (
          <button role="menuitem" onClick={() => chooseDrawingCreation(openNewDynamic)}>
            New dynamic diagram…
          </button>
        )}
        {modelLevel && (
          <button role="menuitem" onClick={() => chooseDrawingCreation(openNewDeployment)}>
            New deployment diagram…
          </button>
        )}
      </div>
    );
  }

  function renderNavigatorElementMenu() {
    const menu = navigatorElementMenu;
    if (
      !menu ||
      !canShowNavigatorPlacementMenu(menu.elementId) ||
      !navigatorPlacementAllowed(menu.elementId)
    )
      return null;
    const name = elementName(menu.elementId);
    const action =
      drawing.kind === "deployment" ? "Add instance to this drawing" : "Add to this drawing";
    return (
      <div
        ref={contextMenuRoot}
        tabIndex={-1}
        className="step-menu"
        role="menu"
        aria-label={"Element " + name}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          dismissContextMenu();
        }}
      >
        {canAddFromNavigator(menu.elementId) && (
          <button
            role="menuitem"
            onClick={() =>
              void placeNavigatorElement(menu, visibleCanvasCentre(), contextMenuTrigger.current)
            }
          >
            {action}
          </button>
        )}
        {canRemoveDepiction(drawing, menu.elementId, model) && (
          <button role="menuitem" onClick={() => void removeFromDrawing(menu)}>
            Remove from diagram
          </button>
        )}
      </div>
    );
  }

  async function saveKeyPosition(
    capture: Pick<ContextMenuTarget, "stamp" | "diagramId">,
    position: Point | null,
  ) {
    if (keyMovePending.current || !stillOnDrawing(capture)) return;
    if (position && keyLayout?.x === position.x && keyLayout.y === position.y) return;
    keyMovePending.current = true;
    try {
      requireGestureDestination(view, current, capture);
      await port.edit(capture.stamp, {
        type: "setDiagramKeyPosition",
        diagramId: capture.diagramId,
        position,
      });
      if (stillOnDrawing(capture))
        say(position ? "Moved diagram key." : "Reset diagram key position.");
    } catch (error) {
      if (stillOnDrawing(capture)) say(notice(error));
    } finally {
      keyMovePending.current = false;
    }
  }

  function openDiagramKeyMenu(anchor: Point, trigger: SVGGElement) {
    if (!showKey || !appearanceAvailable() || metadataPending.current || keyMovePending.current)
      return;
    showContextMenu(
      {
        kind: "diagram-key",
        anchor,
        diagramId: current,
        stamp: { session: view.session, revision: view.revision },
      },
      trigger,
    );
  }

  function pickDiagramKey() {
    if (!showKey || !canActOnCanvas || modelDeletion) return;
    if (deferSelectionForShape(pickDiagramKey)) return;
    select(null);
    setDiagramPropertiesFor(null);
    setKeySelection(noteScope);
    if (!narrow && !rightVisible) toggleRight();
    say("Selected diagram key.");
  }

  function editDiagramProperty(property: DiagramProperty): Promise<Stamp> {
    return new Promise((resolve, reject) => {
      const queued = { ...property, resolve, reject };
      const pending = diagramPropertyWrite.current;
      if (pending?.diagramId === drawing.id && pending.stamp.session === view.session) {
        pending.queued.push(queued);
        return;
      }
      if (!appearanceAvailable() || metadataPending.current) {
        reject(new Error("Finish the current action before editing diagram properties."));
        return;
      }
      const job: DiagramPropertyWrite = {
        diagramId: drawing.id,
        stamp: { session: view.session, revision: view.revision },
        queued: [queued],
      };
      diagramPropertyWrite.current = job;
      metadataPending.current = true;
      void (async () => {
        let accepted = view;
        const written = new Map<string, string>();
        try {
          while (job.queued.length) {
            const next = job.queued[0];
            if (!stillOnDrawing(job)) throw new Error("The drawing changed. Try the edit again.");
            requireCurrent(accepted, job.stamp);
            const currentDrawing = accepted.model?.diagrams.find(
              (item) => item.id === job.diagramId,
            );
            if (!currentDrawing) throw new Error("The drawing no longer exists.");
            if (next.field === "keyVisible") {
              if (diagramKeyVisible(currentDrawing) !== next.value) {
                await port.edit(job.stamp, {
                  type: "setDiagramKeyVisibility",
                  diagramId: job.diagramId,
                  visible: next.value,
                });
                job.stamp = { ...job.stamp, revision: job.stamp.revision + 1 };
              }
            } else if (next.field === "keyContent") {
              const stored = keyFieldValue(currentDrawing.key, next.keyField);
              const field = "diagramKey:" + next.keyField;
              if (stored !== next.value) {
                if (stored !== next.before && written.get(field) !== stored)
                  throw new Error("The diagram key changed. Try the edit again.");
                const key = {
                  explanations: { ...currentDrawing.key?.explanations },
                  notes: currentDrawing.key?.notes ?? [],
                };
                if (next.keyField === "notes") key.notes = keyNotes(next.value);
                else if (next.value) key.explanations[next.keyField] = next.value;
                else delete key.explanations[next.keyField];
                await port.edit(job.stamp, {
                  type: "setDiagramKey",
                  diagramId: job.diagramId,
                  key,
                });
                written.set(field, next.value);
                job.stamp = { ...job.stamp, revision: job.stamp.revision + 1 };
              }
            } else {
              const stored = currentDrawing[next.field] ?? "";
              if (stored !== next.value) {
                if (stored !== next.before && written.get(next.field) !== stored)
                  throw new Error("The diagram details changed. Try the edit again.");
                await port.edit(job.stamp, {
                  type: "setDiagramDetails",
                  diagramId: job.diagramId,
                  title: currentDrawing.title,
                  scopeText: currentDrawing.scopeText ?? "",
                  [next.field]: next.value,
                });
                written.set(next.field, next.value);
                job.stamp = { ...job.stamp, revision: job.stamp.revision + 1 };
              }
            }
            job.queued.shift();
            next.resolve(job.stamp);
            if (job.queued.length) accepted = await port.read();
          }
        } catch (error) {
          for (const change of job.queued.splice(0)) change.reject(error);
        } finally {
          diagramPropertyWrite.current = null;
          metadataPending.current = false;
        }
      })();
    });
  }

  function setDiagramKeyVisible(visible: boolean) {
    const previous = keyPreviewRef.current;
    const shown =
      previous?.stamp.session === view.session && previous.diagramId === drawing.id
        ? previous.visible
        : diagramKeyVisible(drawing);
    if (visible === shown) return;
    const settled = editDiagramProperty({ field: "keyVisible", value: visible }).catch((error) => {
      say(notice(error));
      return null;
    });
    const change = {
      stamp: { session: view.session, revision: view.revision },
      diagramId: drawing.id,
      visible,
      settled,
    };
    keyPreviewRef.current = change;
    keyVisibilityReceipt.current = change;
    setKeyPreview(change);
    void settled.then((accepted) => {
      if (!accepted && keyVisibilityReceipt.current === change) keyVisibilityReceipt.current = null;
      if (keyPreviewRef.current !== change) return;
      keyPreviewRef.current = null;
      setKeyPreview(null);
    });
  }

  function pickDiagramTitle() {
    if (!canActOnCanvas || modelDeletion || deferSelectionForShape(pickDiagramTitle)) return;
    select(null);
    setDiagramPropertiesFor(diagramPropertiesId);
    if (!narrow && !rightVisible) toggleRight();
    say("Selected diagram title.");
  }

  function openDiagramTitleMenu(anchor: Point, trigger: SVGGElement) {
    if (!canvasTitle || !appearanceAvailable() || metadataPending.current) return;
    showContextMenu(
      {
        kind: "diagram-title",
        anchor,
        diagramId: current,
        stamp: { session: view.session, revision: view.revision },
      },
      trigger,
    );
  }

  async function editTitleBlock(
    change: { visible?: boolean; position?: Point | null },
    capture = { diagramId: current, stamp: { session: view.session, revision: view.revision } },
  ) {
    if (titleBlockPending.current || metadataPending.current || !stillOnDrawing(capture)) return;
    titleBlockPending.current = true;
    try {
      requireGestureDestination(view, current, capture);
      await port.edit(capture.stamp, {
        type: "setDiagramTitleBlock",
        diagramId: capture.diagramId,
        ...change,
      });
      if (change.visible === true && stillOnDrawing(capture)) pickDiagramTitle();
    } catch (error) {
      if (stillOnDrawing(capture)) say(notice(error));
    } finally {
      titleBlockPending.current = false;
    }
  }

  const sequenceParticipants = drawing.placements.map(({ element: id }) => ({
    id,
    label: elementName(id),
  }));
  const sequenceSteps = (drawing.steps ?? []).map((step, index) => ({
    id: step.id,
    label: `${index + 1}. ${step.label || elementName(step.from) + " → " + elementName(step.to)}`,
  }));
  function pickSequenceItem(id: string) {
    if (!canActOnCanvas || arm) return;
    select(null);
    setSequenceSelection({ scope: noteScope, id });
  }
  async function writeSequence(intent: Intent, next?: () => void) {
    if (!canActOnCanvas || !appearanceAvailable()) return;
    const stamp = { session: view.session, revision: view.revision };
    try {
      await port.edit(stamp, intent);
      if (stillOnDrawing({ diagramId: drawing.id, stamp })) next?.();
    } catch (error) {
      setErr(error instanceof Error ? error.message : String(error));
    }
  }
  function uniqueSequenceId(label: string, used: string[]) {
    const base = suggestedId(model, label);
    let id = base;
    for (let n = 2; used.includes(id); n++) id = base + "-" + n;
    return id;
  }
  function addSequenceShape(kind: SequenceItem["kind"], label: string) {
    const id = uniqueSequenceId(
      label,
      (drawing.sequenceItems ?? []).map((item) => item.id),
    );
    const item: SequenceItem = {
      id,
      kind,
      label: kind === "fragment" ? "" : label,
      ...visibleCanvasCentre(),
    };
    if (kind === "fragment") item.operator = "alt";
    if (kind === "termination" || kind === "activation")
      item.participant =
        sequenceParticipants.find(({ id }) => selected === id)?.id ?? sequenceParticipants[0]?.id;
    void writeSequence({ type: "addSequenceItem", diagramId: drawing.id, item }, () =>
      pickSequenceItem(id),
    );
  }
  function addSingleEndpointMessage(messageKind: SequenceMessageKind) {
    if (!singleEndpoint(messageKind)) return;
    const participant =
      sequenceParticipants.find(({ id }) => selected === id)?.id ?? sequenceParticipants[0]?.id;
    if (!participant) return;
    const id = uniqueSequenceId(
      "message",
      (drawing.steps ?? []).map((step) => step.id),
    );
    void writeSequence(
      {
        type: "addStep",
        diagramId: drawing.id,
        step: { id, from: participant, to: participant, label: "", messageKind },
      },
      () => select({ kind: "step", id }),
    );
  }
  const sequencePalette = isSequence && (
    <>
      <button
        type="button"
        disabled={!canActOnCanvas}
        aria-pressed={drawing.sequenceFrame === true}
        onClick={() =>
          void writeSequence({
            type: "setSequenceFrame",
            diagramId: drawing.id,
            visible: drawing.sequenceFrame !== true,
          })
        }
      >
        <PaletteGlyph kind="sequence-frame" />
        Sequence frame
      </button>
      {sequenceItemChoices.map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          disabled={!canActOnCanvas}
          onClick={() => addSequenceShape(kind, label)}
        >
          <PaletteGlyph kind={kind === "note" ? "sequence-note" : kind} />
          {label}
        </button>
      ))}
      {(
        [
          ["self", "Self message"],
          ["found", "Found message"],
          ["lost", "Lost message"],
        ] as const
      ).map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          disabled={!canActOnCanvas || !sequenceParticipants.length}
          onClick={() => addSingleEndpointMessage(kind)}
        >
          <PaletteGlyph kind={`message-${kind}`} />
          {label}
        </button>
      ))}
    </>
  );

  const diagramPaletteShapes = (
    <>
      <button
        type="button"
        disabled={!canActOnCanvas}
        title={canvasTitle ? "Select diagram title" : "Add diagram title"}
        onClick={() => (canvasTitle ? pickDiagramTitle() : void editTitleBlock({ visible: true }))}
      >
        <PaletteGlyph kind="title" />
        Diagram title
      </button>
      <button
        type="button"
        disabled={!canActOnCanvas}
        title={showKey ? "Select diagram key" : "Add diagram key"}
        onClick={() => (showKey ? pickDiagramKey() : setDiagramKeyVisible(true))}
      >
        <PaletteGlyph kind="key" />
        Diagram key
      </button>
    </>
  );

  function appearanceAvailable() {
    return (
      !stylePending.current &&
      !waiting &&
      !canvasGesture.has() &&
      !selectionLayoutPending.current &&
      !navigatorPlacementPending.current &&
      !deletionCommits.current &&
      !modelDeletion &&
      !draft &&
      !arm &&
      !labelEdit &&
      !placing &&
      !confirm &&
      !nav &&
      !landscapeForm &&
      !dynamicForm &&
      !annotationForm &&
      !relocation &&
      !deleteArrowId &&
      !view.switching &&
      view.phase === "ready"
    );
  }

  async function alignInstanceText(instanceId: string, alignment: TextAlignment) {
    const existing = drawing.instances?.find((item) => item.id === instanceId);
    if (!existing || !appearanceAvailable() || appearanceBusy || contextMenu) return;
    setAppearanceBusy(true);
    try {
      const instance = { ...existing };
      if (alignment === "center") delete instance.alignment;
      else instance.alignment = alignment;
      await port.edit(
        { session: view.session, revision: view.revision },
        {
          type: "editInstance",
          diagramId: current,
          instance,
        },
      );
    } catch (error) {
      say(notice(error));
    } finally {
      setAppearanceBusy(false);
    }
  }

  async function pickDrawingPresentation(
    next: Extract<Intent, { type: "setModelPresentation" }>["presentation"],
  ) {
    if (
      !appearanceAvailable() ||
      appearanceBusy ||
      contextMenu ||
      ((next.style === undefined || next.style === presentation.style) &&
        (next.font === undefined || next.font === presentation.font) &&
        (next.fontSize === undefined || next.fontSize === presentation.fontSize))
    )
      return;
    const stamp = { session: view.session, revision: view.revision };
    stylePending.current = true;
    setAppearanceBusy(true);
    try {
      requireCurrent(view, stamp);
      await port.edit(stamp, { type: "setModelPresentation", presentation: next });
    } catch (error) {
      say(notice(error));
    } finally {
      stylePending.current = false;
      setAppearanceBusy(false);
    }
  }

  async function pickTheme(next: Theme) {
    if (!appearanceAvailable() || contextMenu || model.theme === next.modelId) return;
    stylePending.current = true;
    setAppearanceBusy(true);
    try {
      const stamp = { session: view.session, revision: view.revision };
      await port.edit(stamp, { type: "setModelTheme", theme: next.modelId });
      rememberTheme(next);
    } catch (error) {
      say(notice(error));
    } finally {
      stylePending.current = false;
      setAppearanceBusy(false);
    }
  }

  const appearancePlacement =
    selectedCard && drawing.placements.find((item) => item.element === selectedCard.item.id);
  const selectedAppearance = selectedInstance ?? appearancePlacement;
  const shapeAppearanceValues: ShapeAppearanceValues = {
    fill: selectedAppearance?.fill ?? null,
    border: selectedInstance ? null : (appearancePlacement?.border ?? null),
    icon: selectedInstance ? null : (appearancePlacement?.icon ?? null),
  };

  async function changeShapeAppearance(next: ShapeAppearanceValues) {
    if (
      !selectedAppearance ||
      appearanceBusy ||
      !appearanceAvailable() ||
      contextMenu ||
      (shapeAppearanceValues.fill?.toLowerCase() === next.fill?.toLowerCase() &&
        shapeAppearanceValues.border === next.border &&
        shapeAppearanceValues.icon === next.icon)
    )
      return;
    const command: Intent = selectedInstance
      ? {
          type: "setInstanceFill",
          diagramId: current,
          instanceId: selectedInstance.id,
          fill: next.fill,
        }
      : {
          type: "setDepictionAppearance",
          diagramId: current,
          elementId: appearancePlacement!.element,
          appearance: next,
        };
    stylePending.current = true;
    setAppearanceBusy(true);
    try {
      await port.edit({ session: view.session, revision: view.revision }, command);
    } catch (error) {
      say(notice(error));
    } finally {
      stylePending.current = false;
      setAppearanceBusy(false);
    }
  }

  const shapeAppearance = !selectionWaitingForShape && selectedAppearance && (
    <ShapeAppearance
      key={current + ":" + (selectedInstance?.id ?? appearancePlacement?.element)}
      values={shapeAppearanceValues}
      themeColour={
        theme.cssVars[selectedCard?.kind === "person" ? "--archie-card-person" : "--archie-card"]
      }
      instance={!!selectedInstance}
      disabled={appearanceBusy || !appearanceAvailable() || !!contextMenu}
      onChange={(next) => void changeShapeAppearance(next)}
    />
  );

  function pickNote(id: string) {
    if (!canActOnCanvas || modelDeletion || arm) return;
    select(null);
    setNoteSelection({ scope: noteScope, id });
  }

  function openNoteMenu(noteId: string, anchor: Point | null, trigger: SVGGElement) {
    if (!canActOnCanvas || waiting || draft || labelEdit || modelDeletion || arm) return;
    if (!drawing.notes?.some((note) => note.id === noteId)) return;
    showContextMenu(
      {
        kind: "note",
        noteId,
        anchor,
        diagramId: current,
        stamp: { session: view.session, revision: view.revision },
      },
      trigger,
    );
  }

  async function deleteNote(menu: Extract<ContextMenu, { kind: "note" }>) {
    dismissContextMenu();
    try {
      if (!stillOnDrawing(menu)) return;
      requireCurrent(view, menu.stamp);
      await port.edit(menu.stamp, {
        type: "deleteDiagramNote",
        diagramId: menu.diagramId,
        noteId: menu.noteId,
      });
      if (!stillOnDrawing(menu)) return;
      setNoteSelection((selection) =>
        selection?.scope === noteScope && selection.id === menu.noteId ? null : selection,
      );
      if (document.activeElement === document.body) focusDiagramHeading();
      say("Deleted sticky note.");
    } catch (error) {
      if (stillOnDrawing(menu)) setErr(notice(error));
    }
  }

  const noteProperties = selectedNote && (
    <StickyNoteProperties
      key={noteScope + ":" + selectedNote.id}
      note={selectedNote}
      defaultFill={theme.cssVars["--archie-note-paper"]}
      onFormat={async (format) => {
        const latest = await port.read();
        const current = latest.model?.diagrams
          .find((diagram) => diagram.id === drawing.id)
          ?.notes?.find((note) => note.id === selectedNote.id);
        if (
          latest.session !== view.session ||
          !current ||
          (format.alignment !== undefined && current.alignment !== selectedNote.alignment) ||
          (format.fill !== undefined && current.fill !== selectedNote.fill) ||
          (format.icon !== undefined && current.icon !== selectedNote.icon)
        )
          throw Error("This note changed. Reopen its properties and try again.");
        await port.edit(
          { session: latest.session, revision: latest.revision },
          {
            type: "formatDiagramNote",
            diagramId: drawing.id,
            noteId: selectedNote.id,
            format,
          },
        );
      }}
      onSave={async (text, baseline) => {
        const current = drawing.notes?.find((note) => note.id === selectedNote.id);
        if (!current || current.text !== baseline)
          throw Error("This note changed. Reopen its properties and try again.");
        const stamp = { session: view.session, revision: view.revision };
        await port.edit(stamp, {
          type: "editDiagramNote",
          diagramId: drawing.id,
          noteId: selectedNote.id,
          text,
        });
      }}
    />
  );

  const diagramPropertiesId = noteScope;
  const diagramProperties =
    diagramPropertiesFor === diagramPropertiesId && !selection && !selectedNote && !keySelected ? (
      <DiagramProperties
        key={diagramPropertiesId}
        details={{ title: drawing.title, scopeText: drawing.scopeText ?? "" }}
        titleFocus={titleFocus}
        onTitleFocused={() => setTitleFocus(undefined)}
        disabled={!diagramPropertyWrite.current && !appearanceAvailable()}
        onSave={async (field, value, before) => {
          await editDiagramProperty({ field, value, before });
        }}
      />
    ) : null;

  const inspector = {
    selection: inspectorSelection,
    status: labelSaving
      ? ("Saving diagram text…" as const)
      : selectionWaitingForShape
        ? ("Saving changes before switching selection…" as const)
        : undefined,
    editProperties: sequenceItem ? (
      <SequenceItemProperties
        key={noteScope + ":" + sequenceItem.id}
        item={sequenceItem}
        participants={sequenceParticipants}
        steps={sequenceSteps}
        diagrams={model.diagrams
          .filter((candidate) => candidate.id !== drawing.id && candidate.style === "sequence")
          .map(({ id, title }) => ({ id, label: title }))}
        save={(item) =>
          void writeSequence({ type: "editSequenceItem", diagramId: drawing.id, item })
        }
        remove={() =>
          void writeSequence(
            { type: "deleteSequenceItem", diagramId: drawing.id, itemId: sequenceItem.id },
            () => select(null),
          )
        }
      />
    ) : (
      editProperties
    ),
    noteProperties,
    diagramProperties: keySelected ? (
      <DiagramKeyProperties
        key={noteScope}
        content={drawing.key}
        samples={notationSamples}
        disabled={!diagramPropertyWrite.current && !appearanceAvailable()}
        onSave={async (keyField, value, before) => {
          await editDiagramProperty({ field: "keyContent", keyField, value, before });
        }}
      />
    ) : (
      diagramProperties
    ),
    appearance: shapeAppearance,
    elementName,
    step: {
      scope: noteScope,
      labelEditing: !!labelEdit,
      sequence:
        isSequence && selectedStep ? (
          <SequenceMessageProperties
            key={noteScope + ":" + selectedStep.id}
            step={selectedStep}
            participants={sequenceParticipants}
            gates={(drawing.sequenceItems ?? [])
              .filter((item) => item.kind === "gate")
              .map(({ id, label }) => ({ id, label: label || id }))}
            save={(step: Step) =>
              void writeSequence({ type: "editStep", diagramId: drawing.id, step })
            }
          />
        ) : undefined,
      stamp: { session: view.session, revision: view.revision },
      save: (id: string, stamp: Stamp, text: string) =>
        saveDrawingText({ kind: "step", id, stamp, diagramId: current }, text),
    },
    instanceAlignment: { busy: appearanceBusy, save: alignInstanceText },
  };
  const saveCommand = {
    label: canRetryFileSave ? "Retry save" : "Save",
    disabled: view.switching || view.phase !== "ready" || view.fileConflict === true,
    onSelect: canRetryFileSave ? retrySave : () => save(),
  };
  const historyCommand = (type: "undo" | "redo") => {
    const action = type === "undo" ? "Undo" : "Redo";
    const description = type === "undo" ? view.undoLabel : view.redoLabel;
    return {
      label: action,
      ariaLabel: description ? `${action} ${description}` : action,
      disabled: !!draft || !description || view.switching || view.phase !== "ready",
      onSelect: () => runHistory(type),
    };
  };
  const undo = historyCommand("undo");
  const redo = historyCommand("redo");
  const fileName = view.path?.split(/[\\/]/).pop();
  const fileStatusLabel =
    fileName?.replace(/(?:\.archie)?\.ya?ml$|\.archie$/i, "") === model.name ? undefined : fileName;

  const canOptionConnect =
    !!arm?.source &&
    !draft &&
    !nav &&
    !confirm &&
    !labelEdit &&
    !arrowWriting &&
    !modelDeletion &&
    !contextMenu &&
    !pan.active &&
    !pan.ready;

  return (
    <div
      className="workspace"
      data-theme={theme.id}
      style={{ ...theme.cssVars, colorScheme: theme.scheme }}
      onKeyDown={(e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (target?.closest("dialog")) return;
        if (
          e.key === "Alt" &&
          !e.defaultPrevented &&
          !e.repeat &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.shiftKey &&
          !e.nativeEvent.isComposing &&
          target &&
          !target.closest("input, textarea, select, [contenteditable], [role=menu]") &&
          canActOnCanvas &&
          !contextMenu &&
          !modelDeletion &&
          !pan.active &&
          !pan.ready &&
          !canvasGesture.has() &&
          !view.switching &&
          view.phase === "ready"
        ) {
          const source = selectedArrowSource();
          if (source) {
            e.preventDefault();
            beginArrow(source);
            return;
          }
        }
        if (e.key === "Escape") {
          if (contextMenu) {
            if (e.defaultPrevented) return;
            e.preventDefault();
            dismissContextMenu();
            return;
          }
          // Without a context menu, close the inline label form first, then the
          // armed mode, then a draft. Drawing handles an in-flight gesture.
          if (labelEdit) {
            e.preventDefault();
            cancelLabelEdit();
            return;
          }
          if (arm) {
            e.preventDefault();
            disarm();
            return;
          }
          if (handTool && !e.defaultPrevented) {
            setHandTool(false);
            pan.reset();
            return;
          }
          if (draft && !e.defaultPrevented) {
            e.preventDefault();
            dismiss();
            return;
          }
          if (
            !e.defaultPrevented &&
            keySelected &&
            !metadataPending.current &&
            !canvasGesture.has("key")
          ) {
            e.preventDefault();
            select(null);
            keyMenuTarget.current?.focus({ preventScroll: true });
            return;
          }
          if (!e.defaultPrevented && activeGroup.length > 1 && !canvasGesture.has("shape")) {
            e.preventDefault();
            select(null);
            say("Selection cleared.");
          }
        }
      }}
    >
      <header className="editor-header">
        <div className="menu-bar">
          <strong className="wordmark">Archie</strong>
          {/* The File menu renders whenever the port exposes a library or file
            commands — the browser surface has no library but does expose
            files (archie #73). Open Recent only appears with a library. */}
          {(port.library || port.files) && (
            <FileMenu
              buttonRef={fileButton}
              library={port.library}
              switching={view.switching || (narrow && !!draft)}
              announce={say}
              onMembershipChange={() => setMembershipRev((n) => n + 1)}
              items={[
                {
                  label: "New Model",
                  disabled:
                    (narrow && !!draft) ||
                    view.switching ||
                    view.phase === "checking" ||
                    view.phase === "unresolved" ||
                    (port.confirmNewModel === true && view.phase === "saving"),
                  onSelect: onNew,
                },
                {
                  label: "Open…",
                  disabled:
                    (narrow && !!draft) ||
                    view.switching ||
                    openingFile ||
                    (port.files?.prepareOpen !== undefined && view.phase !== "ready"),
                  onSelect: onOpen,
                },
                ...(port.browserModels
                  ? [
                      {
                        label: "Browser models…",
                        disabled:
                          (narrow && !!draft) ||
                          view.switching ||
                          openingFile ||
                          view.phase !== "ready",
                        onSelect: onOpenBrowserModels,
                      },
                    ]
                  : []),
                saveCommand,
                ...(view.fileConflict && view.phase === "ready"
                  ? [
                      {
                        label: "Resolve file change…",
                        disabled: view.switching,
                        onSelect: () => setDismissedConflict(""),
                      },
                    ]
                  : []),
                ...(port.files?.canSaveAs === false
                  ? []
                  : [
                      {
                        label: "Save As…",
                        disabled: view.switching || view.phase !== "ready",
                        onSelect: () => save(true),
                      },
                    ]),
              ]}
              exportItems={[
                ...drawingExport.items,
                ...(port.exportPortable
                  ? [
                      {
                        label: "Editable model…",
                        disabled: view.switching,
                        onSelect: () =>
                          void port.exportPortable?.().catch((error) => setErr(notice(error))),
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {view.model && (
            <EditMenu
              items={[
                undo,
                redo,
                {
                  label: "Align Left",
                  disabled: !selectionLayoutAllowed({ type: "align-left" }),
                  onSelect: () => {
                    void arrangeSelection({ type: "align-left" });
                  },
                },
                {
                  label: "Distribute Horizontally",
                  disabled: !selectionLayoutAllowed({ type: "distribute-x" }),
                  onSelect: () => {
                    void arrangeSelection({ type: "distribute-x" });
                  },
                },
                {
                  label: "Group Selection…",
                  disabled: !canGroupSelection(),
                  onSelect: beginGroupSelection,
                },
              ]}
            />
          )}
          <ViewMenu
            items={[
              {
                label: "Toolbar",
                checked: toolbarVisible,
                onToggle: () => {
                  if (toolbarVisible && handTool) {
                    setHandTool(false);
                    pan.reset();
                  }
                  setToolbarVisible(!toolbarVisible);
                },
              },
              { label: "Shape palette", checked: leftVisible, onToggle: toggleLeft },
              {
                label: "Model navigator",
                checked: narrow ? nav : rightVisible,
                onToggle: narrow ? () => setNav((open) => !open) : toggleRight,
              },
              { label: "Focus mode", checked: focusMode, onToggle: toggleFocus },
              { label: "Diagram lint", checked: showLint, onToggle: () => setShowLint((v) => !v) },
            ]}
            sections={[
              {
                label: "Zoom",
                summary: zoomLabel(zoom),
                value: String(zoom),
                options: zoomLevels.map((level) => ({
                  id: String(level),
                  label: Math.round(level * 100) + "%",
                })),
                onChange: (id) => {
                  const level = zoomLevels.find((value) => String(value) === id);
                  if (level !== undefined) changeZoom(level);
                },
                commands: [
                  {
                    label: "Zoom In",
                    disabled: zoom === 2,
                    onSelect: () => changeZoom(stepZoom(zoom, 1)),
                  },
                  {
                    label: "Zoom Out",
                    disabled: stepZoom(zoom, -1) === zoom,
                    onSelect: () => changeZoom(stepZoom(zoom, -1)),
                  },
                  { label: "Reset Zoom", disabled: zoom === 1, onSelect: () => changeZoom(1) },
                  { label: "Fit to diagram", onSelect: fitDiagram },
                ],
              },
              {
                label: "Theme",
                value: theme.id,
                disabled: appearanceBusy || !appearanceAvailable() || !!contextMenu,
                options: THEMES.map((t) => ({
                  id: t.id,
                  label: t.label,
                  swatch: t.cssVars["--archie-accent"],
                })),
                onChange: (id) => {
                  const next = THEMES.find((t) => t.id === id);
                  if (next) void pickTheme(next);
                },
              },
              {
                label: "Drawing style",
                value: presentation.style,
                disabled: appearanceBusy || !appearanceAvailable() || !!contextMenu,
                options: [
                  { id: "hand-drawn", label: "Inked" },
                  { id: "clean", label: "Clean" },
                ],
                onChange: (id) => {
                  if (id === "clean" || id === "hand-drawn")
                    void pickDrawingPresentation({ style: id });
                },
              },
              {
                label: "Font",
                sections: [
                  {
                    label: "Font Size",
                    value: String(presentation.fontSize),
                    summary: presentation.fontSize + " px",
                    disabled: appearanceBusy || !appearanceAvailable() || !!contextMenu,
                    options: drawingFontSizes.map((size) => ({
                      id: String(size),
                      label: size + " px",
                    })),
                    onChange: (id) => {
                      const fontSize = drawingFontSizes.find((size) => String(size) === id);
                      if (fontSize !== undefined) void pickDrawingPresentation({ fontSize });
                    },
                  },
                  {
                    label: "Style",
                    value: presentation.font,
                    disabled: appearanceBusy || !appearanceAvailable() || !!contextMenu,
                    options: [
                      { id: "draw", label: "Script" },
                      { id: "sans", label: "Sans serif" },
                      { id: "serif", label: "Serif" },
                      { id: "mono", label: "Monospace" },
                    ],
                    onChange: (id) => {
                      if (id === "sans" || id === "serif" || id === "mono" || id === "draw")
                        void pickDrawingPresentation({ font: id });
                    },
                  },
                ],
              },
            ]}
          />
        </div>
        {toolbarVisible && (
          <EditorToolbar
            save={port.files || port.library ? saveCommand : undefined}
            undo={undo}
            redo={redo}
            tool={arm ? "arrow" : handTool ? "pan" : "select"}
            toolDisabled={
              !canChooseCanvasTool ||
              nav ||
              !!contextMenu ||
              !!modelDeletion ||
              arrowWriting ||
              view.switching ||
              view.phase !== "ready"
            }
            arrowLabel={interactionToolLabel}
            onTool={(tool) => {
              if (canvasGesture.has()) return;
              pan.reset();
              if (tool === "arrow") {
                setHandTool(false);
                armArrowTool();
              } else {
                if (arm) disarm();
                setHandTool(tool === "pan");
              }
              viewport.current?.focus({ preventScroll: true });
            }}
            zoom={zoom}
            onZoom={changeZoom}
            onFit={() => fitDiagram()}
          />
        )}
      </header>
      {(fileAlertVisible || (!draft && err)) && (
        <Modal
          title={
            view.phase === "ready" && view.fileConflict
              ? "File changed on disk"
              : view.problem === "open"
                ? "Could not open file"
                : "Could not save file"
          }
          fileAlert
          onCancel={dismissFileAlert}
        >
          <p role="alert">{view.message || err}</p>
          {view.fileConflict && unappliedEdit && (
            <p>Apply or cancel your open edit before loading the disk version.</p>
          )}
          <div className="actions">
            {port.files && (
              <>
                {(view.recoveryStatus === "unsaved" || view.recoveryStatus === "checkpoint-only") &&
                  port.exportPortable && (
                    <button
                      onClick={() =>
                        void port.exportPortable?.().catch((error) => setErr(notice(error)))
                      }
                    >
                      Export editable model…
                    </button>
                  )}
                {retryFileSave &&
                  view.fileRecovery === "save" &&
                  view.problem === "save" &&
                  !view.fileConflict &&
                  (view.phase === "ready" || view.phase === "saving") && (
                    <button disabled={!canRetryFileSave} onClick={retrySave}>
                      Retry save
                    </button>
                  )}
                {view.fileConflict && view.phase === "ready" && port.files.loadDisk && (
                  <button
                    disabled={view.switching || unappliedEdit}
                    onClick={() => port.files!.loadDisk!().catch((e) => setErr(notice(e)))}
                  >
                    Load disk version
                  </button>
                )}
                {view.problem === "open" ? (
                  <button
                    onClick={() => {
                      dismissFileAlert();
                      requestAnimationFrame(() => onOpen());
                    }}
                  >
                    Choose another file…
                  </button>
                ) : (
                  port.files.canSaveAs !== false && (
                    <button
                      disabled={view.phase === "checking" || view.phase === "saving"}
                      onClick={() => {
                        dismissFileAlert();
                        requestAnimationFrame(() => save(true));
                      }}
                    >
                      {view.fileConflict || retryFileSave ? "Save As…" : "Choose another location…"}
                    </button>
                  )
                )}
                {view.problem === "open" && port.library && (
                  <RemoveRecentRoute
                    library={port.library}
                    message={view.message}
                    announce={say}
                    revision={membershipRev}
                  />
                )}
                {view.phase === "unresolved" && (
                  <button onClick={() => port.files!.check().catch((e) => setErr(notice(e)))}>
                    Check save result
                  </button>
                )}
              </>
            )}
            <button data-modal-initial-focus onClick={dismissFileAlert}>
              Return to drawing
            </button>
          </div>
        </Modal>
      )}
      <div className="editor-layout" ref={docks.layout}>
        {!narrow && (
          <aside
            className="panel-left"
            id={dockId + "-palette"}
            style={{ width: docks.widths.left }}
            aria-label="Shape palette"
            hidden={!leftVisible}
          >
            <div className="panel-header">
              <strong>Shape palette</strong>
              <button
                className="panel-close"
                aria-label="Hide shape palette"
                onClick={() => setLeftVisible(false)}
              >
                ×
              </button>
            </div>
            <div className="tools" role="group" aria-label="Drawing tools">
              {/* The palette creates new identities; the navigator reuses them. */}
              {drawing.kind !== "code" && (
                <button onClick={() => add("person")}>
                  <PaletteGlyph kind={isSequence ? "actor" : "person"} />
                  {isSequence ? "Actor" : "Person"}
                </button>
              )}
              {(drawing.kind === "context" || drawing.kind === "dynamic") && (
                <button onClick={() => add("system")}>
                  <PaletteGlyph kind={isSequence ? "lifeline" : "system"} />
                  {isSequence ? "Lifeline" : "Software system"}
                </button>
              )}
              {drawing.kind === "container" && (
                <>
                  <button onClick={() => add("container")}>
                    <PaletteGlyph kind="container" />
                    Container
                  </button>
                  <button onClick={() => add("container", "cylinder")}>
                    <PaletteGlyph kind="database" />
                    Database
                  </button>
                </>
              )}
              {drawing.kind === "component" && (
                <button onClick={() => add("component")}>
                  <PaletteGlyph kind="component" />
                  Component
                </button>
              )}
              {/* Deployment kinds (archie #16): a deployment view is where the
                  environment's nodes are drawn — deployment nodes and infrastructure
                  nodes, with the arrow tool connecting them. */}
              {drawing.kind === "deployment" && (
                <>
                  <button onClick={() => add("node")}>
                    <PaletteGlyph kind="node" />
                    Deployment node
                  </button>
                  <button onClick={() => add("infrastructure")}>
                    <PaletteGlyph kind="infrastructure" />
                    Infrastructure node
                  </button>
                </>
              )}
              {/* Code constructs (archie #10): a code view is where the internal
                  design of its component is drawn — classes, interfaces,
                  functions, types and tables. */}
              {drawing.kind === "code" && (
                <>
                  <button onClick={() => add("interface")}>
                    <PaletteGlyph kind="interface" />
                    Interface
                  </button>
                  <button onClick={() => add("class")}>
                    <PaletteGlyph kind="class" />
                    Class
                  </button>
                  <button onClick={() => add("function")}>
                    <PaletteGlyph kind="function" />
                    Function
                  </button>
                  <button onClick={() => add("type")}>
                    <PaletteGlyph kind="type" />
                    Type
                  </button>
                  <button onClick={() => add("table")}>
                    <PaletteGlyph kind="table" />
                    Table
                  </button>
                </>
              )}
              <button aria-pressed={!!arm} onClick={armArrowTool}>
                <PaletteGlyph kind="arrow" />
                {interactionToolLabel}
              </button>
              <button disabled={!canActOnCanvas} onClick={() => void addStickyNote()}>
                <PaletteGlyph kind="note" />
                Sticky note
              </button>
              {diagramPaletteShapes}
              {sequencePalette}
            </div>
          </aside>
        )}
        {!narrow && leftVisible && (
          <DockResizeHandle
            side="left"
            controls={dockId + "-palette"}
            width={docks.widths.left}
            {...docks.limits("left")}
            onPreview={docks.setPreview}
            onCommit={docks.commit}
          />
        )}
        <section
          className="work-area"
          onBlurCapture={(event) => {
            if (event.target === navigationHeading.current) navigationHeading.current = null;
          }}
          onKeyDownCapture={(event) => {
            if (
              event.key === "Tab" &&
              !event.shiftKey &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              event.target === navigationHeading.current
            ) {
              event.preventDefault();
              viewport.current?.focus({ preventScroll: true });
            }
          }}
        >
          {/* The wide strip contains breadcrumbs; the title lives inside the drawing. */}
          <div className="diagram-heading">
            {narrow && (
              <button ref={navigatorButton} className="nav-toggle" onClick={() => setNav(true)}>
                Navigator
              </button>
            )}
            {!narrow && (
              <Breadcrumb trail={breadcrumbTrail(model, current)} onNavigate={selectDiagram} />
            )}
          </div>
          {narrow && (
            <div className="tools" role="group" aria-label="Drawing tools">
              {drawing.kind !== "code" && (
                <button onClick={() => add("person")}>
                  {isSequence && <PaletteGlyph kind="actor" />}
                  {isSequence ? "Actor" : "Person"}
                </button>
              )}
              {(drawing.kind === "context" || drawing.kind === "dynamic") && (
                <button onClick={() => add("system")}>
                  {isSequence && <PaletteGlyph kind="lifeline" />}
                  {isSequence ? "Lifeline" : "Software system"}
                </button>
              )}
              {/* Code constructs on the narrow surface too (archie #10). */}
              {drawing.kind === "code" && (
                <>
                  <button onClick={() => add("interface")}>Interface</button>
                  <button onClick={() => add("class")}>Class</button>
                  <button onClick={() => add("function")}>Function</button>
                  <button onClick={() => add("type")}>Type</button>
                  <button onClick={() => add("table")}>Table</button>
                </>
              )}
              {/* Deployment kinds on the narrow surface too (archie #16). */}
              {drawing.kind === "deployment" && (
                <>
                  <button onClick={() => add("node")}>Deployment node</button>
                  <button onClick={() => add("infrastructure")}>Infrastructure node</button>
                </>
              )}
              <button aria-pressed={!!arm} onClick={armArrowTool}>
                {isSequence && <PaletteGlyph kind="arrow" />}
                {interactionToolLabel}
              </button>
              <button disabled={!canActOnCanvas} onClick={() => void addStickyNote()}>
                {isSequence && <PaletteGlyph kind="note" />}
                Sticky note
              </button>
              {diagramPaletteShapes}
              {sequencePalette}
              {/* Context diagrams drop the standalone reuse action (#58 r7);
                  other diagram kinds keep it on this surface too. */}
            </div>
          )}
          {/* Canvas title (R7-d / M2): the diagram's accessible heading, fixed
              to the canvas area's bottom-left (viewport-anchored, not
              scrolling with content). Focus moves here after a drill /
              navigator activation (see the nav focus contract). */}
          {!canvasTitle && (
            <h2 className="sr-only" ref={drawingHeading} tabIndex={-1}>
              {drawingCaption(drawing)}
            </h2>
          )}
          <div
            className="viewport"
            aria-label="Drawing canvas"
            tabIndex={0}
            ref={viewport}
            data-navigator-drop={navigatorDragging ? "active" : undefined}
            data-hand-pan={
              pan.active ? "active" : pan.ready || (handTool && canPan) ? "ready" : undefined
            }
            onPointerDownCapture={(event) => {
              canvasPanPress.current = false;
              canvasPress.current =
                event.isPrimary && event.button === 0
                  ? {
                      id: event.pointerId,
                      x: event.clientX,
                      y: event.clientY,
                      option: event.altKey,
                      moved: false,
                    }
                  : null;
              pan.start(event, handTool);
              canvasPanPress.current = event.defaultPrevented;
            }}
            onClick={(event) => {
              if (
                !canActOnCanvas ||
                modelDeletion ||
                canvasPanPress.current ||
                event.defaultPrevented ||
                event.button !== 0 ||
                event.altKey ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                !(event.target instanceof Element) ||
                (event.target !== event.currentTarget && !(event.target instanceof SVGElement)) ||
                event.target.closest(
                  "[data-element], [data-ghost], [data-arrow], [data-arrow-label], [data-arrow-anchor], [data-step], [data-group-header], [data-diagram-note], [data-export-part=key], [data-diagram-title-block]",
                )
              )
                return;
              select(null);
              setDiagramPropertiesFor(diagramPropertiesId);
            }}
            onClickCapture={(event) => {
              // One click path owns the shortcut, before any shape click can
              // consume it as a source. Option alone is not a click.
              const press = canvasPress.current;
              canvasPress.current = null;
              const option = event.altKey || press?.option;
              if (canvasPanPress.current && event.detail !== 0) {
                event.stopPropagation();
                return;
              }
              if (event.button !== 0 || event.detail === 0 || pan.active) return;
              if (
                option &&
                (event.target === event.currentTarget || event.target instanceof SVGElement)
              ) {
                if (canvasPanPress.current) return;
                event.preventDefault();
                event.stopPropagation();
                if (press?.moved || event.ctrlKey || event.metaKey || event.shiftKey) return;
                const target = event.target instanceof SVGElement ? event.target : null;
                const replica = target?.closest("[data-instance]")?.getAttribute("data-instance");
                const item =
                  target?.closest("[data-element]")?.getAttribute("data-element") ??
                  target?.closest("[data-ghost]")?.getAttribute("data-ghost");
                const pressed: CanvasSelection | null = replica
                  ? { kind: "instance", id: replica }
                  : item
                    ? { kind: "diagram-item", id: item }
                    : null;
                const endpoint = arrowEndpointForSelection(pressed, scene);
                if (canOptionConnect) {
                  // A repeated Option-click on the source is idempotent arming.
                  if (endpoint && endpoint !== arm?.source) chooseTarget(endpoint);
                  else if (!endpoint)
                    connectInvalid("An arrow needs a placed shape as its target.");
                } else if (canActOnCanvas && !modelDeletion) {
                  armFromOptionClick(pressed);
                }
                return;
              }
            }}
            onMouseDownCapture={pan.suppressMiddleDefault}
            onAuxClickCapture={pan.suppressMiddleDefault}
            onPointerMoveCapture={(event) => {
              const press = canvasPress.current;
              if (
                press &&
                press.id === event.pointerId &&
                !press.moved &&
                Math.hypot(event.clientX - press.x, event.clientY - press.y) >= MOVE_THRESHOLD
              ) {
                press.moved = true;
              }
              pan.move(event);
            }}
            onPointerUpCapture={(event) => pan.finish(event.pointerId)}
            onPointerCancel={(event) => {
              if (canvasPress.current?.id === event.pointerId) canvasPress.current = null;
              pan.finish(event.pointerId);
            }}
            onLostPointerCapture={(event) => pan.finish(event.pointerId)}
            onDragOver={(event) => {
              if (!acceptsNavigatorDrag(event)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
            }}
            onDrop={dropNavigatorElement}
            onKeyDown={(event) => {
              // Mac's key labelled Delete sends Backspace. Both shortcuts are
              // canvas-only, and neither can delete while typing or panning.
              if (
                (event.key === "Delete" || event.key === "Backspace") &&
                !event.defaultPrevented &&
                !event.repeat &&
                !event.altKey &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing &&
                selectedCard &&
                activeGroup.length < 2 &&
                !contextMenu &&
                !modelDeletion &&
                !placing &&
                !pan.active &&
                !canvasGesture.has("shape") &&
                !view.switching &&
                view.phase === "ready" &&
                (event.target === event.currentTarget ||
                  (event.target instanceof SVGElement &&
                    event.target
                      .closest("g[data-element]:not([data-instance])")
                      ?.getAttribute("data-element") === selectedCard.item.id))
              ) {
                const capture: ModelDeleteCapture = {
                  elementId: selectedCard.item.id,
                  depiction: "card",
                  anchor: null,
                  diagramId: current,
                  stamp: { session: view.session, revision: view.revision },
                };
                if (canDeleteFromModel(capture)) {
                  event.preventDefault();
                  beginModelDeletion(capture, event.target as HTMLElement | SVGElement);
                  return;
                }
              }
              if (
                event.target === event.currentTarget &&
                event.code === "Space" &&
                pan.beginKey()
              ) {
                event.preventDefault();
                return;
              }
              if (event.key === "Escape" && pan.active) {
                pan.finish();
                event.preventDefault();
                return;
              }
            }}
          >
            {!scene.cards.length && !scene.instanceCards.length && !scene.boundary && (
              // Context views keep the corner hint; scoped views render their
              // kind-aware hint against the boundary label inside the Drawing
              // (R5 D6), since the boundary is always present there. A
              // deployment view with only instances still reads as empty of
              // nodes, so the hint counts both surfaces (archie #17).
              <p className="empty-hint">
                {drawing.kind === "container"
                  ? "Add a container"
                  : drawing.kind === "component"
                    ? "Add a component"
                    : drawing.kind === "code"
                      ? "Add a class, interface, function, type or table"
                      : drawing.kind === "deployment"
                        ? "Add a deployment node"
                        : "Add a person or software system"}
              </p>
            )}
            <Drawing
              scene={scene}
              diagramTitle={canvasTitle}
              diagramTitleBinding={{
                target: diagramTitleTarget,
                select: pickDiagramTitle,
                selected:
                  diagramPropertiesFor === diagramPropertiesId &&
                  !selection &&
                  !selectedNote &&
                  !keySelected,
                open: openDiagramTitleMenu,
              }}
              diagramTitleMove={
                canvasTitle &&
                canActOnCanvas &&
                !contextMenu &&
                !waiting &&
                !pan.active &&
                !pan.ready
                  ? {
                      start: (diagramId) =>
                        !titleBlockPending.current &&
                        !metadataPending.current &&
                        canvasGesture.begin(view, current, { kind: "title", id: diagramId }),
                      commit: async (diagramId, position) => {
                        const capture = canvasGesture.take({ kind: "title", id: diagramId });
                        if (
                          capture &&
                          (canvasTitle.x !== position.x || canvasTitle.y !== position.y)
                        )
                          await editTitleBlock({ position }, capture);
                      },
                      cancel: () => canvasGesture.cancel("title"),
                    }
                  : undefined
              }
              diagramKey={keyLayout}
              diagramKeyMenu={{
                open: openDiagramKeyMenu,
                select: pickDiagramKey,
                selected: keySelected,
                target: keyMenuTarget,
              }}
              diagramKeyMove={
                showKey && canActOnCanvas && !contextMenu && !waiting && !pan.active && !pan.ready
                  ? {
                      start: (diagramId) =>
                        !keyMovePending.current &&
                        canvasGesture.begin(view, current, { kind: "key", id: diagramId }),
                      commit: async (diagramId, position) => {
                        const capture = canvasGesture.take({ kind: "key", id: diagramId });
                        if (capture) await saveKeyPosition(capture, position);
                      },
                      cancel: () => canvasGesture.cancel("key"),
                    }
                  : undefined
              }
              model={model}
              drawing={drawing}
              relationshipPattern={theme.relationshipPattern}
              selected={activeGroup.length > 1 ? null : selected}
              selectedInstance={selectedInstanceId}
              selectedGroup={activeGroup}
              selectedNote={selectedNote?.id}
              onPickNote={canActOnCanvas ? pickNote : undefined}
              onNoteMenu={canActOnCanvas ? openNoteMenu : undefined}
              placementFrame={placementFrame}
              panBounds={panBounds}
              fitVersion={fitVersion}
              zoom={zoom}
              preview={
                // Priority: the element draft's position preview, then the
                // arrow edit draft's endpoints (the legacy arrow-create draft
                // no longer opens — R7-c).
                draft?.type === "element"
                  ? { position: draft.position }
                  : draft?.type === "arrow"
                    ? { from: draft.from, to: draft.to }
                    : null
              }
              onPick={pick}
              onDrill={drill}
              onExpand={expand}
              moveEnabled={!draft && !nav && !confirm && !annotationForm && !labelEdit}
              onPickVisualGroup={pickVisualGroup}
              onGeometryResting={localAgent ? setGeometryResting : undefined}
              onVisualGroupMenu={openVisualGroupMenu}
              onDragStart={dragStart}
              moveRevision={view.revision}
              onDragEnd={dragEnd}
              onDragCancel={dragCancel}
              onStaleSelectionDrag={() =>
                setSelectionDragStatus(
                  "The drawing changed. Review the current drawing and try again.",
                )
              }
              onPosition={(position) => {
                if (draft?.type === "element") {
                  update({ ...draft, position }, true);
                  setPlacing(false);
                }
              }}
              armed={arm ? arm.source : null}
              armedMode={Boolean(arm)}
              optionConnectPreview={canOptionConnect}
              onConnectTarget={chooseTarget}
              onConnectInvalid={connectInvalid}
              onEditLabel={canActOnCanvas ? openLabelEdit : undefined}
              inlineText={
                labelEdit && {
                  target: labelEdit,
                  field:
                    labelEdit.kind === "note" ? (
                      <textarea
                        key={"note:" + labelEdit.id}
                        autoFocus
                        onFocus={(event) => event.currentTarget.select()}
                        className="drawing-inline-text drawing-inline-note"
                        aria-label="Edit note text"
                        maxLength={1024}
                        value={labelEdit.text}
                        onChange={(event) => updateInlineText(event.currentTarget.value)}
                        onBlur={() => finishLabelEdit(true, false)}
                        onKeyDown={(event) => {
                          event.stopPropagation();
                          if (event.nativeEvent.isComposing) return;
                          if (
                            event.key === "Escape" ||
                            (event.key === "Enter" && !event.shiftKey)
                          ) {
                            event.preventDefault();
                            finishLabelEdit(event.key === "Enter", true);
                          }
                        }}
                      />
                    ) : (
                      <input
                        key={labelEdit.kind + ":" + labelEdit.id}
                        ref={labelField}
                        className="drawing-inline-text"
                        aria-label={
                          labelEdit.kind === "name" || labelEdit.kind === "instance-name"
                            ? "Edit shape name"
                            : "Edit arrow label"
                        }
                        value={labelEdit.text}
                        onChange={(event) => updateInlineText(event.currentTarget.value)}
                        onBlur={() => finishLabelEdit(true, false)}
                        onKeyDown={(event) => {
                          event.stopPropagation();
                          if (event.nativeEvent.isComposing) return;
                          if (event.key === "Escape" || event.key === "Enter") {
                            event.preventDefault();
                            finishLabelEdit(event.key === "Enter", true);
                          }
                        }}
                      />
                    ),
                }
              }
              onLabelMoveStart={arrowPointMoveAllowed ? startArrowPointMove : undefined}
              onLabelMoveEnd={commitArrowPointMove}
              onLabelMoveCancel={() => canvasGesture.cancel("label")}
              onBendMoveStart={
                arrowPointMoveAllowed ? (id) => startArrowPointMove(id, "bend") : undefined
              }
              onBendMoveEnd={(id, position, slot) =>
                commitArrowPointMove(id, position, "bend", slot)
              }
              onBendMoveCancel={() => canvasGesture.cancel("bend")}
              onCurveMoveStart={
                arrowPointMoveAllowed && !pan.active && !pan.ready
                  ? (id) => startArrowPointMove(id, "curve")
                  : undefined
              }
              onCurveMoveEnd={commitArrowCurveMove}
              onCurveMoveCancel={() => canvasGesture.cancel("curve")}
              onAnchorMoveStart={
                arrowPointMoveAllowed && !pan.active && !pan.ready && view.phase === "ready"
                  ? (id) => startArrowPointMove(id, "anchor")
                  : undefined
              }
              onAnchorMoveEnd={commitArrowAnchorMove}
              onAnchorMoveCancel={() => canvasGesture.cancel("anchor")}
              selectedStep={selectedStep?.id}
              selectedSequenceItem={sequenceItem?.id}
              onSelectSequenceItem={isSequence && !arm ? pickSequenceItem : undefined}
              onPickStep={drawing.kind === "dynamic" ? pickStep : undefined}
              onStepMenu={
                drawing.kind === "dynamic" && !draft && !nav && !confirm && !arm
                  ? openStepMenu
                  : undefined
              }
              // Deployment instances (archie #17): bound only on a deployment
              // view in ordinary select state. An instance click selects the
              // instance by its own id; the right-click menu carries count and
              // delete.
              onPickInstance={
                drawing.kind === "deployment" &&
                (!draft || shapeWrite.current) &&
                !nav &&
                !confirm &&
                !arm
                  ? pickInstance
                  : undefined
              }
              onInstanceMenu={
                drawing.kind === "deployment" && !draft && !nav && !confirm && !arm
                  ? openInstanceMenu
                  : undefined
              }
              onShapeMenu={!draft && !nav && !confirm && !arm ? openShapeMenu : undefined}
              // Arrow context menu (archie #74): bound in ordinary select state
              // — a right-click on an arrow opens Delete, which left the
              // Properties panel (Gino's #59 review).
              onArrowMenu={!draft && !nav && !confirm && !arm ? openArrowMenu : undefined}
            />
          </div>
          {showLint && <DiagramLint findings={lintDiagram(model, drawing, scene)} />}
        </section>
        {!narrow && rightVisible && (
          <DockResizeHandle
            side="right"
            controls={dockId + "-navigator"}
            width={docks.widths.right}
            {...docks.limits("right")}
            onPreview={docks.setPreview}
            onCommit={docks.commit}
          />
        )}
        {!narrow && (
          <aside
            className="panel-right"
            id={dockId + "-navigator"}
            style={{ width: docks.widths.right }}
            aria-label="Model navigator"
            hidden={!rightVisible}
            tabIndex={0}
            aria-keyshortcuts="Shift+F10"
            onContextMenu={handleNavigatorContextMenu}
            onKeyDown={handleNavigatorMenuKey}
          >
            <div className="panel-header">
              <strong>Model navigator</strong>
              <button
                className="panel-close"
                aria-label="Hide model navigator"
                onClick={() => setRightVisible(false)}
              >
                ×
              </button>
            </div>
            <NavigatorPanel
              model={model}
              current={current}
              selectedElementId={activeGroup.length > 1 ? null : (selectedNavigatorElement ?? null)}
              reveal={canvasNavigatorReveal}
              selectedGroup={activeGroup}
              expanded={expandedNavigatorBranches}
              setExpanded={setExpandedNavigatorBranches}
              onSelect={selectDiagram}
              onSelectElement={selectNavigatorElement}
              onOpenElement={openNavigatorElement}
              onEntryMenu={openEntryMenu}
              placement={{
                canPlace: canPlaceFromNavigator,
                canShowMenu: canShowNavigatorPlacementMenu,
                menu: openNavigatorElementMenu,
                dragStart: startNavigatorDrag,
                dragEnd: endNavigatorDrag,
              }}
            />
            {/* Properties (archie #8, N7): part of the docked navigator window,
                stacked below the navigator. Visible while the navigator is
                visible — a "Nothing selected" state when nothing is — and
                hidden with the whole dock when it closes or under Focus mode
                (hidden={!rightVisible}). */}
            <PropertiesInspector {...inspector} hidden={activeGroup.length > 1} />
          </aside>
        )}
      </div>
      {narrow && !placing && <PropertiesInspector {...inspector} compact />}
      {confirm && (
        <Modal
          title="Discard changes?"
          onCancel={() => {
            confirmingShapeDiscard.current = false;
            askDiscard(false);
            focus(lastField.current);
          }}
        >
          <div className="actions">
            <button
              autoFocus
              onClick={() => {
                confirmingShapeDiscard.current = false;
                askDiscard(false);
                focus(lastField.current);
              }}
            >
              Keep editing
            </button>
            <button onClick={cancel}>Discard</button>
          </div>
        </Modal>
      )}
      {deleteArrowId && (
        <Modal title="Delete this arrow?" onCancel={() => setDeleteArrowId(null)}>
          <div className="actions">
            <button autoFocus onClick={() => removeArrow(deleteArrowId)}>
              Delete arrow
            </button>
            <button onClick={() => setDeleteArrowId(null)}>Cancel</button>
          </div>
        </Modal>
      )}
      {narrow && nav && (
        <Modal
          title="Drawings"
          onCancel={
            entryMenu || navigatorElementMenu || navigatorBackgroundMenu
              ? dismissContextMenu
              : dismissNavigator
          }
          onContextMenu={handleNavigatorContextMenu}
        >
          <div
            ref={narrowNavigatorSurface}
            role="group"
            aria-label="Model navigator"
            tabIndex={0}
            aria-keyshortcuts="Shift+F10"
            onKeyDown={handleNavigatorMenuKey}
          >
            <NavigatorPanel
              model={model}
              current={current}
              selectedElementId={activeGroup.length > 1 ? null : (selectedNavigatorElement ?? null)}
              reveal={canvasNavigatorReveal}
              selectedGroup={activeGroup}
              expanded={expandedNavigatorBranches}
              setExpanded={setExpandedNavigatorBranches}
              onSelect={selectDiagram}
              onSelectElement={selectNavigatorElement}
              onOpenElement={openNavigatorElement}
              onEntryMenu={openEntryMenu}
              placement={{
                canPlace: canPlaceFromNavigator,
                canShowMenu: canShowNavigatorPlacementMenu,
                menu: openNavigatorElementMenu,
              }}
            />
          </div>
          {renderNavigatorDrawingMenu()}
          {renderNavigatorElementMenu()}
          <div className="actions">
            <button onClick={dismissNavigator}>Close</button>
          </div>
        </Modal>
      )}
      {landscapeForm && (
        <Modal
          title={landscapeForm.mode === "create" ? "New landscape" : "New deployment diagram"}
          onCancel={cancelLandscapeForm}
        >
          <form onSubmit={submitLandscape}>
            <label>
              {landscapeForm.mode === "create-deployment" ? "Environment name" : "Landscape name"}
              <input
                autoFocus
                name="title"
                value={landscapeForm.title}
                onChange={(e) => setLandscapeForm({ ...landscapeForm, title: e.target.value })}
              />
            </label>
            <p role="alert">{landscapeError}</p>
            <div className="actions">
              <button className="primary" disabled={landscapeBusy}>
                Create
              </button>
              <button type="button" onClick={cancelLandscapeForm}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
      {dynamicForm && (
        // New dynamic diagram (archie #14/#15): the title plus the drawing style,
        // fixed at creation and never converted afterwards (feature :8). The
        // sequence choice renders participants as lifelines carrying ordered
        // messages instead of numbered arrows.
        <Modal title="New dynamic diagram" onCancel={cancelDynamicForm}>
          <form onSubmit={submitDynamic}>
            <label>
              Diagram name
              <input
                autoFocus
                name="title"
                value={dynamicForm.title}
                onChange={(e) => setDynamicForm({ ...dynamicForm, title: e.target.value })}
              />
            </label>
            <fieldset className="dynamic-style">
              <legend>Style</legend>
              <label>
                <input
                  type="radio"
                  name="style"
                  value="numbered"
                  checked={dynamicForm.style === "numbered"}
                  onChange={() => setDynamicForm({ ...dynamicForm, style: "numbered" })}
                />
                Numbered arrows
              </label>
              <label>
                <input
                  type="radio"
                  name="style"
                  value="sequence"
                  checked={dynamicForm.style === "sequence"}
                  onChange={() => setDynamicForm({ ...dynamicForm, style: "sequence" })}
                />
                Sequence (lifelines)
              </label>
            </fieldset>
            <p role="alert">{dynamicError}</p>
            <div className="actions">
              <button className="primary" disabled={dynamicBusy}>
                Create
              </button>
              <button type="button" onClick={cancelDynamicForm}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
      {relocation && (
        <Modal title={`Move ${elementName(relocation.elementId)}`} onCancel={cancelRelocation}>
          <ComponentRelocationForm
            model={model}
            diagramId={relocation.diagramId}
            componentId={relocation.elementId}
            valid={
              relocation.diagramId === current &&
              relocation.stamp.session === view.session &&
              relocation.stamp.revision === view.revision &&
              view.phase === "ready" &&
              !view.switching
            }
            onCommit={commitRelocation}
            onCancel={cancelRelocation}
          />
        </Modal>
      )}
      {drawingExport.dialog}
      {annotationForm && (
        <Modal
          title="Group selection"
          onCancel={() => {
            if (!annotationPending.current) setAnnotationForm(null);
          }}
        >
          <form onSubmit={submitAnnotation}>
            <label>
              Label
              <input
                autoFocus
                value={annotationForm.value}
                disabled={annotationBusy}
                maxLength={96}
                onChange={(e) =>
                  setAnnotationForm({
                    ...annotationForm,
                    value: e.target.value,
                    error: undefined,
                  })
                }
              />
            </label>
            {annotationForm.error && <p role="alert">{annotationForm.error}</p>}
            <div className="actions">
              <button className="primary" disabled={annotationBusy || !annotationForm.value.trim()}>
                Group
              </button>
              <button
                type="button"
                disabled={annotationBusy}
                onClick={() => {
                  if (!annotationPending.current) setAnnotationForm(null);
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
      {keyMenu && showKey && (
        <div
          ref={contextMenuRoot}
          tabIndex={-1}
          className="step-menu"
          role="menu"
          aria-label="Diagram key"
          onKeyDown={moveContextMenuFocus}
        >
          {drawing.keyPosition && (
            <button
              role="menuitem"
              onClick={() => {
                dismissContextMenu();
                void saveKeyPosition(keyMenu, null);
              }}
            >
              Reset position
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => {
              dismissContextMenu();
              setDiagramKeyVisible(false);
            }}
          >
            Remove from diagram
          </button>
        </div>
      )}
      {titleMenu && canvasTitle && (
        <div
          ref={contextMenuRoot}
          tabIndex={-1}
          className="step-menu"
          role="menu"
          aria-label="Diagram title"
          onKeyDown={moveContextMenuFocus}
        >
          {drawing.titleBlockPosition && (
            <button
              role="menuitem"
              onClick={() => {
                dismissContextMenu();
                void editTitleBlock({ position: null }, titleMenu);
              }}
            >
              Reset position
            </button>
          )}
          <button
            role="menuitem"
            onClick={() => {
              dismissContextMenu();
              void editTitleBlock({ visible: false }, titleMenu);
            }}
          >
            Remove from diagram
          </button>
        </div>
      )}
      {noteMenu && (
        <div
          ref={contextMenuRoot}
          tabIndex={-1}
          className="step-menu"
          role="menu"
          aria-label="Sticky note"
        >
          <button role="menuitem" onClick={() => void deleteNote(noteMenu)}>
            Delete
          </button>
        </div>
      )}
      {visualGroupMenu && (
        <div
          ref={contextMenuRoot}
          tabIndex={-1}
          className="step-menu"
          role="menu"
          aria-label={
            drawing.visualGroups?.find((g) => g.id === visualGroupMenu.groupId)?.label ?? "Group"
          }
        >
          <button role="menuitem" onClick={() => void ungroupVisualSelection()}>
            Ungroup
          </button>
        </div>
      )}
      {stepMenu &&
        (() => {
          // The right-click menu on a numbered step (archie #14): relabel,
          // reorder and delete — the canvas gesture owns them (WSYWIG-first).
          const steps = drawing.steps ?? [];
          const index = steps.findIndex((s) => s.id === stepMenu.stepId);
          if (index < 0) return null;
          const before = steps[index + 1]?.id ?? null;
          return (
            <div
              ref={contextMenuRoot}
              tabIndex={-1}
              className="step-menu"
              role="menu"
              aria-label={"Step " + (index + 1)}
            >
              <button
                role="menuitem"
                onClick={() => openLabelEdit({ kind: "step", id: stepMenu.stepId })}
              >
                Relabel…
              </button>
              {index > 0 && (
                <button
                  role="menuitem"
                  onClick={() => moveStep(stepMenu.stepId, steps[index - 1].id)}
                >
                  Move earlier
                </button>
              )}
              {before && (
                <button role="menuitem" onClick={() => moveStep(stepMenu.stepId, before)}>
                  Move later
                </button>
              )}
              <button role="menuitem" onClick={() => deleteStep(stepMenu.stepId)}>
                Delete step
              </button>
            </div>
          );
        })()}

      {instanceMenu &&
        (() => {
          // The right-click menu on a deployment instance (archie #17): set
          // the replica count and delete the instance — the canvas gesture
          // owns them (WSYWIG-first), mirroring the step menu.
          const inst = (drawing.instances ?? []).find((i) => i.id === instanceMenu.instanceId);
          if (!inst) return null;
          const name = elementName(inst.element);
          return (
            <div
              ref={contextMenuRoot}
              tabIndex={-1}
              className="step-menu"
              role="menu"
              aria-label={"Instance of " + name}
            >
              <label className="instance-count">
                Replicas
                <input
                  type="number"
                  min={1}
                  max={1000}
                  defaultValue={inst.count}
                  key={inst.id + ":" + inst.count}
                  onBlur={(ev) => {
                    const count = Number(ev.target.value);
                    if (
                      Number.isInteger(count) &&
                      count >= 1 &&
                      count <= 1000 &&
                      count !== inst.count
                    )
                      setInstanceCount(inst.id, count);
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter") ev.currentTarget.blur();
                  }}
                />
              </label>
              <button role="menuitem" onClick={() => deleteInstance(inst.id)}>
                Remove instance from drawing
              </button>
            </div>
          );
        })()}

      {shapeMenu &&
        (() => {
          const name = elementName(shapeMenu.elementId);
          return (
            <div
              ref={contextMenuRoot}
              tabIndex={-1}
              className="step-menu"
              role="menu"
              aria-label={"Shape " + name}
            >
              {shapeMenu.depiction === "card" &&
                canRemoveDepiction(drawing, shapeMenu.elementId, model) && (
                  <button role="menuitem" onClick={() => void removeFromDrawing(shapeMenu)}>
                    Remove from drawing
                  </button>
                )}
              {canDeleteFromModel(shapeMenu) && (
                <button role="menuitem" onClick={openModelDeletion}>
                  Delete from model…
                </button>
              )}
              {canRelocate(shapeMenu.elementId) && (
                <button role="menuitem" onClick={openRelocation}>
                  Move to another container…
                </button>
              )}
            </div>
          );
        })()}

      {arrowMenu &&
        (() => {
          // The right-click menu on a placed arrow (archie #74): Delete — the
          // action left the Properties panel (Gino's #59 review).
          return (
            <div
              ref={contextMenuRoot}
              tabIndex={-1}
              className="step-menu"
              role="menu"
              aria-label={"Arrow " + arrowMenu.arrowId}
            >
              <button role="menuitem" onClick={deleteFromArrowMenu}>
                Delete
              </button>
              {drawing.relationships.includes(arrowMenu.arrowId) && (
                <>
                  <div role="group" aria-label="Connector route" className="connector-menu-routes">
                    {(
                      [
                        ["Auto", null],
                        ["Straight", "straight"],
                        ["Angled", "angled"],
                        ["Curved", "curved"],
                      ] as const
                    ).map(([label, route]) => {
                      const active =
                        (drawing.arrowLayouts?.find((item) => item.arrow === arrowMenu.arrowId)
                          ?.route ?? null) === route;
                      return (
                        <button
                          key={label}
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => void routeFromArrowMenu(route)}
                        >
                          <span aria-hidden="true">{active ? "✓" : " "}</span>
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  {drawing.arrowLayouts?.some(
                    (layout) =>
                      layout.arrow === arrowMenu.arrowId &&
                      layout.route === "angled" &&
                      (layout.bends?.first || layout.bends?.second),
                  ) && (
                    <button
                      role="menuitem"
                      onClick={() => void routeFromArrowMenu("angled", "elbows")}
                    >
                      Reset elbows
                    </button>
                  )}
                  {drawing.arrowLayouts?.some(
                    (layout) =>
                      layout.arrow === arrowMenu.arrowId &&
                      layout.route === "curved" &&
                      layout.curve,
                  ) && (
                    <button
                      role="menuitem"
                      onClick={() => void routeFromArrowMenu("curved", "curve")}
                    >
                      Reset curve
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })()}

      {modelDeletion && (
        <Modal
          title={`Delete ${modelDeletion.review.impact.target.label} from model?`}
          onCancel={() => dismissModelDeletion(true)}
        >
          <ModelDeletionReview
            review={modelDeletion.review}
            pending={modelDeletionPending}
            stale={
              view.session !== modelDeletion.capture.stamp.session ||
              view.revision !== modelDeletion.capture.stamp.revision
            }
            error={modelDeletionError}
            onCancel={() => dismissModelDeletion(true)}
            onRefresh={refreshModelDeletion}
            onConfirm={confirmModelDeletion}
          />
        </Modal>
      )}

      {!nav && renderNavigatorDrawingMenu()}

      {!nav && renderNavigatorElementMenu()}

      <footer className="editor-status-bar">
        <h1 className="status-document-title" title={model.name}>
          {model.name}
        </h1>
        <span className="selection-drag-status" aria-live="polite">
          {selectionDragStatus}
        </span>
        {port.files && (
          <span role="status" title={view.path ?? undefined}>
            {fileStatusLabel && <span className="status-file-name">{fileStatusLabel + " · "}</span>}
            {state}
          </span>
        )}
        {port.browserModels && view.browserSave && (
          <>
            <span className="browser-save-status" role="status" title={view.browserSave.message}>
              {view.browserSave.message ??
                (view.browserSave.state === "saved"
                  ? "Browser copy up to date"
                  : "Saving in this browser…")}
            </span>
            {view.browserSave.state === "failed" && (
              <button onClick={port.browserModels.retry}>Retry browser save</button>
            )}
          </>
        )}
        <LocalAgentStatus
          port={port}
          view={view}
          activeDrawing={drawing.id}
          onHumanControl={() => {
            humanAgentGesture.current++;
          }}
        />
      </footer>
      <span role="status" className="sr-only">
        {message}
      </span>
    </div>
  );
}
