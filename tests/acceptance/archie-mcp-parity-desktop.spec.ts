import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { newModel } from "@archie/model/context";
import { decodeModel, encodeModel } from "@archie/model/portable";
import { heading } from "./support/shared-facts";
import { connect, consent, desktop, inspectModel, tool, type Client } from "./support/local-agent";

const stamp = async (peer: Client) => {
  const view = await inspectModel(peer);
  return {
    modelId: view.modelId,
    diagramId: view.activeDrawing!.id,
    revision: view.revision,
    navigationGeneration: view.navigationGeneration,
    inspectionId: view.inspectionId,
  };
};

test("one MCP batch authors a context and follows into a container drawing", async () => {
  const run = await desktop(true, encodeModel(newModel("Batch system")));
  try {
    await consent(run.app, 1);
    const agent = run.attach();
    await connect(agent);
    const context = await stamp(agent);
    const operations = [
      {
        tool: "archie_add_system",
        as: "app",
        arguments: { name: "Ordering", x: 300, y: 150, focal: true },
      },
      { tool: "archie_add_person", as: "customer", arguments: { name: "Shopper", x: 60, y: 150 } },
      {
        tool: "archie_add_relationship",
        as: "request",
        arguments: { source: "$customer", target: "$app", label: "Places order" },
      },
      {
        tool: "archie_set_relationship_properties",
        arguments: { arrowId: "$request", patch: { protocol: "HTTPS", lineStyle: "dotted" } },
      },
    ];
    const payload = { ...context, requestId: "context-batch", operations };
    const first = await tool(agent, "archie_apply_batch", payload);
    expect(first.result?.isError).toBeUndefined();
    expect(first.result?.structuredContent).toMatchObject({
      revision: context.revision! + 1,
      presented: true,
      aliases: { app: "ordering", customer: "shopper", request: "places-order" },
    });
    await expect(run.page.locator("[data-element=ordering]")).toBeVisible();
    const replay = await tool(agent, "archie_apply_batch", payload);
    expect(replay.result).toEqual(first.result);
    expect((await inspectModel(agent)).revision).toBe(context.revision! + 1);
    await run.page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(
      run.page.getByRole("menuitem", { name: /Undo Apply MCP drawing batch/ }),
    ).toBeVisible();
    await run.page.keyboard.press("Escape");

    const screenshot = async (diagramId = "context") => {
      const state = await stamp(agent);
      const response = await tool(agent, "archie_screenshot", {
        modelId: state.modelId,
        diagramId,
      });
      expect(response.result?.isError).toBeUndefined();
      expect(response.result?.structuredContent).toMatchObject({
        diagramId,
        revision: state.revision,
      });
      const image = response.result?.content?.find((item) => item.type === "image");
      expect(image?.mimeType).toBe("image/png");
      expect(Buffer.from(image!.data, "base64").subarray(0, 8).toString("hex")).toBe(
        "89504e470d0a1a0a",
      );
      expect(response.result?.structuredContent).not.toHaveProperty("png");
      return image!.data;
    };
    const beforeImage = await screenshot();
    const corrected = await tool(agent, "archie_apply_batch", {
      ...(await stamp(agent)),
      requestId: "correct-layout",
      operations: [
        { tool: "archie_move_element", arguments: { elementId: "ordering", x: 580, y: 210 } },
        {
          tool: "archie_set_relationship_properties",
          arguments: {
            arrowId: "places-order",
            patch: {
              anchors: {
                start: { side: "bottom", offset: 0.65 },
                end: { side: "left", offset: 0.3 },
              },
            },
          },
        },
      ],
    });
    expect(corrected.result?.isError).toBeUndefined();
    expect(await screenshot()).not.toBe(beforeImage);
    const clearEnd = await tool(agent, "archie_set_relationship_properties", {
      ...(await stamp(agent)),
      arrowId: "places-order",
      patch: { anchors: { end: null } },
    });
    expect(clearEnd.result?.isError).toBeUndefined();
    const diagramReadback = await tool(agent, "archie_inspect_diagram", {
      modelId: context.modelId,
      diagramId: "context",
    });
    expect(diagramReadback.result?.structuredContent?.diagram).toMatchObject({
      placements: expect.arrayContaining([{ element: "ordering", x: 580, y: 210 }]),
      arrowLayouts: [
        {
          arrow: "places-order",
          route: "straight",
          lineStyle: "dotted",
          anchors: { start: { side: "bottom", offset: 0.65 } },
        },
      ],
    });
    expect(diagramReadback.result?.structuredContent?.diagram).not.toHaveProperty(
      "arrowLayouts.0.anchors.end",
    );

    const unauthorisedScreenshot = await tool(agent, "archie_screenshot", {
      modelId: context.modelId,
      diagramId: "containers-ordering",
    });
    expect(unauthorisedScreenshot.result?.isError).toBe(true);
    expect(unauthorisedScreenshot.result?.content?.some((item) => item.type === "image")).toBe(
      false,
    );

    const authorised = await stamp(agent);
    const failed = await tool(agent, "archie_apply_batch", {
      ...authorised,
      requestId: "no-partial-batch",
      operations: [
        { tool: "archie_add_person", arguments: { name: "Must not appear", x: 90, y: 300 } },
        {
          tool: "archie_add_relationship",
          arguments: { source: "$missing", target: "ordering", label: "Invalid" },
        },
      ],
    });
    expect(failed.result?.isError).toBe(true);
    expect((await inspectModel(agent)).revision).toBe(authorised.revision);
    await expect(run.page.locator("[data-element=must-not-appear]")).toHaveCount(0);

    const navigate = await tool(agent, "archie_activate_diagram", {
      ...(await stamp(agent)),
      targetDiagramId: "containers-ordering",
    });
    expect(navigate.result?.structuredContent).toMatchObject({ presented: true });
    const change = await tool(agent, "archie_set_diagram_properties", {
      ...(await stamp(agent)),
      patch: { title: "Ordering structure", scopeText: "Orders only", keyVisible: false },
    });
    expect(change.result?.isError).toBeUndefined();
    await expect(heading(run.page, "Ordering structure")).toBeVisible();
    await expect
      .poll(async () => {
        const model = decodeModel(await readFile(run.modelA));
        return model.diagrams.find((diagram) => diagram.id === "containers-ordering");
      })
      .toMatchObject({ title: "Ordering structure", scopeText: "Orders only", keyVisible: false });
    expect(await inspectModel(agent)).toMatchObject({
      navigation: { mode: "following" },
      persistence: { saved: true },
    });

    await run.page.getByRole("button", { name: "Take over", exact: true }).click();
    const parked = await tool(agent, "archie_apply_batch", {
      ...(await stamp(agent)),
      operations: [
        { tool: "archie_set_diagram_properties", arguments: { patch: { title: "Blocked title" } } },
      ],
    });
    expect(parked.result?.isError).toBe(true);
    await expect(heading(run.page, "Ordering structure")).toBeVisible();
  } finally {
    await run.cleanup();
  }
});

test("MCP records and unlinks a parent summary without drawing or changing it", async () => {
  const run = await desktop(
    true,
    await readFile("tests/acceptance/relationships-tracing.yaml", "utf8"),
  );
  try {
    await consent(run.app, 1);
    const agent = run.attach();
    await connect(agent);
    const next = await tool(agent, "archie_activate_diagram", {
      ...(await stamp(agent)),
      targetDiagramId: "containers-system-a",
    });
    expect(next.result?.structuredContent).toMatchObject({ presented: true });
    const before = await stamp(agent);
    const refused = await tool(agent, "archie_apply_batch", {
      ...before,
      operations: [
        {
          tool: "archie_set_relationship_properties",
          arguments: { arrowId: "arrow-2", patch: { label: "Do not publish" } },
        },
        {
          tool: "archie_set_relationship_properties",
          arguments: { arrowId: "arrow-2", patch: { parentArrowId: "arrow-3" } },
        },
      ],
    });
    expect(refused.result?.isError).toBe(true);
    expect((await stamp(agent)).revision).toBe(before.revision);
    const addition = await tool(agent, "archie_add_relationship", {
      ...(await stamp(agent)),
      source: "person-a",
      target: "application-c",
      label: "Read through summary",
      parentArrowId: "arrow-1",
    });
    expect(addition.result?.isError).toBeUndefined();
    const id = addition.result!.structuredContent!.arrowId!;
    await expect(run.page.locator(`[data-arrow="${id}"]`)).toBeVisible();
    await expect(run.page.locator('[data-arrow="arrow-1"]')).toHaveCount(0);
    const read = async () => decodeModel(await readFile(run.modelA));
    await expect
      .poll(async () => (await read()).relationships.find((arrow) => arrow.id === id)?.parent)
      .toEqual({ arrow: "arrow-1" });

    // Open a byte-for-byte copy of the newly saved file in a fresh profile.
    const reopened = await desktop(true, await readFile(run.modelA, "utf8"));
    try {
      await consent(reopened.app, 1);
      const second = reopened.attach();
      await connect(second);
      const state = await stamp(second);
      const details = await tool(second, "archie_inspect_diagram", {
        modelId: state.modelId,
        diagramId: "containers-system-a",
      });
      expect(details.result?.structuredContent).toMatchObject({
        relationships: expect.arrayContaining([
          {
            id,
            label: "Read through summary",
            source: "person-a",
            target: "application-c",
            parent: { arrow: "arrow-1" },
          },
          {
            id: "arrow-2",
            label: "Sends a request",
            source: "person-a",
            target: "application-a",
            parent: { arrow: "arrow-1" },
          },
          {
            id: "arrow-3",
            label: "Sends input",
            source: "person-a",
            target: "application-c",
            parent: { arrow: "arrow-1" },
          },
        ]),
      });
    } finally {
      await reopened.cleanup();
    }

    const update = await tool(agent, "archie_set_relationship_properties", {
      ...(await stamp(agent)),
      arrowId: id,
      patch: { parentArrowId: null },
    });
    expect(update.result?.isError).toBeUndefined();
    await expect
      .poll(async () => (await read()).relationships.find((arrow) => arrow.id === id)?.parent)
      .toBeUndefined();
    expect((await read()).relationships.find((arrow) => arrow.id === "arrow-1")).toMatchObject({
      source: "person-a",
      target: "system-a",
      label: "Uses the system",
    });
    await expect(run.page.locator(`[data-arrow="${id}"]`)).toBeVisible();
  } finally {
    await run.cleanup();
  }
});
