import type { Model, Intent } from "./types";
import { reuseRevision } from "./history-revision";

/** One labeled reversible change set per accepted edit. Unchanged data is
 * shared between immutable revisions. */
export type HistoryEntry = { label: string; before: Model; after: Model };

export function historyRevision(before: Model, after: Model, previous?: Model) {
  const base = previous ? reuseRevision(previous, before) : before;
  return { before: base, after: reuseRevision(base, after) };
}

/** One undo history per activated model, in save order. In-memory only (ADR 0007): it
 * lives while the app is open and is discarded on close/reopen, never persisted. */
export class EditHistory {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  /** Record an accepted edit and clear any previous Redo branch (scenario 28). */
  record(label: string, before: Model, after: Model): void {
    const previous = this.undoStack.at(-1)?.after ?? this.redoStack.at(-1)?.before;
    this.undoStack.push({ label, ...historyRevision(before, after, previous) });
    this.redoStack.length = 0;
  }

  /** Step back one entry onto the redo stack; undefined when nothing is undoable. */
  undo(): HistoryEntry | undefined {
    const entry = this.undoStack.pop();
    if (!entry) return undefined;
    this.redoStack.push(entry);
    return entry;
  }

  /** Step forward one entry onto the undo stack; undefined when nothing is redoable. */
  redo(): HistoryEntry | undefined {
    const entry = this.redoStack.pop();
    if (!entry) return undefined;
    this.undoStack.push(entry);
    return entry;
  }

  /** Label of the action Undo would perform, else undefined. */
  get undoLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label;
  }

  /** Label of the action Redo would perform, else undefined. */
  get redoLabel(): string | undefined {
    return this.redoStack[this.redoStack.length - 1]?.label;
  }
}

function elementName(model: Model, id: string): string {
  return model.elements.find((e) => e.id === id)?.name ?? id;
}

/** A human-readable label naming one edit, e.g. "Move Application B". An exhaustive
 * switch over the discriminated Intent union — a future intent type fails the build
 * instead of silently getting a wrong label. Names resolve from the intent where it
 * carries them (addElement/editElement/addArrow/editArrow) and from the pre-edit model
 * otherwise (moveElement/placeExisting/expandElement/addArrow endpoints); editElement
 * resolves from the intent, never the model, because it may change the element's id
 * (previousId). */
export function describeIntent(model: Model, intent: Intent): string {
  switch (intent.type) {
    case "addElement":
      return "Add " + intent.element.name;
    case "editElement":
      return "Edit " + intent.element.name;
    case "renameElement":
      return "Edit " + intent.name;
    case "placeExisting":
      return "Place " + elementName(model, intent.elementId);
    case "removeDepiction":
      return "Remove " + elementName(model, intent.elementId) + " from drawing";
    // Deployment instances (archie #17): the labels name the shared element
    // the instance refers to, resolved from the pre-edit model.
    case "addInstance":
      return "Add instance of " + elementName(model, intent.instance.element);
    case "editInstance":
      return "Edit instance of " + elementName(model, intent.instance.element);
    case "setInstanceFill":
      return (
        "Change appearance of instance of " +
        elementName(
          model,
          model.diagrams
            .find((d) => d.id === intent.diagramId)
            ?.instances?.find((i) => i.id === intent.instanceId)?.element ?? "",
        )
      );
    case "moveInstance":
      return (
        "Move instance of " +
        elementName(
          model,
          model.diagrams
            .find((d) => d.id === intent.diagramId)
            ?.instances?.find((i) => i.id === intent.instanceId)?.element ?? "",
        )
      );
    case "deleteInstance":
      return (
        "Delete instance of " +
        elementName(
          model,
          model.diagrams
            .find((d) => d.id === intent.diagramId)
            ?.instances?.find((i) => i.id === intent.instanceId)?.element ?? "",
        )
      );
    case "setDiagramDetails":
      return "Edit diagram details";
    case "setDiagramTitleBlock":
      return intent.visible !== undefined
        ? intent.visible
          ? "Add diagram title"
          : "Remove diagram title"
        : intent.position
          ? "Move diagram title"
          : "Reset diagram title position";
    case "setDiagramKey":
      return "Edit diagram key";
    case "setDiagramKeyPosition":
      return intent.position ? "Move diagram key" : "Reset diagram key position";
    case "setDiagramKeyVisibility":
      return intent.visible ? "Show diagram key" : "Hide diagram key";
    case "setArrowAppearance":
      return "Change relationship appearance";
    case "setModelPresentation":
      return intent.presentation.style !== undefined && intent.presentation.font !== undefined
        ? "Change model drawing style and font"
        : intent.presentation.style !== undefined
          ? "Change model drawing style"
          : "Change model drawing font";
    case "setModelName":
      return "Rename model";
    case "setModelTheme":
      return "Change model theme";
    case "setDepictionAppearance":
      return "Change appearance of " + elementName(model, intent.elementId);
    case "setArrowColour":
      return "Change relationship colour";
    case "addVisualGroup":
      return "Group as " + intent.group.label;
    case "editVisualGroup":
      return "Edit group " + intent.group.label;
    case "moveVisualGroup":
    case "removeVisualGroup": {
      const group = model.diagrams
        .find((drawing) => drawing.id === intent.diagramId)
        ?.visualGroups?.find((group) => group.id === intent.groupId);
      return (intent.type === "moveVisualGroup" ? "Move " : "Ungroup ") + (group?.label ?? "group");
    }
    case "moveDiagramNote":
      return "Move sticky note";
    case "formatDiagramNote":
      return "Format sticky note";
    case "editDiagramNote":
      return "Edit sticky note";
    case "addDiagramNote":
      return "Add note";
    case "deleteDiagramNote":
      return "Delete sticky note";
    case "layoutSelection":
      if (intent.layout.type === "align-top") return "Align top";
      return {
        move: "Move selection",
        "align-left": "Align left",
        "distribute-x": "Distribute horizontally",
      }[intent.layout.type];
    case "moveElement":
    case "moveSequenceParticipant":
      return "Move " + elementName(model, intent.elementId);
    case "relocateComponent":
      return "Move " + elementName(model, intent.componentId);
    case "addArrow":
      return (
        "Connect " +
        elementName(model, intent.arrow.source) +
        " to " +
        elementName(model, intent.arrow.target)
      );
    case "editArrow":
      return "Edit " + intent.arrow.label;
    case "deleteArrow":
      return (
        "Delete " +
        (model.relationships.find((a) => a.id === intent.arrowId)?.label ?? intent.arrowId)
      );
    case "expandElement":
      return "Expand " + elementName(model, intent.elementId);
    case "addLandscape":
      return "Create landscape " + intent.title;
    case "addDynamic":
      return "Create dynamic diagram " + intent.title;
    case "addDeployment":
      return "Create deployment diagram " + intent.title;
    case "setSequenceFrame":
      return "Change sequence frame";
    case "addSequenceItem":
      return "Add sequence " + intent.item.kind;
    case "editSequenceItem":
      return "Edit sequence " + intent.item.kind;
    case "deleteSequenceItem":
      return "Delete sequence item";
    case "addStep":
      return "Add step " + (intent.step.label || intent.step.id);
    case "editStep":
      return "Edit " + intent.step.label;
    case "moveStep":
      return (
        "Reorder " +
        (model.diagrams
          .find((d) => d.id === intent.diagramId)
          ?.steps?.find((s) => s.id === intent.stepId)?.label ?? intent.stepId)
      );
    case "deleteStep":
      return (
        "Delete step " +
        (model.diagrams
          .find((d) => d.id === intent.diagramId)
          ?.steps?.find((s) => s.id === intent.stepId)?.label ?? intent.stepId)
      );
    case "renameDiagram":
      return (
        "Rename " +
        (model.diagrams.find((d) => d.id === intent.diagramId)?.title ?? intent.diagramId)
      );
    case "deleteDiagram":
      return (
        "Delete " +
        (model.diagrams.find((d) => d.id === intent.diagramId)?.title ?? intent.diagramId)
      );
  }
}
