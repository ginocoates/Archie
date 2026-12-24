import {
  cardCornerRadius,
  componentBodyTop,
  cylinderCapDepth,
  personHeadHeight,
} from "@archie/model/depiction-geometry";

// Shared card geometry (Task 10): Drawing.tsx renders with these and
// DiagramKey.tsx derives its miniature samples from them, so the key
// cannot drift from the canvas symbols.
export const cardGeometry = {
  radius: cardCornerRadius,
  personRadius: 24,
  // C4 person silhouette: a circular head sitting on the body's top edge,
  // half of it protruding above (c4model.com). Cards reserve the headroom.
  personHead: personHeadHeight,
  cylinderCap: cylinderCapDepth,
  componentInset: { left: 24, top: componentBodyTop, radius: 6 },
  tabWidth: 52,
  tabHeight: 14,
  tabRadius: 3,
  boundaryRadius: 10,
} as const;
