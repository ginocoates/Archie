import type { DeletionPreview } from "@archie/editor/deletion-review";
import type { Model, SuppliedTheme } from "@archie/model/context";
import type { EditIntent, Stamp, View } from "@archie/editor/authority";
export type Command =
  | { kind: "read" }
  | { kind: "restore"; model: Model; previous?: Stamp }
  | { kind: "create"; name: string; previous?: Stamp; theme?: SuppliedTheme }
  | { kind: "edit"; stamp: Stamp; intent: EditIntent }
  | { kind: "deletion:activate"; session: string; diagram: string }
  | { kind: "deletion:preview"; stamp: Stamp; diagram: string; element: string }
  | { kind: "deletion:cancel"; token: string }
  | { kind: "deletion:confirm"; token: string }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "inspect-import"; bytes: Uint8Array }
  | { kind: "import"; bytes: Uint8Array; previous?: Stamp }
  // Browser save (archie #73): the worker encodes the active model and hands
  // the portable YAML back; the client publishes it through the File System
  // Access API. `another` marks a Save As (a fresh file, no baseline).
  | { kind: "export"; another: boolean };
export type Reply =
  | { id: number; view: View; error?: string }
  | { id: number; view: View; deletion: DeletionPreview; error?: string }
  | { id: number; view: View; export: { bytes: string; name: string }; error?: string };
export type Request = { id: number; command: Command };
