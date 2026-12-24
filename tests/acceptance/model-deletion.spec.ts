import { expect, test, type Page } from "@playwright/test";
import { card, drawing, heading, properties } from "./support/shared-facts";
import { instance, step } from "./support/remove-depiction";
import { installWire, latestView } from "./support/model-wire";
import type { Command } from "../../apps/web/src/protocol";

async function preview(page: Page, id: string, label: string) {
  await card(page, id).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete from model…", exact: true }).click();
  const modal = page.getByRole("dialog", { name: `Delete ${label} from model?`, exact: true });
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  return modal;
}

test.beforeEach(async ({ page }) => {
  await installWire(page);
});

test("reviewing and cancelling an entire system leaves the model and history untouched", async ({
  page,
}) => {
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  const before = await latestView(page);
  const modal = await preview(page, "system-b", "System B");
  const elements = modal
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Elements to delete (4)" }) });
  await expect(elements.getByRole("listitem")).toHaveText([
    "System B",
    "Application B",
    "Component C",
    "Class C",
  ]);
  await expect(modal.getByRole("listitem").filter({ hasText: /^Component C code$/ })).toHaveCount(
    1,
  );
  await expect(modal.getByRole("heading", { name: "Relationships to delete (2)" })).toBeVisible();
  await expect(
    modal
      .locator("details")
      .filter({ has: page.locator("summary", { hasText: /^View A$/ }) })
      .getByText("Start", { exact: true }),
  ).toBeVisible();
  await expect(modal.getByText("Application B ×2", { exact: true })).toBeVisible();
  expect((await latestView(page))?.revision).toEqual(before?.revision);
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(modal).toHaveCount(0);
  expect(await latestView(page)).toMatchObject({
    model: before?.model,
    undoLabel: before?.undoLabel,
    revision: before?.revision,
  });
  await expect(card(page, "system-b")).toBeFocused();
  await drawing(page, "View A");
  await expect(step(page, "start")).toContainText("Start");
});

test("Delete on a selected canvas shape opens the same review, not a silent deletion", async ({
  page,
}) => {
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  const shape = card(page, "system-b");
  await shape.locator(".card-name").first().click();
  await expect(shape).toHaveAttribute("aria-pressed", "true");
  const before = await latestView(page);
  const field = properties(page).getByLabel("Name", { exact: true });
  await field.focus();
  await field.evaluate((element: HTMLInputElement) =>
    element.setSelectionRange(element.value.length, element.value.length),
  );
  await field.press("Delete");
  await expect(field).toHaveValue("System B");
  const modal = page.getByRole("dialog", { name: "Delete System B from model?", exact: true });
  await expect(modal).toHaveCount(0);
  await shape.locator(".card-name").first().click();
  await page.keyboard.press("Delete");
  await expect(modal).toBeVisible();
  const cancel = modal.getByRole("button", { name: "Cancel", exact: true });
  await expect(cancel).toBeFocused();
  await expect(modal.getByRole("heading", { name: "Elements to delete (4)" })).toBeVisible();
  expect((await latestView(page))?.revision).toEqual(before?.revision);
  await cancel.click();
  await expect(shape).toBeFocused();
  await expect(shape).toBeVisible();
  await page.keyboard.press("Delete");
  await modal.getByRole("button", { name: "Delete from model", exact: true }).click();
  await expect(shape).toHaveCount(0);
  await expect.poll(async () => (await latestView(page))?.revision).toBe(before!.revision + 1);
});

test("confirmed container deletion removes descendants but preserves parent and unrelated uses", async ({
  page,
}) => {
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  await card(page, "system-b").dblclick();
  await expect(heading(page, "System B containers")).toBeVisible();
  const modal = await preview(page, "app-b", "Application B");
  await modal.getByRole("button", { name: "Delete from model", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await expect(heading(page, "System B containers")).toBeVisible();
  await expect(card(page, "app-b")).toHaveCount(0);
  const model = (await latestView(page))!.model!;
  expect(model.elements.map((element) => element.id)).toContain("system-b");
  expect(model.elements.map((element) => element.id)).not.toContain("component-c");
  expect(model.diagrams.map((view) => view.id)).not.toContain("component-c-code");
  expect(model.relationships.map((edge) => edge.id)).toEqual(["overview", "notify-link"]);
  await drawing(page, "View A");
  await expect(step(page, "start")).toHaveCount(0);
  await expect(step(page, "notify")).toContainText("Respond");
  await drawing(page, "Environment B");
  await card(page, "host-a").dblclick();
  await expect(heading(page, "Host A deployment")).toBeVisible();
  await expect(instance(page, "first-copy")).toHaveCount(0);
  await expect(instance(page, "independent-copy")).toBeVisible();
});

test("the system and its owned drawings disappear in one edit, and Undo restores the exact model", async ({
  page,
}) => {
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  const before = (await latestView(page))!;
  const modal = await preview(page, "system-b", "System B");
  await modal.getByRole("button", { name: "Delete from model", exact: true }).click();
  await expect(modal).toHaveCount(0);
  const after = (await latestView(page))!;
  expect(after.revision).toBe(before.revision + 1);
  expect(after.undoLabel).toBe("Delete System B from model");
  expect(after.model?.focalSystem).toBeNull();
  expect(after.model?.relationships.map((edge) => edge.id)).toEqual(["notify-link"]);
  expect(after.model?.diagrams.map((view) => view.id)).not.toContain("containers-system-b");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "Undo Delete System B from model", exact: true })
    .click();
  await expect.poll(async () => (await latestView(page))?.model).toEqual(before.model);
  await expect(card(page, "system-b")).toBeVisible();
});

test("a submitted confirmation cannot appear cancelled while the authority is pending", async ({
  page,
}) => {
  await page.addInitScript(() => {
    type WiredWindow = Window & { releaseModelDeletion?: () => void };
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      override postMessage(
        message: { command: Command },
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        const send = () => {
          if (Array.isArray(options)) super.postMessage(message, options);
          else super.postMessage(message, options);
        };
        if (message.command?.kind !== "deletion:confirm") return send();
        (window as WiredWindow).releaseModelDeletion = send;
      }
    };
  });
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  const modal = await preview(page, "system-b", "System B");
  const before = (await latestView(page))!.revision;
  await modal.getByRole("button", { name: "Delete from model", exact: true }).click();
  await expect(modal.getByRole("button", { name: "Deleting…" })).toBeDisabled();
  await expect(modal.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(modal).toBeVisible();
  expect((await latestView(page))!.revision).toBe(before);
  await page.evaluate(() =>
    (window as Window & { releaseModelDeletion?: () => void }).releaseModelDeletion?.(),
  );
  await expect(modal).toHaveCount(0);
  expect((await latestView(page))!.revision).toBe(before + 1);
});

test("only a local depiction, not its read-only parent ghost, can offer model deletion", async ({
  page,
}) => {
  await page.goto("/");
  await expect(heading(page, "System context")).toBeVisible();
  await card(page, "system-b").dblclick();
  await expect(heading(page, "System B containers")).toBeVisible();
  const ghost = page.locator('svg [data-ghost="person-a"] rect.card');
  await expect(ghost).toBeVisible();
  // The parent card can overlap the local card in this fixture. Deliver the
  // menu event to the ghost itself to verify the read-only command guard.
  await ghost.dispatchEvent("contextmenu", { button: 2, clientX: 200, clientY: 200 });
  const menu = page.getByRole("menu", { name: "Shape Person A", exact: true });
  await expect(menu).toHaveCount(0);

  await card(page, "app-b").press("Shift+F10");
  const localMenu = page.getByRole("menu", { name: "Shape Application B", exact: true });
  await expect(
    localMenu.getByRole("menuitem", { name: "Delete from model…", exact: true }),
  ).toBeVisible();
});
