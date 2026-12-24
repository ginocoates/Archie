import { useLayoutEffect, useRef, useState } from "react";

export type DiagramDetails = { title: string; scopeText: string };
export type DiagramDetailField = keyof DiagramDetails;
type Draft = { value: string; baseline: string };

export function DiagramProperties({
  details,
  titleFocus,
  onTitleFocused,
  disabled,
  onSave,
}: {
  details: DiagramDetails;
  titleFocus?: number;
  onTitleFocused: () => void;
  disabled: boolean;
  onSave: (field: DiagramDetailField, value: string, before: string) => Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Partial<Record<DiagramDetailField, Draft>>>({});
  const [error, setError] = useState("");
  const titleField = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (titleFocus === undefined) return;
    const field = titleField.current;
    if (field && field.getClientRects().length) {
      field.focus();
      field.select();
      if (document.activeElement === field) onTitleFocused();
    }
  }, [titleFocus, onTitleFocused]);

  function update(field: DiagramDetailField, value: string) {
    setDrafts((current) => ({
      ...current,
      [field]: { value, baseline: current[field]?.baseline ?? details[field] },
    }));
    setError("");
  }

  async function commit(field: DiagramDetailField) {
    const submitted = drafts[field];
    if (!submitted) return;
    const value = submitted.value.trim();
    let committed = false;
    try {
      if (value !== submitted.baseline) await onSave(field, value, submitted.baseline);
      committed = true;
      setError("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setDrafts((current) => {
        const latest = current[field];
        if (latest === submitted) return { ...current, [field]: undefined };
        // The field may already have been edited again during its write.
        if (committed && latest?.baseline === submitted.baseline)
          return { ...current, [field]: { ...latest, baseline: value } };
        return current;
      });
    }
  }

  return (
    <form
      aria-label="Diagram properties"
      className="diagram-properties-form"
      onSubmit={(event) => event.preventDefault()}
    >
      <h3>Diagram</h3>
      <label>
        Title
        <input
          ref={titleField}
          disabled={disabled}
          maxLength={4096}
          value={drafts.title?.value ?? details.title}
          onChange={(event) => update("title", event.target.value)}
          onBlur={() => void commit("title")}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
        />
      </label>
      <label>
        Description
        <textarea
          disabled={disabled}
          maxLength={320}
          rows={3}
          value={drafts.scopeText?.value ?? details.scopeText}
          onChange={(event) => update("scopeText", event.target.value)}
          onBlur={() => void commit("scopeText")}
          onKeyDown={(event) => {
            if (
              event.key !== "Enter" ||
              (!event.ctrlKey && !event.metaKey) ||
              event.nativeEvent.isComposing
            )
              return;
            event.preventDefault();
            event.currentTarget.blur();
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
