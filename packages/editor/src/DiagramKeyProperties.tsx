import { useState, type KeyboardEvent } from "react";
import type { DiagramKeyContent, NotationKey } from "@archie/model/context";
import type { NotationSample } from "./DiagramKey";

export type DiagramKeyField = NotationKey | "notes";

export function keyNotes(value: string) {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export function keyFieldValue(key: DiagramKeyContent | undefined, field: DiagramKeyField) {
  return field === "notes" ? (key?.notes.join("\n") ?? "") : (key?.explanations[field] ?? "");
}

type Draft = { value: string; before: string };

export function DiagramKeyProperties({
  content,
  samples,
  disabled,
  onSave,
}: {
  content?: DiagramKeyContent;
  samples: Pick<NotationSample, "key" | "label">[];
  disabled: boolean;
  onSave: (field: DiagramKeyField, value: string, before: string) => Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Partial<Record<DiagramKeyField, Draft>>>({});
  const [error, setError] = useState("");
  const text = (field: DiagramKeyField) => drafts[field]?.value ?? keyFieldValue(content, field);

  function update(field: DiagramKeyField, value: string) {
    setError("");
    setDrafts((current) => ({
      ...current,
      [field]: { value, before: current[field]?.before ?? keyFieldValue(content, field) },
    }));
  }

  async function commit(field: DiagramKeyField) {
    const submitted = drafts[field];
    if (!submitted) return;
    const notes = field === "notes" ? keyNotes(submitted.value) : [];
    if (notes.length > 24 || notes.some((note) => note.length > 240)) {
      setError("Use up to 24 lines, with no more than 240 characters on each line.");
      return;
    }
    const value = field === "notes" ? notes.join("\n") : submitted.value.trim();
    try {
      if (value !== submitted.before) await onSave(field, value, submitted.before);
      setDrafts((current) => {
        const latest = current[field];
        if (latest === submitted) return { ...current, [field]: undefined };
        return latest?.before === submitted.before
          ? { ...current, [field]: { ...latest, before: value } }
          : current;
      });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }

  function keyboard(
    event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    field: DiagramKeyField,
  ) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && drafts[field]) {
      event.preventDefault();
      event.stopPropagation();
      setDrafts((current) => ({ ...current, [field]: undefined }));
      setError("");
    } else if (event.key === "Enter" && (field !== "notes" || event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.currentTarget.blur();
    }
  }

  return (
    <form
      aria-label="Diagram key properties"
      className="diagram-properties-form"
      onSubmit={(event) => event.preventDefault()}
    >
      <h3>Diagram key</h3>
      <fieldset disabled={disabled}>
        <legend>Symbol explanations</legend>
        {samples.map(({ key: field, label }) => (
          <label key={field}>
            {label}
            <input
              aria-label={"Explanation for " + label}
              maxLength={240}
              placeholder="Add an explanation"
              value={text(field)}
              onChange={(e) => update(field, e.target.value)}
              onBlur={() => void commit(field)}
              onKeyDown={(event) => keyboard(event, field)}
            />
          </label>
        ))}
        {!samples.length && <p>No symbols on this diagram.</p>}
        <label>
          Abbreviations and notes (one per line)
          <textarea
            rows={4}
            maxLength={5784}
            value={text("notes")}
            onChange={(e) => update("notes", e.target.value)}
            onBlur={() => void commit("notes")}
            onKeyDown={(event) => keyboard(event, "notes")}
          />
        </label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
