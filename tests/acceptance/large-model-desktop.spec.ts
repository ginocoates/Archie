import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { decodeModel } from "@archie/model/portable";
import { card, heading } from "./support/shared-facts";
import { drillToCode, editorCommand, codeDrawing } from "./support/large-release-editor";
import { releaseModel, releaseModelSizes } from "./support/large-release-model";
import { connect, consent, desktop, inspectModel, tool, type Client } from "./support/local-agent";

async function stamp(agent: Client) {
  const model = await inspectModel(agent);
  return {
    modelId: model.modelId,
    inspectionId: model.inspectionId,
    diagramId: model.activeDrawing?.id,
    revision: model.revision,
    navigationGeneration: model.navigationGeneration,
  };
}

for (const size of releaseModelSizes) {
  test(`Mac release exercise: ${size} systems, live MCP, undo and file reopen`, async () => {
    test.setTimeout(90_000); // E2E runner allowance for launching two native apps; not a product target.
    const fixture = releaseModel(size);
    const run = await desktop(true, fixture.yaml);
    let saved: string;
    let elementId: string;
    try {
      await expect(heading(run.page, "System context")).toBeVisible();
      await drillToCode(run.page);
      await consent(run.app, 1);
      const agent = run.attach();
      await connect(agent);
      const before = await stamp(agent);
      expect(before.diagramId).toBe(codeDrawing);
      const added = await tool(agent, "archie_add_class", {
        ...before,
        name: "Release probe",
        responsibility: "Verifies large drawing edits",
        x: 150,
        y: 550,
      });
      expect(added.result?.isError).toBeUndefined();
      expect(added.result?.structuredContent).toMatchObject({ presented: true });
      elementId = added.result!.structuredContent!.elementId!;
      await expect(card(run.page, elementId)).toBeVisible();
      await expect(card(run.page, elementId)).toHaveText(/Release probe/);
      const accepted = await stamp(agent);
      expect(accepted.revision).toBeGreaterThan(before.revision!);
      const stale = await tool(agent, "archie_add_class", {
        ...before,
        name: "Stale probe",
        x: 450,
        y: 550,
      });
      expect(stale.result?.isError).toBe(true);
      await expect(card(run.page, "stale-probe")).toHaveCount(0);
      await editorCommand(run.page, "Edit", /^Undo/);
      await expect(card(run.page, elementId)).toHaveCount(0);
      await editorCommand(run.page, "Edit", /^Redo/);
      await expect(card(run.page, elementId)).toBeVisible();
      await editorCommand(run.page, "File", "Save");
      await expect
        .poll(async () => decodeModel(await readFile(run.modelA)).elements.at(-1)?.id)
        .toBe(elementId);
      saved = await readFile(run.modelA, "utf8");
      const acceptedModel = decodeModel(saved);
      expect(acceptedModel.elements.slice(0, -1)).toEqual(fixture.model.elements);
      expect(acceptedModel.relationships).toEqual(fixture.model.relationships);
      expect(
        acceptedModel.diagrams.find((view) => view.id === codeDrawing)?.placements.at(-1),
      ).toEqual({
        element: elementId,
        x: 150,
        y: 550,
      });
      expect(acceptedModel.diagrams.filter((view) => view.id !== codeDrawing)).toEqual(
        fixture.model.diagrams.filter((view) => view.id !== codeDrawing),
      );
      await run.close();
    } finally {
      await run.cleanup();
    }

    // Launch a fresh native app/profile reading the exact bytes saved above.
    const reopen = await desktop(true, saved);
    try {
      await drillToCode(reopen.page);
      await expect(card(reopen.page, elementId)).toHaveText(/Release probe/);
      await reopen.page.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(reopen.page.getByRole("menuitem", { name: "Undo", exact: true })).toBeDisabled();
    } finally {
      await reopen.cleanup();
    }
  });
}
