import type { Diagram } from "./types";

/** Visual groups describe existing placements, never element ownership. */
export function pruneVisualGroups(drawings: Diagram[]) {
  for (const drawing of drawings) {
    if (!drawing.visualGroups) continue;
    const placed = new Set(drawing.placements.map((placement) => placement.element));
    drawing.visualGroups = drawing.visualGroups
      .map((group) => ({ ...group, members: group.members.filter((member) => placed.has(member)) }))
      .filter((group) => group.members.length >= 2);
    if (!drawing.visualGroups.length) delete drawing.visualGroups;
  }
}
