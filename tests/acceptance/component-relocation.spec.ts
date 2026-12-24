import { expect, test } from "@playwright/test";
import {
  card,
  chooseDestination,
  diagramHeading,
  enterSource,
  verifyMoved,
} from "./support/component-relocation";
import { editSettled, installWire, readModelView, wireBaseline } from "./support/model-wire";

declare global {
  interface Window {
    __archie19Move?: { release: null | (() => void) };
  }
}

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(diagramHeading(page, "System context")).toBeVisible();
  await enterSource(page);
});

test("move previews affected relationships, preserves code and shared views, and undoes as one edit", async ({
  page,
}) => {
  const before = await wireBaseline(page);
  const dialog = await chooseDestination(page);
  const impact = dialog.getByRole("region", { name: "Relationship changes" });
  await expect(
    impact.getByText(/Review the parent grouping for Writes to Data Store B/),
  ).toBeVisible();
  await expect(
    impact.getByText(/Uses source peer .*will no longer be drawn in Component C code/),
  ).toBeVisible();
  expect(await wireBaseline(page)).toEqual(before);
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await verifyMoved(page);
  const { reply } = await editSettled(
    page,
    before,
    (intent) => intent.type === "relocateComponent",
  );
  const model = reply.view.model!;
  expect(
    model.diagrams.find((view) => view.id === "view-a")?.placements.map((p) => p.element),
  ).toContain("component-c");
  expect(model.relationships.find((relation) => relation.id === "detail")).toMatchObject({
    source: "component-c",
    target: "data-store-b",
    parent: { arrow: "summary" },
  });
  expect((await wireBaseline(page)).commandCount - before.commandCount).toBe(1);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /Undo.*Move Component C/ }).click();
  await expect
    .poll(async () =>
      (await readModelView(page)).model.diagrams
        .find((view) => view.id === "components-application-c")
        ?.placements.map((placement) => placement.element),
    )
    .toContain("component-c");
  await expect(card(page, "class-c")).toBeVisible();
  expect(
    (await readModelView(page)).model.diagrams
      .find((view) => view.id === "components-application-d")
      ?.placements.map((placement) => placement.element),
  ).not.toContain("component-c");
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: "Components", exact: true })
    .click();
  await expect(diagramHeading(page, "Application C components")).toBeVisible();
  await expect(page.locator('[data-arrow="collaborates"]')).toContainText("Calls collaborator");
});

test("keyboard relocation opens the picker; Cancel restores focus and writes nothing", async ({
  page,
}) => {
  const before = await wireBaseline(page);
  const dialog = await chooseDestination(page, true);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card(page, "component-c")).toBeFocused();
  expect(await wireBaseline(page)).toEqual(before);
  await expect(diagramHeading(page, "Application C components")).toBeVisible();
});

test("Escape does not dismiss a relocation already sent to the authority", async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const move = { release: null as null | (() => void) };
    Object.assign(window, { __archie19Move: move });
    window.Worker = class extends NativeWorker {
      override postMessage(
        message: unknown,
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        const request = message as { command?: { kind?: string; intent?: { type?: string } } };
        const send = () => {
          if (Array.isArray(options)) super.postMessage(message, options);
          else super.postMessage(message, options);
        };
        if (
          request.command?.kind === "edit" &&
          request.command.intent?.type === "relocateComponent"
        )
          move.release = send;
        else send();
      }
    };
  });
  await page.reload();
  await expect(diagramHeading(page, "System context")).toBeVisible();
  await enterSource(page);
  const dialog = await chooseDestination(page);
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(diagramHeading(page, "Application C components")).toBeVisible();
  await page.evaluate(() => window.__archie19Move?.release?.());
  await expect(diagramHeading(page, "Application D components")).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("a component reference does not offer Move from the non-owning drawing", async ({ page }) => {
  await card(page, "component-d").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Remove from drawing" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Move to another container…" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await chooseDestination(page);
});
