import { useEffect, useRef, useState } from "react";

const presets = [
  ["Blue", "#397ab4"],
  ["Teal", "#258780"],
  ["Green", "#557d44"],
  ["Amber", "#d99c39"],
  ["Red", "#b64f51"],
  ["Plum", "#8e649e"],
  ["Slate", "#667789"],
  ["White", "#ffffff"],
] as const;

type DraftColour = "clean" | "valid" | "invalid";

function normalizeHex(text: string): string | null {
  const hex = text.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(hex)) return "#" + hex;
  if (/^[0-9a-f]{3}$/.test(hex)) return "#" + [...hex].map((digit) => digit.repeat(2)).join("");
  return null;
}

function NativeColour({ colour, onChoose }: { colour: string; onChoose: (hex: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current) input.current.value = colour;
  }, [colour]);
  useEffect(() => {
    const control = input.current;
    if (!control) return;
    // React's onChange also follows intermediate input events from the native
    // picker. Commit only its final selection, not every shade previewed.
    const commit = () => {
      const selected = control.value;
      // Keep the swatch authoritative if the model rejects a pending edit.
      control.value = colour;
      onChoose(selected);
    };
    control.addEventListener("change", commit);
    return () => control.removeEventListener("change", commit);
  }, [colour, onChoose]);

  return (
    <label className="appearance-native-colour">
      <input ref={input} type="color" defaultValue={colour} />
      Custom colour
    </label>
  );
}

function HexColour({
  colour,
  onChoose,
  onDraftChange,
}: {
  colour: string;
  onChoose: (hex: string) => void;
  onDraftChange?: (status: DraftColour) => void;
}) {
  const [value, setValue] = useState(colour);
  const [invalid, setInvalid] = useState(false);

  return (
    <label className="appearance-hex-colour">
      Hex colour
      <input
        type="text"
        aria-invalid={invalid || undefined}
        autoComplete="off"
        maxLength={8}
        spellCheck={false}
        value={value}
        onBlur={() => {
          if (value === colour) return;
          const hex = normalizeHex(value);
          setInvalid(!hex);
          if (hex) onChoose(hex);
        }}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          setInvalid(false);
          onDraftChange?.(next === colour ? "clean" : normalizeHex(next) ? "valid" : "invalid");
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            setValue(colour);
            setInvalid(false);
            onDraftChange?.("clean");
          }
        }}
      />
      {invalid && <small role="alert">Enter a valid hex colour.</small>}
    </label>
  );
}

export function AppearanceColours({
  label,
  colour,
  customColour,
  onChoose,
  onDraftChange,
}: {
  label: string;
  colour: string;
  customColour: string | null;
  onChoose: (hex: string) => void;
  onDraftChange?: (status: DraftColour) => void;
}) {
  const [choice, setChoice] = useState(0);
  function pick(hex: string) {
    onDraftChange?.("clean");
    setChoice((old) => old + 1);
    onChoose(hex);
  }

  return (
    <div className="appearance-colours" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="appearance-swatches" role="group" aria-label="Colour presets">
        {presets.map(([name, hex]) => (
          <button
            aria-label={name + " " + hex}
            aria-pressed={customColour === hex}
            key={hex}
            onClick={() => pick(hex)}
            title={name + " " + hex}
            type="button"
          >
            <span style={{ backgroundColor: hex }} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="appearance-custom-colour-row">
        <NativeColour colour={colour} onChoose={pick} />
        <HexColour
          key={colour + ":" + choice}
          colour={colour}
          onChoose={pick}
          onDraftChange={onDraftChange}
        />
      </div>
    </div>
  );
}
