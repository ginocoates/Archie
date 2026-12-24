import { newModel, type Diagram, type Element } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";

export const releaseModelSizes = [4, 12] as const;

/** A deterministic operating platform with multiple system owners and scoped
 * drawings. Keep the same first path at both sizes for like-for-like checks. */
export function releaseModel(systems: (typeof releaseModelSizes)[number]) {
  const model = newModel(`Archie release exercise (${systems} systems)`);
  const context = model.diagrams[0];
  const landscape: Diagram = {
    id: "operations-landscape",
    kind: "landscape",
    title: "Operations landscape",
    placements: [],
    relationships: [],
  };
  function diagram(kind: Diagram["kind"], id: string, title: string, owner?: string): Diagram {
    const view: Diagram = { kind, id, title, placements: [], relationships: [] };
    if (owner) view.scope = { element: owner };
    model.diagrams.push(view);
    return view;
  }
  function place(view: Diagram, element: string, i: number, columns = 4) {
    view.placements.push({
      element,
      x: 150 + (i % columns) * 300,
      y: 145 + Math.floor(i / columns) * 185,
    });
  }
  function add(view: Diagram, kind: Element["kind"], id: string, name: string) {
    model.elements.push({ kind, id, name, responsibility: `Handles ${name.toLowerCase()} work` });
    place(view, id, view.placements.length);
  }
  function link(view: Diagram, source: string, target: string) {
    const id = `link-${source}-${target}`;
    model.relationships.push({ id, source, target, label: "Sends workload" });
    view.relationships.push(id);
    return id;
  }
  add(context, "person", "operator", "Operator");
  place(landscape, "operator", 0);
  model.focalSystem = "system-1";
  for (let system = 1; system <= systems; system++) {
    const s = `system-${system}`;
    add(context, "system", s, `System ${system}`);
    place(landscape, s, landscape.placements.length);
    landscape.relationships.push(link(context, "operator", s));
    const containers = diagram("container", `containers-${s}`, `System ${system} containers`, s);
    for (let container = 1; container <= 4; container++) {
      const c = `service-${system}-${container}`;
      add(containers, "container", c, `Service ${system}.${container}`);
      place(landscape, c, landscape.placements.length);
      if (container > 1)
        landscape.relationships.push(link(containers, `service-${system}-${container - 1}`, c));
      const components = diagram(
        "component",
        `components-${c}`,
        `Service ${system}.${container} components`,
        c,
      );
      for (let component = 1; component <= 4; component++) {
        const p = `module-${system}-${container}-${component}`;
        add(components, "component", p, `Module ${system}.${container}.${component}`);
        if (component > 1) link(components, `module-${system}-${container}-${component - 1}`, p);
        const code = diagram(
          "code",
          `code-${p}`,
          `Module ${system}.${container}.${component} code`,
          p,
        );
        for (let construct = 1; construct <= 6; construct++) {
          const k = `construct-${system}-${container}-${component}-${construct}`;
          add(
            code,
            construct % 2 === 0 ? "interface" : "class",
            k,
            `Construct ${system}.${container}.${component}.${construct}`,
          );
          if (construct > 1)
            link(code, `construct-${system}-${container}-${component}-${construct - 1}`, k);
        }
      }
    }
  }
  model.diagrams.push(landscape);
  for (const style of ["numbered", "sequence"] as const) {
    const interaction = diagram("dynamic", `operations-${style}`, `Operations ${style}`);
    interaction.style = style;
    place(interaction, "service-1-1", 0);
    place(interaction, "service-1-2", 1);
    interaction.steps = [
      { id: `request-${style}`, from: "service-1-1", to: "service-1-2", label: "Submit" },
      { id: `result-${style}`, from: "service-1-1", to: "service-1-2", label: "Check" },
    ];
  }
  for (const environment of ["test", "production"]) {
    const deployment = diagram(
      "deployment",
      `deployment-${environment}`,
      `Operations ${environment}`,
    );
    add(deployment, "node", `node-${environment}`, `Node ${environment}`);
    deployment.instances = Array.from({ length: systems }, (_, i) => ({
      id: `replica-${environment}-${i + 1}`,
      element: `service-${i + 1}-1`,
      count: 2,
      x: 165 + (i % 4) * 300,
      y: 335 + Math.floor(i / 4) * 185,
    }));
  }
  const yaml = encodeModel(model);
  return { model: decodeModel(yaml), yaml, bytes: Buffer.byteLength(yaml) };
}
