import type { SVGProps } from "react";

const codeGlyphs = {
  class: "M7 3h18v14H7z M7 8h18 M7 12h18 M10 5.5h5",
  interface: "M5 10h12 M25 10a4 4 0 1 0-8 0 4 4 0 1 0 8 0Z",
  function:
    "M15 4h-2c-2 0-3 1.5-3.4 3.5l-1.5 6C7.7 15.5 6.6 17 5 17H4 M6.5 9H14 M22 5c-5 2.5-5 7.5 0 10 M25 5c5 2.5 5 7.5 0 10",
  type: "M12 3h-1c-2 0-3 1-3 3v1c0 2-1 3-3 3 2 0 3 1 3 3v1c0 2 1 3 3 3h1 M20 3h1c2 0 3 1 3 3v1c0 2 1 3 3 3-2 0-3 1-3 3v1c0 2-1 3-3 3h-1",
  table: "M6 4h20v12H6z M6 8h20 M6 12h20 M13 8v8 M20 8v8",
} as const;

export type CodeGlyphKind = keyof typeof codeGlyphs;

export function isCodeGlyphKind(kind: string): kind is CodeGlyphKind {
  return Object.hasOwn(codeGlyphs, kind);
}

export function CodeGlyph({
  kind,
  stroke = "currentColor",
  strokeWidth = 1.45,
  ...placement
}: { kind: CodeGlyphKind } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 32 20" aria-hidden="true" {...placement}>
      <path
        d={codeGlyphs[kind]}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
