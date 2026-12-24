import type { ReactNode } from "react";
import type { TextAlignment } from "@archie/model/context";
import type { Stamp } from "./authority";
import { elementCaption } from "./diagram-presentation";
import { StepLabelField } from "./DrawingText";
import type { InspectorSelection } from "./inspector-selection";

type Props = {
  selection: InspectorSelection;
  editProperties?: ReactNode;
  noteProperties?: ReactNode;
  diagramProperties?: ReactNode;
  appearance?: ReactNode;
  status?: "Saving diagram text…" | "Saving changes before switching selection…";
  compact?: boolean;
  hidden?: boolean;
  elementName(id: string): string;
  step: {
    stamp: Stamp;
    scope: string;
    labelEditing: boolean;
    sequence?: ReactNode;
    save(id: string, stamp: Stamp, text: string): Promise<void>;
  };
  instanceAlignment: {
    busy: boolean;
    save(id: string, alignment: TextAlignment): void | Promise<void>;
  };
};

export function PropertiesInspector({
  selection,
  editProperties,
  noteProperties,
  diagramProperties,
  appearance,
  status,
  compact,
  hidden,
  elementName,
  step,
  instanceAlignment,
}: Props) {
  const stepProperties = selection.kind === "step" && (
    <>
      <h3>Step {selection.index + 1}</h3>
      <p>
        {elementName(selection.step.from)} → {elementName(selection.step.to)}
      </p>
      <StepLabelField
        key={step.scope + ":" + selection.step.id}
        label={selection.step.label}
        disabled={step.labelEditing}
        stamp={step.stamp}
        onSave={(stamp, text) => step.save(selection.step.id, stamp, text)}
      />
      {step.sequence}
      <p>
        Step {selection.index + 1} of {selection.count} — {elementName(selection.step.from)} to{" "}
        {elementName(selection.step.to)}
      </p>
    </>
  );
  const properties = status ? <p role="status">{status}</p> : editProperties || stepProperties;
  const content = properties || noteProperties || diagramProperties;
  if (compact && !content && !appearance) return null;

  return (
    <aside
      className={compact ? "properties compact-properties" : "properties"}
      aria-label={compact ? "Properties" : undefined}
      hidden={hidden}
    >
      <h2>Properties</h2>
      {content ||
        (!compact &&
          (selection.kind === "item" ? (
            <ItemReadback
              item={selection}
              elementName={elementName}
              instanceAlignment={instanceAlignment}
            />
          ) : (
            <p className="properties-empty">Nothing selected</p>
          )))}
      {appearance}
    </aside>
  );
}

function ItemReadback({
  item: { id, card, parent, arrow, arrowParent, instance },
  elementName,
  instanceAlignment,
}: Pick<Props, "elementName" | "instanceAlignment"> & {
  item: Extract<InspectorSelection, { kind: "item" }>;
}) {
  const depiction = card ?? parent;
  const name = instance && elementName(instance.element);
  return (
    <>
      <h3>
        {depiction
          ? elementCaption(depiction.item)
          : (arrow?.arrow.label ?? (name && "Instance of " + name))}
      </h3>
      <p>
        {card?.role ??
          (parent ? parent.role + " · Parent diagram shape" : undefined) ??
          arrow?.description ??
          (instance &&
            name + " · " + instance.count + (instance.count === 1 ? " replica" : " replicas"))}
      </p>
      {instance && (
        <label>
          Text alignment
          <select
            value={instance.alignment ?? "center"}
            disabled={instanceAlignment.busy}
            onChange={(event) =>
              void instanceAlignment.save(instance.id, event.target.value as TextAlignment)
            }
          >
            <option value="left">Left</option>
            <option value="center">Centre</option>
            <option value="right">Right</option>
          </select>
        </label>
      )}
      <p>{id}</p>
      {card?.item.responsibility && <p>{card.item.responsibility}</p>}
      {arrowParent && <p>Child of {arrowParent.label}</p>}
    </>
  );
}
