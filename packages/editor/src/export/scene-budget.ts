import type { buildScene } from "../scene";
import { depictionIconCatalogue } from "../depiction-icons";
import { exportLimits } from "./contract";

type Scene = ReturnType<typeof buildScene>;

export function verifySceneBudget(
  scene: Pick<
    Scene,
    | "cards"
    | "ghosts"
    | "instanceCards"
    | "edges"
    | "stepEdges"
    | "notes"
    | "groups"
    | "lifelines"
    | "width"
    | "height"
  >,
  presentationNodes: number,
) {
  const cards = [...scene.cards, ...scene.ghosts, ...scene.instanceCards];
  const arrows = [...scene.edges, ...scene.stepEdges];
  const parts =
    cards.length +
    arrows.length +
    scene.notes.length +
    scene.groups.length +
    scene.lifelines.length;
  if (parts > 1800 || scene.width > 200000 || scene.height > 200000)
    throw Error("This diagram exceeds the export layout budget.");

  // Budget the invariant/SVG chrome separately from the per-line text nodes.
  // Cards include the largest symbol, optional icon, badge and text shell;
  // arrows include their marker, path, label, hit area and description.
  const estimated =
    64 +
    presentationNodes +
    cards.reduce((n, c) => {
      const glyphNodes = "icon" in c && c.icon ? depictionIconCatalogue[c.icon][2].length : 0;
      return n + 18 + c.name.length + c.description.length + glyphNodes;
    }, 0) +
    arrows.reduce((n, e) => n + 14 + e.label.length, 0) +
    scene.notes.reduce((n, { note, lines }) => {
      const glyphNodes = note.icon ? 2 + depictionIconCatalogue[note.icon][2].length : 0;
      return n + 5 + lines.length + glyphNodes;
    }, 0) +
    scene.groups.length * 6 +
    scene.lifelines.length * 2;
  if (estimated > exportLimits.svgNodes) throw Error("This drawing has too many export objects.");
}
