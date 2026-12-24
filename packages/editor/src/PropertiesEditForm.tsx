import type { FormEvent, Ref } from "react";
import {
  depictionSizeLimits,
  isSharedLandscapeArrow,
  previewSharedArrowRetarget,
  suggestedId,
  type ArrowRoute,
  type DepictionSize,
  type Diagram,
  type Element,
  type Model,
  type Point,
  type TextAlignment,
} from "@archie/model/context";
import { ArrowAppearance } from "./ArrowAppearance";
import { elementCaption } from "./diagram-presentation";
import type { PropertyDraft, ArrowDraft, ArrowPropertyPatch } from "./property-drafts";
import type { InspectorSelection, InspectorScene } from "./inspector-selection";

type FormProps = {
  model: Model;
  drawing: Diagram;
  scene: InspectorScene;
  selection: InspectorSelection;
  formDraft: PropertyDraft;
  panel: Ref<HTMLDivElement>;
  narrow: boolean;
  isEditing: boolean;
  waiting: boolean;
  changed: boolean;
  err: string;
  arrowError?: string;
  themeInk: string;
  elementName(id: string): string;
  fieldFocused(field: HTMLElement): void;
  commitText(draft: PropertyDraft): void;
  apply(event: FormEvent): void;
  update(draft: PropertyDraft, immediate?: boolean): void;
  updateArrow(draft: ArrowDraft, patch: ArrowPropertyPatch, immediate?: boolean): void;
  choosePosition(draft: PropertyDraft): void;
  dismiss(): void;
};

export function PropertiesEditForm({
  model,
  drawing,
  scene,
  selection,
  formDraft,
  panel,
  narrow,
  isEditing,
  waiting,
  changed,
  err,
  arrowError,
  themeInk,
  elementName,
  fieldFocused,
  commitText,
  apply,
  update,
  updateArrow,
  choosePosition,
  dismiss,
}: FormProps) {
  const current = drawing.id;
  const selectedCard = selection.kind === "item" ? selection.card : undefined;
  const selectedArrow = selection.kind === "item" ? selection.arrow : undefined;
  const selectedArrowParent = selection.kind === "item" ? selection.arrowParent : undefined;
  const savedArrowLayout = drawing.arrowLayouts?.find((layout) => layout.arrow === formDraft.old);
  const sharedArrow =
    formDraft?.type === "arrow" &&
    formDraft.old &&
    isSharedLandscapeArrow(model, current, formDraft.old);
  const availableLandscapeEndpoints = sharedArrow
    ? model.elements.filter(
        (element) =>
          (element.kind === "person" || element.kind === "system") &&
          !scene.cards.some((card) => card.item.id === element.id) &&
          !scene.ghosts.some((card) => card.item.id === element.id),
      )
    : [];
  const sharedArrowPreview = (() => {
    if (
      !sharedArrow ||
      formDraft?.type !== "arrow" ||
      !formDraft.old ||
      !formDraft.from ||
      !formDraft.to
    )
      return null;
    try {
      return {
        changes: previewSharedArrowRetarget(model, current, {
          id: formDraft.old,
          source: formDraft.from,
          target: formDraft.to,
        }),
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  })();

  return (
    <div
      ref={panel}
      onFocus={(e) => {
        if ((e.target as HTMLElement).matches("input,select,textarea"))
          fieldFocused(e.target as HTMLElement);
      }}
    >
      <form
        onSubmit={apply}
        aria-busy={waiting}
        onBlur={(event) => {
          if (event.target.matches("input,textarea")) commitText(formDraft);
        }}
        onKeyDown={(event) => {
          if (
            !formDraft.old ||
            event.key !== "Enter" ||
            event.nativeEvent.isComposing ||
            !event.target ||
            !(event.target instanceof HTMLInputElement)
          )
            return;
          event.preventDefault();
          event.target.blur();
        }}
      >
        {formDraft.old && (
          <>
            <h3>
              {(selectedCard && elementCaption(selectedCard.item)) ||
                selectedArrow?.arrow.label ||
                selectedArrow?.description}
            </h3>
            {selectedCard?.role && <p>{selectedCard.role}</p>}
            {selectedArrow && (
              <p>
                {selectedArrow.description} · {selectedArrow.arrow.id}
              </p>
            )}
          </>
        )}
        {selectedArrowParent && <p>Child of {selectedArrowParent.label}</p>}
        {formDraft.type === "element" ? (
          <>
            <label>
              Name
              <input
                required={!formDraft.old}
                value={formDraft.item.name}
                onChange={(e) => {
                  const name = e.target.value;
                  update({
                    ...formDraft,
                    item: {
                      ...formDraft.item,
                      name,
                      id: formDraft.idEdited ? formDraft.item.id : suggestedId(model, name),
                    },
                  });
                }}
              />
            </label>
            {formDraft.item.kind === "container" && (
              <label>
                Shape
                <select
                  value={formDraft.item.shape ?? "box"}
                  onChange={(e) =>
                    update(
                      {
                        ...formDraft,
                        item: { ...formDraft.item, shape: e.target.value as Element["shape"] },
                      },
                      true,
                    )
                  }
                >
                  <option value="box">Generic box</option>
                  <option value="browser">Browser</option>
                  <option value="shell">Server application</option>
                  <option value="folder">Static files</option>
                  <option value="cylinder">Database</option>
                  <option value="bucket">Object store</option>
                </select>
              </label>
            )}
            {(formDraft.item.kind === "container" || formDraft.item.kind === "component") && (
              <label>
                Technology
                <input
                  value={formDraft.item.technology ?? ""}
                  onChange={(e) =>
                    update({
                      ...formDraft,
                      item: { ...formDraft.item, technology: e.target.value },
                    })
                  }
                />
              </label>
            )}
            <label>
              Identifier
              <input
                name="identifier"
                value={formDraft.item.id}
                onChange={(e) =>
                  update({
                    ...formDraft,
                    idEdited: true,
                    item: { ...formDraft.item, id: e.target.value },
                  })
                }
              />
            </label>
            {formDraft.item.kind === "system" && (
              <label>
                Context role
                <select
                  value={formDraft.focal ? "focal" : "neighbour"}
                  onChange={(e) =>
                    update({ ...formDraft, focal: e.target.value === "focal" }, true)
                  }
                >
                  <option value="focal">System</option>
                  <option value="neighbour">External System</option>
                </select>
              </label>
            )}
            <label>
              {/* The detail field's label follows the kind (archie #10): a
                  code construct's detail is its signature, attributes, columns
                  — the model field stays responsibility. */}
              {CODE_DETAIL_LABELS[formDraft.item.kind] ?? "Responsibility"}
              <textarea
                value={formDraft.item.responsibility}
                onChange={(e) =>
                  update({
                    ...formDraft,
                    item: { ...formDraft.item, responsibility: e.target.value },
                  })
                }
              />
            </label>
            <label>
              Text alignment
              <select
                value={formDraft.alignment ?? "center"}
                onChange={(e) =>
                  update({ ...formDraft, alignment: e.target.value as TextAlignment }, true)
                }
              >
                <option value="left">Left</option>
                <option value="center">Centre</option>
                <option value="right">Right</option>
              </select>
            </label>
            <Coordinates
              point={formDraft.position}
              set={(position) => update({ ...formDraft, position })}
            />
            {formDraft.old &&
              formDraft.item.kind === "container" &&
              drawing.kind !== "dynamic" &&
              selectedCard && (
                <Dimensions
                  size={
                    formDraft.size ?? { width: selectedCard.width, height: selectedCard.height }
                  }
                  set={(size) => update({ ...formDraft, size })}
                />
              )}
            {narrow && (
              <button type="button" onClick={() => choosePosition(formDraft)}>
                Choose canvas position
              </button>
            )}
          </>
        ) : (
          <>
            {(["from", "to"] as const).map((k) => (
              <label key={k}>
                {k === "from" ? "From" : "To"}
                <select
                  required
                  value={formDraft[k]}
                  onChange={(e) => updateArrow(formDraft, { [k]: e.target.value }, true)}
                >
                  <option value="">Select element</option>
                  {/* The candidate lists cover every valid endpoint on this
                      drawing (archie #75): the placed cards AND the read-only
                      parent-context ghosts rendered outside the boundary — the
                      same set `isEndpoint` accepts, so the properties form and
                      the canvas gestures agree. */}
                  {scene.cards.map((c) => (
                    <option key={c.item.id} value={c.item.id}>
                      {c.item.name} ({c.item.id})
                    </option>
                  ))}
                  {scene.ghosts
                    .filter((g) => !scene.cards.some((c) => c.item.id === g.item.id))
                    .map((g) => (
                      <option key={g.item.id} value={g.item.id}>
                        {g.item.name} ({g.item.id}) — parent context
                      </option>
                    ))}
                  {availableLandscapeEndpoints.map((element) => (
                    <option key={element.id} value={element.id}>
                      {element.name} ({element.id}) — add to landscapes
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              Label
              <input
                value={formDraft.label}
                onChange={(e) => updateArrow(formDraft, { label: e.target.value })}
              />
            </label>
            {/* Label and protocol commit on blur or Enter; existing IDs remain
                immutable because drawings reference them. */}
            <label>
              Protocol
              <input
                value={formDraft.protocol}
                placeholder="Optional"
                onChange={(e) => updateArrow(formDraft, { protocol: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="small-property-action"
              disabled={formDraft.protocol.trim() === "Undecided"}
              onClick={() => updateArrow(formDraft, { protocol: "Undecided" }, true)}
            >
              Mark protocol undecided
            </button>
            {formDraft.old &&
              drawing.kind !== "dynamic" &&
              drawing.relationships.includes(formDraft.old) &&
              selectedArrow && (
                <>
                  <label>
                    Route
                    <select
                      value={
                        (formDraft.layout?.route === undefined
                          ? savedArrowLayout?.route
                          : formDraft.layout.route) ?? "auto"
                      }
                      onChange={(event) => {
                        const route =
                          event.target.value === "auto" ? null : (event.target.value as ArrowRoute);
                        updateArrow(formDraft, { layout: { route } }, true);
                      }}
                    >
                      <option value="auto">Auto</option>
                      <option value="straight">Straight</option>
                      <option value="angled">Angled</option>
                      <option value="curved">Curved</option>
                    </select>
                  </label>
                  {(formDraft.label || formDraft.protocol) && (
                    <>
                      <Coordinates
                        labelPrefix="Label "
                        point={formDraft.layout?.label ?? selectedArrow.centre}
                        set={(label, axis) =>
                          updateArrow(formDraft, {
                            coordinate: { axis, value: label[axis], fallback: label },
                          })
                        }
                      />
                      {(formDraft.layout?.label === undefined
                        ? savedArrowLayout?.label
                        : formDraft.layout.label) && (
                        <button
                          type="button"
                          onClick={() => updateArrow(formDraft, { layout: { label: null } }, true)}
                        >
                          Reset label position
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            {formDraft.old && drawing.relationships.includes(formDraft.old) && (
              <ArrowAppearance
                key={current + ":" + formDraft.old}
                themeColour={themeInk}
                colour={
                  (formDraft.layout?.colour === undefined
                    ? savedArrowLayout?.colour
                    : formDraft.layout.colour) ?? null
                }
                lineStyle={
                  (formDraft.layout?.lineStyle === undefined
                    ? savedArrowLayout?.lineStyle
                    : formDraft.layout.lineStyle) ?? null
                }
                onChange={(layout) => updateArrow(formDraft, { layout, appearance: true }, true)}
              />
            )}
            {!formDraft.old && (
              <label>
                Identifier
                <input
                  name="identifier"
                  value={formDraft.identifier}
                  placeholder="Optional"
                  onChange={(e) => update({ ...formDraft, identifier: e.target.value })}
                />
              </label>
            )}
            {formDraft.from && formDraft.to && (
              <p>
                {model.elements.find((e) => e.id === formDraft.from)?.name} →{" "}
                {model.elements.find((e) => e.id === formDraft.to)?.name}
              </p>
            )}
          </>
        )}
        {sharedArrow && (
          <p>Changing an endpoint can add it to other landscapes that show this relationship.</p>
        )}
        {sharedArrowPreview?.changes && sharedArrowPreview.changes.length > 0 && (
          <section aria-label="Landscape placement changes" aria-live="polite">
            <p>This edit also places:</p>
            <ul>
              {sharedArrowPreview.changes.map(({ diagramId, elementId }) => (
                <li key={diagramId + ":" + elementId}>
                  {elementName(elementId)} in{" "}
                  {model.diagrams.find((diagram) => diagram.id === diagramId)?.title}
                </li>
              ))}
            </ul>
          </section>
        )}
        {(err || sharedArrowPreview?.error) && (
          <p role="alert">{err || sharedArrowPreview?.error}</p>
        )}
        {arrowError && <p role="alert">{arrowError}</p>}
        {!formDraft.old && (
          <div className="actions">
            <button
              className="primary"
              disabled={!changed || waiting || !!sharedArrowPreview?.error}
            >
              {formDraft.type === "arrow" ? "Add arrow" : "Add"}
            </button>
            <button type="button" onClick={dismiss} disabled={!isEditing || waiting}>
              Cancel
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

// The detail field's label per element kind (archie #10): an architecture
// element's detail is its responsibility; a code construct's detail is the
// construct-specific text — an operation signature, attributes, a column. The
// model field stays the same responsibility; only the form label changes.
const CODE_DETAIL_LABELS: Partial<Record<Element["kind"], string>> = {
  class: "Attributes",
  interface: "Operations",
  function: "Signature",
  type: "Definition",
  table: "Columns",
};
function Coordinates({
  point,
  set,
  labelPrefix = "",
}: {
  point: Point;
  set: (p: Point, axis: keyof Point) => void;
  labelPrefix?: string;
}) {
  return (
    <div className="coords">
      {(["x", "y"] as const).map((k) => (
        <label key={k}>
          {labelPrefix + k.toUpperCase()}
          <input
            name={k}
            type="number"
            required
            step="any"
            min="-1000000"
            max="1000000"
            value={Number.isNaN(point[k]) ? "" : point[k]}
            onChange={(e) => set({ ...point, [k]: e.target.valueAsNumber }, k)}
          />
        </label>
      ))}
    </div>
  );
}

function Dimensions({ size, set }: { size: DepictionSize; set: (size: DepictionSize) => void }) {
  return (
    <div className="coords">
      {(["width", "height"] as const).map((key) => (
        <label
          key={key}
          title={key === "height" ? "Minimum height. Text may make the box taller." : undefined}
        >
          {key === "width" ? "Width" : "Height"}
          <input
            name={key}
            type="number"
            required
            step="any"
            min={depictionSizeLimits[key].min}
            max={depictionSizeLimits[key].max}
            value={Number.isNaN(size[key]) ? "" : size[key]}
            onChange={(event) => set({ ...size, [key]: event.target.valueAsNumber })}
          />
        </label>
      ))}
    </div>
  );
}
