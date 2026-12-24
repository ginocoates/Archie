import type { DiagramNote } from "@archie/model/context";
import { wrap } from "@archie/model/depiction-geometry";

export const noteFold = 16;
export const noteInset = 14;
export const noteLineHeight = 19;
const noteWidth = 246;

export function layoutDiagramNote(note: DiagramNote, fontScale: number) {
  const lines = wrap(note.text, Math.floor(23 / fontScale));
  const textTop = note.y + noteInset + (note.icon ? 24 : 0);
  const bounds = {
    left: note.x,
    top: note.y,
    width: noteWidth,
    height: textTop - note.y + lines.length * noteLineHeight * fontScale + 10,
  };
  return { note, bounds, lines, textTop };
}
