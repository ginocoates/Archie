import type { ExportRequest } from "./export/contract";
import type { DeletionPreview } from "./deletion-review";
import type { Intent, Model, SuppliedTheme } from "@archie/model/context";

type ElementMove = Extract<Intent, { type: "moveElement" }>;
export type EditIntent =
  Exclude<Intent, ElementMove> | (ElementMove & { activeDiagramId?: string });

export interface Stamp {
  session: string;
  revision: number;
}
export type DesktopFileOperation = "autosave" | "save" | "retry" | "save-as" | "close";
export type DesktopFileOutcome =
  | "saved"
  | "failed"
  | "cancelled"
  | "unresolved"
  | "conflict"
  | "closed"
  | "discarded"
  | "returned";
export type DesktopFileResult = Stamp & {
  operation: DesktopFileOperation;
  outcome: DesktopFileOutcome;
  path: string | null;
  savedRevision?: number;
};
export type LocalAgentConnection = {
  id: string;
  name: string;
  following: boolean;
  parked?: { id: string; title: string };
  resumePending: boolean;
};
export type LocalAgentRoute = {
  token: string;
  session: string;
  from: string;
  target: string;
};
export type LocalAgentRouteProof = { token: string; generation: number };
export type LocalAgentFrame = Stamp & { diagramId: string; navigationGeneration: number };

export const maximumMeasuredLabels = 512;
export type LocalAgentLabelBounds = {
  kind: "arrow" | "step";
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
};

export type BrowserSave = {
  state: "pending" | "saved" | "failed";
  message?: string;
};

export interface View extends Stamp {
  model: Model | null;
  path: string | null;
  dirty: boolean;
  browserSave?: BrowserSave;
  recoveryStatus?: "pending" | "unsaved" | "checkpoint-only";
  /** Desktop file was changed outside the current binding. */
  fileConflict?: boolean;
  /** Last completed native file command, independent of the accepted edit. */
  fileResult?: DesktopFileResult | null;
  /** Recovery is for this operation's target, even after a Close receipt. */
  fileRecovery?: "save" | "save-as" | null;
  localAgents?: LocalAgentConnection[];
  agentRoute?: LocalAgentRoute | null;
  phase: "ready" | "saving" | "checking" | "unresolved";
  switching: boolean;
  problem: "open" | "save" | null;
  message: string;
  /** Labels naming the actions Undo and Redo would perform, null when unavailable. */
  undoLabel: string | null;
  redoLabel: string | null;
}
export const emptyView = (): View => ({
  session: "",
  revision: 0,
  model: null,
  path: null,
  dirty: false,
  phase: "ready",
  switching: false,
  problem: null,
  message: "",
  undoLabel: null,
  redoLabel: null,
});
export type LibraryEntry = { path: string; name: string; savedAt: string };
export interface OpenCandidate {
  name: string;
  validate?(): Promise<void>;
  open(previous?: Stamp): Promise<void>;
}
/** Neutral cancellation from the destination picker, not a failed write. */
export class SavePickerCancelled extends Error {}

export interface EditorPort {
  /** The editor, rather than a native file authority, confirms a dirty New Model. */
  confirmNewModel?: boolean;
  browserModels?: {
    list(): Promise<{ id: string; name: string; savedAt: number; recovered: boolean }[]>;
    candidate(id: string, name: string): OpenCandidate;
    retry(): void;
  };
  read(): Promise<View>;
  subscribe(listener: (view: View) => void): () => void;
  create(name: string, previous?: Stamp, theme?: SuppliedTheme): Promise<void>;
  exportPortable?(): Promise<void>;
  exportDiagram?(request: ExportRequest): Promise<boolean>;
  exportModelPdf?(request: ExportRequest): Promise<boolean>;
  edit(stamp: Stamp, intent: EditIntent): Promise<void>;
  /** Step the active model's history back one entry; rejects when unavailable. */
  undo(): Promise<void>;
  /** Step the active model's history forward one entry; rejects when unavailable. */
  redo(): Promise<void>;
  deletion?: {
    activate(session: string, diagram: string): Promise<void>;
    preview(stamp: Stamp, diagram: string, element: string): Promise<DeletionPreview>;
    cancel(token: string): Promise<void>;
    confirm(token: string): Promise<void>;
  };
  localAgent?: {
    activate(
      session: string,
      diagram: string,
      proof?: LocalAgentRouteProof,
    ): Promise<number | null>;
    navigating(session: string, drawing: string): Promise<void>;
    claimRoute(route: LocalAgentRoute): Promise<boolean>;
    commitRoute(route: LocalAgentRoute): Promise<LocalAgentRouteProof | null>;
    painted(frame: LocalAgentFrame): Promise<void>;
    geometry(frame: LocalAgentFrame, labels: LocalAgentLabelBounds[] | null): Promise<void>;
    control(id: string, choice: "follow" | "take-over" | "resume"): Promise<void>;
    disconnect(id: string): Promise<void>;
  };
  files?: {
    canSaveAs?: boolean;
    open(): Promise<void>;
    /** Choose a file now, without replacing the active model until confirmed. */
    prepareOpen?(): Promise<OpenCandidate | null>;
    save(another?: boolean, beforeWrite?: () => Promise<void>): Promise<void>;
    check(): Promise<void>;
    retrySave?(): Promise<void>;
    loadDisk?(): Promise<void>;
  };
  library?: {
    list(): Promise<LibraryEntry[]>;
    forget(path: string): Promise<LibraryEntry[]>;
    open(path: string): Promise<boolean>;
  };
}
export function requireCurrent(view: View, stamp: Stamp) {
  if (
    !view.model ||
    view.switching ||
    stamp.session !== view.session ||
    stamp.revision !== view.revision
  )
    throw Error("The drawing changed. Review the current drawing and try again.");
}
