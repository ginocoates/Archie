import type { ArrowLayout, RelationshipLineStyle } from "@archie/model/context";

export const lineStyleDash: Record<RelationshipLineStyle, string> = {
  solid: "none",
  dashed: "8 4",
  dotted: "2 4",
};

// Rounded caps extend into the gaps. Space out the heavier marker dashes so
// dashed and dotted relationships remain visibly distinct from solid ones.
export const inkedLineStyleDash: Record<RelationshipLineStyle, string> = {
  solid: "none",
  dashed: "7 7",
  dotted: "1 7",
};

export function relationshipStyle(base: RelationshipLineStyle, override?: ArrowLayout) {
  return override?.lineStyle ?? base;
}
