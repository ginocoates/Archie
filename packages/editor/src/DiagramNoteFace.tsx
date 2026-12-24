import { DepictionGlyph } from "./DepictionGlyph";
import { noteFold, noteInset, noteLineHeight, type layoutDiagramNote } from "./diagram-note";

export function DiagramNoteFace({
  layout: { note, bounds, lines, textTop },
  fontScale,
}: {
  layout: ReturnType<typeof layoutDiagramNote>;
  fontScale: number;
}) {
  const { left, top, width, height } = bounds;
  const right = left + width;
  const bottom = top + height;
  const fill = note.fill ?? "var(--archie-note-paper)";
  const stroke = note.fill ? "currentColor" : "var(--archie-muted)";
  const align = note.alignment ?? "left";
  const anchor = align === "right" ? "end" : align === "center" ? "middle" : "start";
  const x =
    align === "right"
      ? right - noteInset
      : align === "center"
        ? left + width / 2
        : left + noteInset;
  return (
    <>
      <path
        className="note-paper"
        d={`M ${left} ${top} H ${right - noteFold} L ${right} ${top + noteFold} V ${bottom} H ${left} Z`}
        fill={fill}
        stroke={stroke}
        strokeWidth={1}
        strokeOpacity={0.65}
        strokeLinejoin="round"
      />
      <path
        d={`M ${right - noteFold} ${top} V ${top + noteFold} H ${right} Z`}
        fill="currentColor"
        fillOpacity={0.18}
        stroke={stroke}
        strokeOpacity={0.65}
        strokeLinejoin="round"
        className="note-fold"
      />
      {note.icon && (
        <g
          data-depiction-icon={note.icon}
          aria-hidden="true"
          pointerEvents="none"
          transform={`translate(${left + noteInset} ${top + 10})`}
        >
          <DepictionGlyph icon={note.icon} size={19} />
        </g>
      )}
      <text textAnchor={anchor}>
        {lines.map((line, index) => (
          <tspan key={index} x={x} y={textTop + (12 + index * noteLineHeight) * fontScale}>
            {line}
          </tspan>
        ))}
      </text>
    </>
  );
}
