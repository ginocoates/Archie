import { expect, test } from "@playwright/test";
import { card, drawing, editSharedApplication, heading, properties } from "./support/shared-facts";
import {
  editSettled,
  holdWorkerEdit,
  installWire,
  readModelView,
  wireBaseline,
} from "./support/model-wire";

test.beforeEach(async ({ page }) => {
  await installWire(page);
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
});

test("shared field edits update the structural, interaction and deployed depictions without changing local presentation", async ({
  page,
}) => {
  const before = await wireBaseline(page);
  const original = (await readModelView(page)).model;
  await editSharedApplication(page);
  const updated = (await readModelView(page)).model;
  for (const id of ["view-a", "view-b", "host-a", "host-b"]) {
    expect(updated.diagrams.find((view) => view.id === id)).toEqual(
      original.diagrams.find((view) => view.id === id),
    );
  }
  await drawing(page, "View A");
  await expect(card(page, "container-b").locator(".card")).toHaveCSS("fill", "rgb(236, 134, 30)");
  await expect(card(page, "container-b").locator(".card-name")).toHaveText("Container B");
  await expect(card(page, "container-b").locator(".card-tech")).toHaveText("Technology A");
  await expect(page.locator("[data-step] .arrow-label")).toHaveText(["Start", "Finish"]);
  await drawing(page, "View B");
  await expect(card(page, "container-b").locator(".card")).toHaveCSS("fill", "rgb(52, 95, 221)");
  await expect(card(page, "container-b").locator(".card-name")).toHaveCSS(
    "fill",
    "rgb(255, 255, 255)",
  );
  await expect(page.locator('[data-step="check"]')).toHaveAttribute(
    "aria-label",
    /Container B to System A/,
  );
  await drawing(page, "Host A");
  await expect(page.locator('[data-instance="replica-a"] .card-name')).toHaveText("Container B");
  await drawing(page, "Host B");
  await expect(page.locator('[data-instance="replica-b"]')).toContainText("×4");
  await expect(page.locator("[data-instance] .card-name")).toHaveText([
    "Container B",
    "Container B",
  ]);
  expect((await wireBaseline(page)).commandCount - before.commandCount).toBe(3);
});

test("one immediate landscape retarget adds missing depictions and Undo restores both drawings", async ({
  page,
}) => {
  await drawing(page, "Landscape A");
  const before = await wireBaseline(page);
  await page.locator('[data-arrow="relationship-c"]').press("Enter");
  const pane = properties(page);
  await pane.getByRole("combobox", { name: "To", exact: true }).selectOption("system-d");
  await expect(pane.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
  await expect(page.locator('[data-arrow="relationship-c"]')).toHaveAttribute(
    "aria-label",
    /Person A to System D/,
  );
  const { reply } = await editSettled(page, before, (intent) => intent.type === "editArrow");
  expect(
    reply.view
      .model!.diagrams.find((view) => view.id === "landscape-b")
      ?.placements.map((p) => p.element),
  ).toEqual(["person-a", "system-a", "system-d"]);
  await drawing(page, "Landscape B");
  await expect(page.locator('[data-arrow="relationship-c"]')).toHaveAttribute(
    "aria-label",
    /Person A to System D/,
  );
  await expect(card(page, "system-a")).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Undo/ }).click();
  await expect(card(page, "system-d")).toHaveCount(0);
  await expect(page.locator('[data-arrow="relationship-c"]')).toHaveAttribute(
    "aria-label",
    /Person A to System A/,
  );
  await drawing(page, "Landscape A");
  await expect(card(page, "system-d")).toHaveCount(0);
});

test("a pending shared retarget cannot be dismissed by Escape or drawing navigation", async ({
  page,
}) => {
  await holdWorkerEdit(page, "editArrow");
  await page.reload();
  await expect(heading(page, "System context")).toBeVisible();
  await drawing(page, "Landscape A");
  await page.locator('[data-arrow="relationship-c"]').press("Enter");
  const pane = properties(page);
  await pane.getByRole("combobox", { name: "To", exact: true }).selectOption("system-d");
  await expect(pane.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
  const preview = pane.getByRole("region", { name: "Landscape placement changes" });
  await expect(preview.getByRole("listitem")).toHaveText([
    "System D in Landscape A",
    "System D in Landscape B",
  ]);
  await expect(card(page, "system-d")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(pane.getByRole("combobox", { name: "To", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Landscape B", exact: true }).click();
  await expect(heading(page, "Landscape A")).toBeVisible();
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(pane.getByRole("combobox", { name: "To", exact: true })).toHaveValue("system-d");
  await expect(pane.getByRole("button", { name: "Apply", exact: true })).toHaveCount(0);
  await expect(card(page, "system-d")).toBeVisible();
});

test("typing into another arrow field while the prior write is pending keeps both changes ordered", async ({
  page,
}) => {
  await holdWorkerEdit(page, "editArrow");
  await page.reload();
  await expect(heading(page, "System context")).toBeVisible();
  await drawing(page, "Landscape A");
  await page.locator('[data-arrow="relationship-c"]').press("Enter");
  const pane = properties(page);
  const before = await wireBaseline(page);
  const label = pane.getByRole("textbox", { name: "Label", exact: true });
  const protocol = pane.getByRole("textbox", { name: "Protocol", exact: true });
  await label.fill("Ordered request");
  await protocol.fill("HTTPS");
  await protocol.press("Enter");
  const held = () => page.evaluate(() => !!window.archieReleaseHeldEdit);
  async function release() {
    await expect.poll(held).toBe(true);
    await page.evaluate(() => {
      const resume = window.archieReleaseHeldEdit;
      delete window.archieReleaseHeldEdit;
      resume?.();
    });
  }
  await release();
  await release();
  await expect(page.locator('[data-arrow="relationship-c"]')).toHaveAttribute(
    "aria-label",
    /Ordered request, protocol HTTPS/,
  );
  const accepted = await readModelView(page);
  expect(accepted.revision).toBe(before.revision + 2);
  expect(accepted.model.relationships.find((item) => item.id === "relationship-c")).toMatchObject({
    source: "person-a",
    target: "system-a",
    label: "Ordered request",
    protocol: "HTTPS",
  });

  // Focusing and leaving an unchanged field must not create a new revision.
  await protocol.press("Tab");
  expect((await readModelView(page)).revision).toBe(accepted.revision);
});
