import type { DrawingPresentation } from "@archie/model/context";

type Font = NonNullable<DrawingPresentation["font"]>;
export const sketchFontFamily = "ArchieSketch";
export const drawingFontStacks: Record<Font, string> = {
  sans: "ArchieJP, sans-serif",
  serif: "Times, ArchieJP, serif",
  mono: "Courier, ArchieJP, monospace",
  draw: `${sketchFontFamily}, ArchieJP, sans-serif`,
};

/** PDF core fonts support Latin text; keep the bundled fallback for other scripts. */
export function portableDrawingFont(font: Font, content: string) {
  if (font === "draw")
    return /[^\u0009-\u007e\u00a0-\u00ff‘’“”–—…]/u.test(content) ? "ArchieJP" : sketchFontFamily;
  if (font === "sans" || /[^\u0009-\u007e\u00a0-\u00ff]/u.test(content)) return "ArchieJP";
  return font === "serif" ? "times" : "courier";
}
