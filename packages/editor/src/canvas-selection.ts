export type StepSelection = { kind: "step"; id: string };

/** Interaction IDs are local to their diagram. They can overlap model-object IDs. */
export type CanvasSelection =
  { kind: "diagram-item"; id: string } | { kind: "instance"; id: string } | StepSelection;
