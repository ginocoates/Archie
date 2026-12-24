import { useEffect, useState, type ReactNode } from "react";
import { stepZoom, zoomLabel, zoomLevels, type CanvasZoom } from "./canvas-viewport";

const preference = "archie.editor.toolbar-visible";

export function useToolbarVisibility() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    try {
      setVisible(localStorage.getItem(preference) !== "false");
    } catch {
      // The toolbar still works when storage is unavailable.
    }
  }, []);
  function setToolbarVisible(next: boolean) {
    setVisible(next);
    try {
      localStorage.setItem(preference, String(next));
    } catch {
      // Keep the current window preference even if it cannot be saved.
    }
  }
  return [visible, setToolbarVisible] as const;
}

type Command = { label: string; disabled?: boolean; onSelect: () => void };
type Tool = "select" | "pan" | "arrow";
const icons: Record<string, ReactNode> = {
  save: <path d="M4 3h11l3 3v12H4zM7 3v5h7V3M7 18v-6h8v6" />,
  undo: <path d="m8 5-4 4 4 4M4 9h8a5 5 0 0 1 5 5v2" />,
  redo: <path d="m12 5 4 4-4 4m4-4H8a5 5 0 0 0-5 5v2" />,
  select: <path d="m5 3 11 9-5 1-2 5z" />,
  pan: (
    <path d="M7 10V4a1.2 1.2 0 0 1 2.4 0v5-7a1.2 1.2 0 0 1 2.4 0v7-5a1.2 1.2 0 0 1 2.4 0v5-2a1.2 1.2 0 0 1 2.4 0v6a5 5 0 0 1-5 5H10c-2 0-3.1-1-4.5-3.1L3 11.5a1.2 1.2 0 0 1 2-1.4L7 12" />
  ),
  arrow: <path d="M4 16 16 4M9 4h7v7" />,
  out: <path d="M5 10h10" />,
  in: <path d="M5 10h10m-5-5v10" />,
  fit: <path d="M8 4H4v4m8-4h4v4m0 4v4h-4m-4 0H4v-4M8 8h4v4H8z" />,
};

function Button({
  icon,
  label,
  disabled,
  onSelect,
  pressed,
}: Command & { icon: keyof typeof icons; pressed?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onSelect}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20">
        {icons[icon]}
      </svg>
    </button>
  );
}

export function EditorToolbar({
  save,
  undo,
  redo,
  tool,
  toolDisabled,
  arrowLabel,
  onTool,
  zoom,
  onZoom,
  onFit,
}: {
  save?: Command;
  undo: Command;
  redo: Command;
  tool: Tool;
  toolDisabled: boolean;
  arrowLabel: string;
  onTool: (tool: Tool) => void;
  zoom: CanvasZoom;
  onZoom: (zoom: CanvasZoom) => void;
  onFit: () => void;
}) {
  return (
    <div role="toolbar" aria-label="Editor tools" className="editor-toolbar">
      {save && (
        <div role="group" aria-label="File actions">
          <Button icon="save" {...save} />
        </div>
      )}
      <div role="group" aria-label="History">
        <Button icon="undo" {...undo} />
        <Button icon="redo" {...redo} />
      </div>
      <div role="group" aria-label="Canvas tools">
        {(
          [
            ["select", "Select tool"],
            ["pan", "Pan tool"],
            ["arrow", arrowLabel + " tool"],
          ] as const
        ).map(([mode, label]) => (
          <Button
            key={mode}
            icon={mode}
            label={label}
            pressed={tool === mode}
            disabled={toolDisabled}
            onSelect={() => onTool(mode)}
          />
        ))}
      </div>
      <div role="group" aria-label="Zoom controls">
        <Button
          icon="out"
          label="Zoom out"
          disabled={stepZoom(zoom, -1) === zoom}
          onSelect={() => onZoom(stepZoom(zoom, -1))}
        />
        <select
          aria-label="Zoom level"
          title="Zoom level"
          value={zoom}
          onChange={(event) => onZoom(Number(event.currentTarget.value))}
        >
          {!zoomLevels.some((level) => level === zoom) && (
            <option value={zoom}>{zoomLabel(zoom)}</option>
          )}
          {zoomLevels.map((level) => (
            <option key={level} value={level}>
              {zoomLabel(level)}
            </option>
          ))}
        </select>
        <Button
          icon="in"
          label="Zoom in"
          disabled={stepZoom(zoom, 1) === zoom}
          onSelect={() => onZoom(stepZoom(zoom, 1))}
        />
        <Button icon="fit" label="Fit to diagram" onSelect={onFit} />
      </div>
    </div>
  );
}
