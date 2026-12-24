import { useRef, useState } from "react";
import type { DiagramNote, DiagramNoteFormatPatch, TextAlignment } from "@archie/model/context";
import { AppearanceColours } from "./AppearanceColours";
import { DepictionIconPicker } from "./DepictionIconPicker";

export function StickyNoteProperties({
  note,
  defaultFill,
  onSave,
  onFormat,
}: {
  note: DiagramNote;
  defaultFill: string;
  onSave: (value: string, baseline: string) => Promise<void>;
  onFormat: (patch: DiagramNoteFormatPatch) => Promise<void>;
}) {
  const { text, alignment, fill, icon } = note;
  const [draft, setDraft] = useState<{ value: string; baseline: string }>();
  const [error, setError] = useState("");
  const textWrite = useRef<Promise<void> | undefined>(undefined);
  const formatWrite = useRef(false);
  const [formatting, setFormatting] = useState(false);

  async function applyFormat(patch: DiagramNoteFormatPatch) {
    if (formatWrite.current) return;
    formatWrite.current = true;
    setFormatting(true);
    setError("");
    try {
      // Clicking a format control can also blur the note text. Let that edit
      // settle before dispatching the separate formatting action.
      await textWrite.current;
      await onFormat(patch);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      formatWrite.current = false;
      setFormatting(false);
    }
  }

  async function commit() {
    if (!draft || draft.value.trim() === draft.baseline) return;
    const value = draft.value.trim();
    if (!value) {
      setError("Enter some text for the sticky note.");
      return;
    }
    const pending = onSave(value, draft.baseline);
    textWrite.current = pending;
    try {
      await pending;
      setDraft((current) =>
        current === draft ? undefined : current && { ...current, baseline: value },
      );
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      if (textWrite.current === pending) textWrite.current = undefined;
    }
  }

  return (
    <div className="diagram-properties-form">
      <h3>Sticky note</h3>
      <label>
        Note
        <textarea
          rows={4}
          maxLength={1024}
          readOnly={formatting}
          value={draft?.value ?? text}
          onChange={(event) => {
            setError("");
            setDraft({ value: event.target.value, baseline: draft?.baseline ?? text });
          }}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (
              event.key !== "Enter" ||
              !(event.metaKey || event.ctrlKey) ||
              event.nativeEvent.isComposing
            )
              return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
        />
      </label>
      <fieldset className="note-format" aria-label="Note formatting" disabled={formatting}>
        <label>
          Text alignment
          <select
            value={alignment ?? "left"}
            onChange={(event) => {
              const align = event.target.value as TextAlignment;
              void applyFormat({ alignment: align === "left" ? null : align });
            }}
          >
            <option value="left">Left</option>
            <option value="center">Centre</option>
            <option value="right">Right</option>
          </select>
        </label>
        <AppearanceColours
          label="Fill colour"
          colour={fill ?? defaultFill}
          customColour={fill ?? null}
          onChoose={(next) => {
            if (next !== (fill ?? defaultFill)) void applyFormat({ fill: next });
          }}
        />
        {fill && (
          <button
            type="button"
            className="small-property-action"
            onClick={() => void applyFormat({ fill: null })}
          >
            Reset note colour
          </button>
        )}
        <DepictionIconPicker
          value={icon ?? null}
          onChoose={(next) => {
            if (next !== (icon ?? null)) void applyFormat({ icon: next });
          }}
        />
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
