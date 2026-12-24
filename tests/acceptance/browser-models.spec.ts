import { expect, test, type Page } from "@playwright/test";
import { decodeModel } from "@archie/model/portable";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { drawingCanvas } from "./support/canvas-menu";
import { holdWorkerEdit } from "./support/model-wire";

const browserStatus = (page: Page) => page.locator(".browser-save-status");
const browserId = (page: Page) => new URL(page.url()).searchParams.get("browserModel");
const title = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const openFile = (page: Page) => page.getByRole("button", { name: "File", exact: true }).click();
const fileAction = (page: Page, name: string) =>
  page.getByRole("menuitem", { name, exact: true }).click();

async function create(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  await page.getByLabel("Model name").fill(name);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(title(page, name)).toBeVisible();
}

async function editDrawingTitle(page: Page, name: string) {
  await page.getByLabel("Drawing canvas", { exact: true }).click({ position: { x: 8, y: 8 } });
  const field = page
    .getByRole("form", { name: "Diagram properties", exact: true })
    .getByLabel("Title", { exact: true });
  await field.fill(name);
  await field.press("Enter");
  await expect(title(page, name)).toBeVisible();
}

test("reopens the latest model in a fresh tab and uses the same identity after a real reload", async ({
  page,
  context,
}) => {
  await create(page, "First browser model");
  await editDrawingTitle(page, "New context");
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");
  const id = browserId(page);
  expect(id).toMatch(/^[\da-f-]{36}$/u);
  await page.reload();
  await expect(title(page, "New context")).toBeVisible();
  expect(browserId(page)).toBe(id);
  // The model is stored durably, unlike Undo history and selection.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Undo", exact: true })).toBeDisabled();
  await page.close();

  const later = await context.newPage();
  await later.goto("/");
  await expect(title(later, "First browser model")).toBeVisible();
  await expect(title(later, "New context")).toBeVisible();
  expect(browserId(later)).toBe(id);
});

test("reopening a browser copy keeps both shape edits after a pending selection handoff", async ({
  page,
  context,
}) => {
  await holdWorkerEdit(page, "editElement", "reply");
  const yaml = await readFile(resolve(__dirname, "c4-shapes.yaml"), "utf8");
  // Mock the OS file chooser, but import normally and retain the real IndexedDB copy.
  await page.addInitScript((text) => {
    Object.assign(window, {
      showOpenFilePicker: async () => [
        {
          name: "source.yaml",
          getFile: async () => new File([text], "source.yaml"),
        },
      ],
    });
  }, yaml);
  await page.goto("/");
  await openFile(page);
  await fileAction(page, "Open…");
  await expect(title(page, "Shop platform")).toBeVisible();

  const canvas = drawingCanvas(page);
  const original = canvas.locator('[data-element="shop"]');
  const target = canvas.locator('[data-element="payments"]');
  const name = page.locator(".properties").getByLabel("Name", { exact: true });
  const releaseEdit = async () => {
    await page.waitForFunction(() => Boolean(window.archieReleaseHeldEdit));
    await page.evaluate(() => {
      const release = window.archieReleaseHeldEdit;
      window.archieReleaseHeldEdit = undefined;
      release?.();
    });
  };

  await original.click();
  await name.fill("Renamed storefront");
  await target.click();
  await releaseEdit();
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await name.fill("Updated payments");
  await name.press("Tab");
  await releaseEdit();
  await expect(target).toContainText("Updated payments");
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");
  const id = browserId(page);
  expect(id).toMatch(/^[\da-f-]{36}$/u);

  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("/");
  const reopenedCanvas = drawingCanvas(reopened);
  await expect(reopenedCanvas.locator('[data-element="shop"]')).toContainText("Renamed storefront");
  await expect(reopenedCanvas.locator('[data-element="payments"]')).toContainText(
    "Updated payments",
  );
  expect(browserId(reopened)).toBe(id);
});

test("reload is guarded between dispatch from a clean model and the worker reply", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      private heldId?: number;

      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", (event: MessageEvent<{ id: number }>) => {
          if (event.data.id !== this.heldId) return;
          event.stopImmediatePropagation();
          this.heldId = undefined;
          window.archieReleaseHeldEdit = () => {
            this.dispatchEvent(new MessageEvent("message", { data: event.data }));
          };
        });
      }

      override postMessage(
        message: { id: number; command: { kind: string } },
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (message.command.kind === "edit") this.heldId = message.id;
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
  await create(page, "Clean before dispatch");
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");
  await page.reload();
  await expect(title(page, "System context")).toBeVisible();
  await page.getByLabel("Drawing canvas", { exact: true }).click({ position: { x: 8, y: 8 } });
  const field = page
    .getByRole("form", { name: "Diagram properties", exact: true })
    .getByLabel("Title", { exact: true });
  await field.fill("Arrived after reload attempt");
  await field.press("Enter");
  await expect.poll(() => page.evaluate(() => Boolean(window.archieReleaseHeldEdit))).toBe(true);

  const warning = page.waitForEvent("dialog", { timeout: 2500 });
  await page.evaluate(() => {
    setTimeout(() => window.location.reload(), 0);
  });
  const dialog = await warning;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(title(page, "System context")).toBeVisible();
  await page.evaluate(() => window.archieReleaseHeldEdit?.());
  await expect(title(page, "Arrived after reload attempt")).toBeVisible();
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");

  await page.reload();
  await expect(title(page, "Arrived after reload attempt")).toBeVisible();
});

test("two tabs keep competing work in separate recoverable documents", async ({
  page,
  context,
}) => {
  await create(page, "Shared starting point");
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");
  const originalUrl = page.url();
  const second = await context.newPage();
  await second.goto(originalUrl);
  await expect(title(second, "Shared starting point")).toBeVisible();

  await editDrawingTitle(page, "First tab");
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");
  await editDrawingTitle(second, "Second tab");
  await expect(browserStatus(second)).toHaveText(/Recovered copy in this browser/);
  expect(browserId(second)).not.toBe(browserId(page));
  await second.reload();
  await expect(title(second, "Second tab")).toBeVisible();
  await page.reload();
  await expect(title(page, "First tab")).toBeVisible();

  await openFile(page);
  await fileAction(page, "Browser models…");
  const library = page.getByRole("dialog", { name: "Browser models" });
  await expect(library.getByRole("button", { name: /Shared starting point/ })).toHaveCount(2);
  await library.getByRole("button", { name: /Recovered copy/ }).click();
  await expect(title(page, "Second tab")).toBeVisible();
  expect(browserId(page)).toBe(browserId(second));
});

test("a failed checkpoint retains the live edit and can retry without another edit", async ({
  page,
}) => {
  await create(page, "Browser failure");
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");
  const id = browserId(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "documents") {
        // A real IndexedDB transaction abort must not report success.
        this.transaction.abort();
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await editDrawingTitle(page, "Still on screen");
  await expect(browserStatus(page)).toHaveText(/couldn't be saved/);
  await expect(title(page, "Still on screen")).toBeVisible();
  await page.getByRole("button", { name: "Retry browser save" }).click();
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");
  await page.reload();
  await expect(title(page, "Still on screen")).toBeVisible();
  expect(browserId(page)).toBe(id);
});

test("startup storage failure still allows editing and downloading portable YAML", async ({
  page,
}) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("No storage", "SecurityError");
    };
  });
  await create(page, "Export without browser storage");
  await expect(browserStatus(page)).toHaveText(/couldn't be saved/);
  await editDrawingTitle(page, "Independent YAML");
  await openFile(page);
  await fileAction(page, "Export");
  const downloaded = page.waitForEvent("download");
  await fileAction(page, "Editable model…");
  const item = await downloaded;
  expect(item.suggestedFilename()).toBe("Export without browser storage.yaml");
  const file = await item.path();
  expect(decodeModel(await readFile(file!)).diagrams[0].title).toBe("Independent YAML");
});

test("reopening an imported browser copy does not overwrite or reattach the source YAML", async ({
  page,
}) => {
  const yaml = await readFile(resolve(__dirname, "identity.yaml"), "utf8");
  await page.addInitScript((text) => {
    const writes: string[] = [];
    Object.assign(window, {
      showOpenFilePicker: async () => [
        {
          name: "source.yaml",
          getFile: async () => new File([text], "source.yaml"),
          createWritable: async () => {
            writes.push("original file");
            throw Error("Unexpected write");
          },
        },
      ],
      showSaveFilePicker: async () => {
        writes.push("new picker");
        throw new DOMException("Cancelled", "AbortError");
      },
      archieFileWrites: writes,
    });
  }, yaml);
  await page.goto("/");
  await openFile(page);
  await fileAction(page, "Open…");
  await expect(title(page, "Model A")).toBeVisible();
  await editDrawingTitle(page, "Browser copy");
  await expect(browserStatus(page)).toHaveText("Browser copy up to date");
  expect(await page.evaluate(() => Reflect.get(window, "archieFileWrites"))).toEqual([]);
  await page.reload();
  await expect(title(page, "Browser copy")).toBeVisible();
  await openFile(page);
  await fileAction(page, "Save");
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "archieFileWrites")))
    .toEqual(["new picker"]);
});
