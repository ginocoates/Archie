export function brokenFiles(source: string) {
  const retiredElbow = (field: string) =>
    source.replace(
      "relationships: [relationship-b]",
      `relationships: [relationship-b]
    arrowLayouts:
      - arrow: relationship-b
        route: angled
        ${field}`,
    );
  return [
    {
      name: "single-elbow.yaml",
      contents: retiredElbow("bend: { x: 300, y: 140 }"),
      reason: /older arrow elbow format/i,
    },
    {
      name: "axis-elbow.yaml",
      contents: retiredElbow("bends: { first: { x: 300, y: 140 } }"),
      reason: /older arrow elbow format/i,
    },
    { name: "unclosed.yaml", contents: 'format: "archie-model\n', reason: /quote|quoted|scalar/i },
    {
      name: "future-version.yaml",
      contents: source.replace("version: 1", "version: 999"),
      reason: /model version 999/i,
    },
    {
      name: "dangling-reference.yaml",
      contents: source.replace("target: store-b", "target: missing-target"),
      reason: /unknown endpoint/i,
    },
    {
      name: "unknown-rendition.yaml",
      contents: source.replace("archie-charcoal-amber-1", "archie-charcoal-amber-999"),
      reason: /rendition version/i,
    },
    {
      name: "unknown-capability.yaml",
      contents: source.replace("title: View A", "title: View A\n    shapePhysics: floating"),
      reason: /shapePhysics/i,
    },
  ];
}
