import { useRef, useState } from "react";
import type { Stamp } from "./authority";

export type DrawingTextTarget = {
  kind: "name" | "instance-name" | "arrow" | "step" | "note";
  id: string;
};

export function StepLabelField({
  label,
  stamp,
  disabled,
  onSave,
}: {
  label: string;
  stamp: Stamp;
  disabled: boolean;
  onSave: (stamp: Stamp, text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const capture = useRef<Stamp | null>(null);
  async function commit(text: string) {
    const expected = capture.current;
    capture.current = null;
    if (!expected || text === label) {
      setDraft(null);
      return;
    }
    setPending(true);
    try {
      await onSave(expected, text);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setDraft(null);
      setPending(false);
    }
  }
  return (
    <>
      <label>
        Label
        <input
          disabled={disabled || pending}
          value={draft ?? label}
          onChange={(event) => {
            capture.current ??= stamp;
            setDraft(event.currentTarget.value);
            setError("");
          }}
          onBlur={(event) => void commit(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              event.stopPropagation();
              capture.current = null;
              setDraft(null);
              setError("");
              event.currentTarget.blur();
            } else if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
