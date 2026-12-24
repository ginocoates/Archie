import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { applyIntent } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { card, heading } from "./support/shared-facts";
import { connect, consent, desktop, inspectModel, tool, type Client } from "./support/local-agent";

async function fixture() {
  let model = decodeModel(await readFile("tests/acceptance/visual-annotations.yaml", "utf8"));
  const diagram = model.diagrams.find((drawing) => drawing.id === "containers-system-b")!;
  const app = diagram.placements.find((p) => p.element === "application-b")!;
  const store = diagram.placements.find((p) => p.element === "data-store-b")!;
  Object.assign(store, { x: 20, y: 20, size: { width: 90, height: 60 } });
  Object.assign(app, { x: 20, y: 20, size: { width: 120, height: 330 } });
  // The application renders after the lower store. Select the logical shape,
  // not text overflow, when reading silhouette bounds.
  diagram.placements = [store, app, ...diagram.placements.filter((p) => p !== store && p !== app)];
  const bucket = model.elements.find((item) => item.id === "application-a")!;
  bucket.shape = "bucket";
  model.elements.find((item) => item.id === "system-b")!.name = "System A";
  model = applyIntent(model, {
    type: "addArrow",
    diagramId: "context",
    arrow: { id: "sends", label: "Sends a request", source: "system-b", target: "system-c" },
  });
  model = applyIntent(model, {
    type: "editArrow",
    diagramId: "context",
    arrow: model.relationships.find((arrow) => arrow.id === "sends")!,
    layout: { route: "angled" },
  });
  model = applyIntent(model, {
    type: "addVisualGroup",
    diagramId: diagram.id,
    group: { id: "group-b", label: "Group B", members: ["application-b", "data-store-b"] },
  });
  return encodeModel(model);
}

async function stamp(agent: Client) {
  const inspected = await inspectModel(agent);
  return {
    modelId: inspected.modelId,
    diagramId: inspected.activeDrawing?.id,
    inspectionId: inspected.inspectionId,
    revision: inspected.revision,
    navigationGeneration: inspected.navigationGeneration,
  };
}
const target = ({ modelId, diagramId }: Awaited<ReturnType<typeof stamp>>) => ({
  modelId,
  diagramId,
});

async function ready(run: Awaited<ReturnType<typeof desktop>>, scoped?: string) {
  if (scoped) {
    await card(run.page, "system-b").dblclick();
    await expect(heading(run.page, scoped)).toBeVisible();
  }
  await consent(run.app, 1);
  const peer = run.attach();
  await connect(peer);
  return peer;
}
type Bounds = { left: number; top: number; width: number; height: number };
type Geometry = {
  revision: number;
  depictions: Array<{
    id: string;
    centre: { x: number; y: number };
    bounds: Bounds;
    zOrder: number;
  }>;
  overlaps: Array<{ under: string; over: string; fullyObscured: boolean }>;
  arrows: Array<{
    id: string;
    route: string;
    label: string;
    path: string;
    arrowhead: { x: number; y: number };
    labelBounds: Bounds;
  }>;
  notes: Array<{ id: string; text: string; bounds: Bounds }>;
  groups: Array<{ id: string; members: string[]; bounds: Bounds }>;
};
function success<T = object>(reply: Awaited<ReturnType<typeof tool>>) {
  expect(reply.result?.isError, JSON.stringify(reply)).toBeUndefined();
  return reply.result!.structuredContent! as unknown as T;
}
async function geometry(agent: Client, scope: Awaited<ReturnType<typeof stamp>>) {
  return success<Geometry>(await tool(agent, "archie_inspect_geometry", target(scope)));
}
const lookup = (view: Geometry, id: string) => view.depictions.find((item) => item.id === id)!;
const shape = (page: Page, id: string) => card(page, id).locator(".card").first();
async function bbox(item: Locator) {
  return item.evaluate((element) => {
    const { x, y, width, height } = (element as SVGGraphicsElement).getBBox();
    return { left: x, top: y, width, height };
  });
}
async function undo(page: Page, action: RegExp) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menu", { name: "Edit" }).getByRole("menuitem", { name: action }).click();
}

test("re-route the active relationship to a curve and measure its painted label above it", async () => {
  const run = await desktop(true, await fixture());
  try {
    const agent = await ready(run);
    const scope = await stamp(agent);
    const old = await geometry(agent, scope);
    expect(old.arrows[0].route).toBe("angled");
    const moved = success(
      await tool(agent, "archie_set_arrow_layout", {
        ...scope,
        arrowId: "sends",
        route: "curved",
        labelX: 590,
        labelY: 28,
      }),
    );
    expect(moved).toMatchObject({ presented: true, revision: 1 });
    const arrow = run.page.locator("[data-arrow=sends] path[marker-end]");
    await expect(arrow).toHaveAttribute("d", / C\d/);
    const actualText = await bbox(run.page.locator("[data-arrow-label=sends] text.arrow-label"));
    const current = await geometry(agent, await stamp(agent));
    const route = current.arrows.find((a) => a.id === "sends")!;
    expect(route).toMatchObject({ route: "curved", target: "system-c", label: "Sends a request" });
    expect(route.path).toBe(await arrow.getAttribute("d"));
    expect(route.labelBounds).toEqual(actualText);
    expect(actualText.top + actualText.height).toBeLessThan((await bbox(arrow)).top);
    expect(route.arrowhead.x).toBeCloseTo((await bbox(shape(run.page, "system-c"))).left);
    await expect(arrow).toHaveAttribute("marker-end", /url/);
    if (process.env.ARCHIE_ARRANGE_SCREENSHOT)
      await run.page.screenshot({ path: process.env.ARCHIE_ARRANGE_SCREENSHOT });
  } finally {
    await run.cleanup();
  }
});

test("place a note beside Data Store B and translate a group without changing spacing", async () => {
  const run = await desktop(true, await fixture());
  try {
    const agent = await ready(run, "System B containers");
    const note = success<{ noteId: string; presented: boolean }>(
      await tool(agent, "archie_add_note", {
        ...(await stamp(agent)),
        text: "Data store under review",
        x: 120,
        y: 65,
      }),
    );
    expect(note.presented).toBe(true);
    const drawn = run.page.locator(`[data-diagram-note="${note.noteId}"]`);
    await expect(drawn).toHaveText("Data store under review");
    expect((await bbox(drawn.locator("path").first())).left).toBeGreaterThan(
      (await bbox(shape(run.page, "data-store-b"))).left,
    );
    const before = await geometry(agent, await stamp(agent));
    const shift = success(
      await tool(agent, "archie_move_visual_group", {
        ...(await stamp(agent)),
        groupId: "group-b",
        dx: 20,
        dy: 40,
      }),
    );
    expect(shift).toMatchObject({ presented: true, revision: 2 });
    const after = await geometry(agent, await stamp(agent));
    expect(after.groups[0].members).toEqual(before.groups[0].members);
    for (const id of after.groups[0].members) {
      const old = lookup(before, id).centre;
      expect(lookup(after, id).centre).toEqual({ x: old.x + 20, y: old.y + 40 });
      expect((await bbox(shape(run.page, id))).top).toBeGreaterThanOrEqual(
        lookup(after, id).bounds.top,
      );
    }
    expect(after.notes).toEqual(before.notes);
    await undo(run.page, /Undo Move Group B/);
    const restored = await geometry(agent, await stamp(agent));
    expect(restored.groups).toEqual(before.groups);
  } finally {
    await run.cleanup();
  }
});

test("top-align one mixed selection and undo it as one edit", async () => {
  const run = await desktop(true, await fixture());
  try {
    const agent = await ready(run, "System B containers");
    const scope = await stamp(agent);
    const elementIds = ["application-a", "application-b", "data-store-b"];
    const top = async () =>
      Promise.all([
        bbox(card(run.page, "application-a").locator("ellipse.card")).then((b) => b.top),
        bbox(shape(run.page, "application-b")).then((b) => b.top),
        bbox(shape(run.page, "data-store-b")).then((b) => b.top),
      ]);
    const before = await top();
    expect(new Set(before).size).toBe(3);
    const repeated = await tool(agent, "archie_align_top", {
      ...scope,
      elementIds: [...elementIds, elementIds[0]],
    });
    expect(repeated.result?.isError).toBe(true);
    expect(success(await tool(agent, "archie_align_top", { ...scope, elementIds }))).toMatchObject({
      revision: 1,
      presented: true,
    });
    const [bucket, box, cylinder] = await top();
    expect(bucket).toBeCloseTo(box, 2);
    expect(cylinder).toBeCloseTo(box, 2);
    await undo(run.page, /Undo Align top/i);
    await expect.poll(top).toEqual(before);
  } finally {
    await run.cleanup();
  }
});

test("separate geometry from lint, inspect a correction and reject same-revision drag previews", async () => {
  const run = await desktop(true, await fixture());
  try {
    const agent = await ready(run, "System B containers");
    const scope = await stamp(agent);
    const lint = success<{ findings: { rule: string }[] }>(
      await tool(agent, "archie_inspect_lint", target(scope)),
    );
    expect(lint.findings.every((item) => !item.rule.endsWith("-label"))).toBe(true);
    const before = await geometry(agent, scope);
    expect(lookup(before, "application-b").bounds.width).toBe(120);
    expect(lookup(before, "data-store-b").centre).toEqual({ x: 20, y: 20 });
    expect(before.overlaps).toContainEqual(
      expect.objectContaining({
        under: "element:data-store-b",
        over: "element:application-b",
        fullyObscured: true,
      }),
    );
    const applied = success(
      await tool(agent, "archie_move_element", {
        ...scope,
        elementId: "data-store-b",
        x: 240,
        y: 20,
      }),
    );
    expect(applied).toMatchObject({ revision: 1, presented: true });
    const next = await stamp(agent);
    const clear = await geometry(agent, next);
    expect(clear.revision).toBe(1);
    expect(lookup(clear, "data-store-b").centre).toEqual({ x: 240, y: 20 });
    expect(clear.overlaps).not.toContainEqual(
      expect.objectContaining({ under: "element:data-store-b", over: "element:application-b" }),
    );
    const app = await bbox(shape(run.page, "application-b"));
    const store = await bbox(shape(run.page, "data-store-b"));
    expect(app.left + app.width).toBeLessThan(store.left);
    await shape(run.page, "data-store-b").scrollIntoViewIfNeeded();
    const client = await shape(run.page, "data-store-b").boundingBox();
    const x = client!.x + 5;
    const y = client!.y + client!.height / 2;
    expect(
      await run.page.evaluate(
        ({ x, y }) => {
          const item = document.elementFromPoint(x, y);
          return {
            card: item?.closest("[data-element]")?.getAttribute("data-element"),
            body: !item?.closest("text"),
          };
        },
        { x, y },
      ),
    ).toEqual({ card: "data-store-b", body: true });
    await run.page.mouse.move(x, y);
    await run.page.mouse.down();
    await run.page.mouse.move(x + 65, y + 20);
    await expect(run.page.locator("svg.drawing")).toHaveAttribute(
      "data-agent-geometry-resting",
      "false",
    );
    expect((await tool(agent, "archie_inspect_geometry", target(next))).result?.isError).toBe(true);
    await card(run.page, "data-store-b").press("Escape");
    await run.page.mouse.up();
    await expect(run.page.locator("svg.drawing")).toHaveAttribute(
      "data-agent-geometry-resting",
      "true",
    );
    const restored = await geometry(agent, await stamp(agent));
    expect(restored).toEqual(clear);
    expect(await bbox(shape(run.page, "data-store-b"))).toEqual(store);
  } finally {
    await run.cleanup();
  }
});

test("read the same missing-label rule as the visible View A panel, not View B", async () => {
  const model = decodeModel(await readFile("tests/acceptance/lint-diagram.yaml", "utf8"));
  const edge = model.relationships.find((item) => item.id === "c-to-b")!;
  edge.source = "container-b";
  edge.target = "store-b";
  model.diagrams.find((item) => item.id === "view-a")!.placements[0].element = "store-b";
  const run = await desktop(true, encodeModel(model));
  try {
    const agent = await ready(run, "View A");
    await run.page.getByRole("button", { name: "View", exact: true }).click();
    await run.page
      .getByRole("menuitemcheckbox", { name: "Diagram lint", exact: true })
      .press("Enter");
    await run.page.keyboard.press("Escape");
    const shown = run.page
      .getByRole("region", { name: "Diagram lint" })
      .locator("[data-lint-rule=relationship-label]");
    await expect(shown).toHaveCount(1);
    await expect(shown).toContainText("Application B to Data Store B");
    const scope = await stamp(agent);
    const result = success<{
      findings: { targetId: string; rule: string; diagramId: string; message: string }[];
    }>(await tool(agent, "archie_inspect_lint", target(scope)));
    const finding = result.findings.find((entry) => entry.rule === "relationship-label")!;
    expect(finding).toMatchObject({
      targetId: await shown.getAttribute("data-lint-target"),
      diagramId: "view-a",
    });
    await expect(shown).toContainText(finding.message);
    expect(result.findings.every((entry) => entry.diagramId === "view-a")).toBe(true);
    expect(result.findings.some((entry) => entry.targetId === "d-to-store")).toBe(false);
    const inactive = await tool(agent, "archie_inspect_lint", {
      ...target(scope),
      diagramId: "view-b",
    });
    expect(inactive.result?.isError).toBe(true);
  } finally {
    await run.cleanup();
  }
});
