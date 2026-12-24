import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";

type PickMode = "ok" | "cancel" | "invalid" | "denied";

declare global {
  interface Window {
    archie85: {
      mode: PickMode;
      picked: number;
      saved: string;
      savePicker: number;
      cancelSave: boolean;
      writes: Record<string, string>;
      writePermission: PermissionState;
      permissionRequests: number;
    };
  }
}

const fixture = resolve(__dirname, "identity.yaml");

async function installPickers(page: Page) {
  await page.addInitScript(
    (text) => {
      const state: Window["archie85"] = {
        mode: "ok",
        picked: 0,
        saved: "",
        savePicker: 0,
        cancelSave: false,
        writes: {},
        writePermission: "granted",
        permissionRequests: 0,
      };
      const handleFor = (name: string) => ({
        name,
        requestPermission: async ({ mode }: { mode: string }) => {
          if (mode !== "readwrite") throw new Error("Incorrect permission mode");
          state.permissionRequests++;
          return state.writePermission;
        },
        getFile: async () =>
          new File(
            [state.mode === "invalid" ? "not an Archie file" : (state.writes[name] ?? text)],
            name,
          ),
        createWritable: async () => {
          let contents = "";
          return {
            write: async (value: Uint8Array) => {
              contents = new TextDecoder().decode(value);
            },
            close: async () => {
              state.saved = contents;
              state.writes[name] = contents;
            },
          };
        },
      });
      Object.assign(window, {
        archie85: state,
        showOpenFilePicker: async () => {
          state.picked++;
          if (state.mode === "cancel") throw new DOMException("Cancelled", "AbortError");
          if (state.mode === "denied") throw new DOMException("Access denied", "NotAllowedError");
          return [handleFor("model-a.yaml")];
        },
        showSaveFilePicker: async ({ suggestedName }: { suggestedName: string }) => {
          state.savePicker++;
          if (state.cancelSave) throw new DOMException("The user aborted a request.", "AbortError");
          return handleFor(suggestedName);
        },
      });
    },
    await readFile(fixture, "utf8"),
  );
}

function file(page: Page) {
  return page.getByRole("button", { name: "File", exact: true });
}

async function command(page: Page, label: string, keyboard = false) {
  const button = file(page);
  if (keyboard) await button.press("Enter");
  else await button.click();
  const command = page.getByRole("menuitem", { name: label, exact: true });
  if (keyboard) await command.press("Enter");
  else await command.click();
}

async function createDirtyModel(page: Page) {
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  await page.getByRole("textbox", { name: "Model name" }).fill("Original edits");
  await page
    .getByRole("dialog", { name: "Create model" })
    .getByRole("button", { name: "Create", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Original edits" })).toBeVisible();
}

test("opening a file by keyboard from Welcome makes that file the Save target", async ({
  page,
}) => {
  await installPickers(page);
  await page.goto("/");
  await command(page, "Open…", true);
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
  await expect(page.locator('[data-element="system-a"]')).toBeVisible();
  await command(page, "Save");
  await expect.poll(() => page.evaluate(() => !!window.archie85.saved)).toBe(true);
  const result = await page.evaluate(() => window.archie85);
  expect(result.picked).toBe(1);
  expect(result.savePicker).toBe(0);
  expect(decodeModel(result.saved).name).toBe("Model A");
});

test("active-editor Open protects unsaved edits and offers Cancel or Discard", async ({
  page,
}, info) => {
  await installPickers(page);
  await page.goto("/");
  await createDirtyModel(page);
  const guard = page.getByRole("dialog", { name: "Save changes before opening another model?" });
  await command(page, "Open…");
  await expect(guard).toBeVisible();
  await page.screenshot({ path: info.outputPath("file-open-unsaved-choices.png") });
  await guard.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Original edits" })).toBeVisible();
  await expect(file(page)).toBeFocused();

  await command(page, "Open…");
  await guard.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.archie85.saved)).toBe("");
});

test("picker cancellation is quiet; an invalid file leaves the active drawing and shows an alert", async ({
  page,
}) => {
  await installPickers(page);
  await page.goto("/");
  await command(page, "Open…");
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.archie85.mode = "cancel";
  });
  await command(page, "Open…");
  await expect(file(page)).toBeFocused();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.evaluate(() => {
    window.archie85.mode = "invalid";
  });
  await command(page, "Open…");
  const alert = page.getByRole("alertdialog", { name: "Could not open file" });
  await expect(alert).toBeVisible();
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(file(page)).toBeFocused();
});

test("the Welcome button uses a standard upload picker without the File System Access API", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined });
  });
  await page.goto("/");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Open local file…" }).click(),
  ]);
  await chooser.setFiles(fixture);
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
});

test("Save before Open keeps distinct file targets for both drawings", async ({ page }) => {
  await installPickers(page);
  await page.goto("/");
  await createDirtyModel(page);
  await command(page, "Open…");
  const guard = page.getByRole("dialog", { name: "Save changes before opening another model?" });
  await guard.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
  const old = await page.evaluate(() => window.archie85.writes["Original edits.yaml"]);
  expect(decodeModel(old).name).toBe("Original edits");
  await command(page, "Save");
  await expect
    .poll(() => page.evaluate(() => Object.keys(window.archie85.writes)))
    .toEqual(["Original edits.yaml", "model-a.yaml"]);
  const result = await page.evaluate(() => window.archie85);
  expect(result.writes["Original edits.yaml"]).toBe(old);
  expect(decodeModel(result.writes["model-a.yaml"]).name).toBe("Model A");
  expect(result.savePicker).toBe(1);
});

test("Save and reopen the same handle does not reload pre-save bytes", async ({ page }) => {
  await installPickers(page);
  await page.goto("/");
  await command(page, "Open…");
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", { name: "Person", exact: true })
    .click();
  await expect(page.locator("svg.drawing [data-element]")).toHaveCount(2);
  await command(page, "Open…");
  const guard = page.getByRole("dialog", { name: "Save changes before opening another model?" });
  await guard.getByRole("button", { name: "Save", exact: true }).click();
  await expect(guard).toBeHidden();
  await expect(page.locator("svg.drawing [data-element]")).toHaveCount(2);
  const saved = await page.evaluate(() => window.archie85.writes["model-a.yaml"]);
  expect(decodeModel(saved).elements).toHaveLength(2);
  await command(page, "Save");
  await expect(page.locator("footer").getByText(/\bSaved\b/)).toBeVisible();
  expect(await page.evaluate(() => window.archie85.writes["model-a.yaml"])).toBe(saved);
});

test("denied write permission preserves the opened file and offers Save As", async ({ page }) => {
  await installPickers(page);
  await page.goto("/");
  await command(page, "Open…");
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.archie85.writePermission = "denied";
  });
  await command(page, "Save");
  const alert = page.getByRole("alertdialog", { name: "Could not save file" });
  await expect(alert.getByRole("alert")).toContainText("Write permission was not granted.");
  expect(await page.evaluate(() => window.archie85.permissionRequests)).toBe(1);
  expect(await page.evaluate(() => window.archie85.writes)).toEqual({});
  await alert.getByRole("button", { name: "Choose another location…" }).click();
  await expect
    .poll(() => page.evaluate(() => Object.keys(window.archie85.writes)))
    .toEqual(["Model A.yaml"]);
});

test("file error actions use aligned columns and stack without clipping on narrow screens", async ({
  page,
}) => {
  await installPickers(page);
  await page.goto("/");
  await command(page, "Open…");
  await expect(page.getByRole("heading", { name: "Model A", exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.archie85.writePermission = "denied";
  });
  await command(page, "Save");
  const alert = page.getByRole("alertdialog", { name: "Could not save file" });
  const choose = alert.getByRole("button", { name: "Choose another location…" });
  const returnButton = alert.getByRole("button", { name: "Return to drawing" });
  await expect(choose).toBeVisible();
  const first = (await choose.boundingBox())!;
  const second = (await returnButton.boundingBox())!;
  expect(first.y).toBeCloseTo(second.y, 0);
  expect(first.width).toBeCloseTo(second.width, 0);
  expect(first.height).toBeCloseTo(second.height, 0);

  await page.setViewportSize({ width: 320, height: 620 });
  const narrowFirst = (await choose.boundingBox())!;
  const narrowSecond = (await returnButton.boundingBox())!;
  expect(narrowFirst.x).toBeCloseTo(narrowSecond.x, 0);
  expect(narrowFirst.width).toBeCloseTo(narrowSecond.width, 0);
  expect(narrowSecond.y).toBeGreaterThanOrEqual(narrowFirst.y + narrowFirst.height);
  expect(narrowSecond.x + narrowSecond.width).toBeLessThan(320);
  expect(await alert.evaluate((dialog) => dialog.scrollWidth)).toBeLessThanOrEqual(
    (await alert.boundingBox())!.width,
  );
  await returnButton.click();
  await expect(alert).toBeHidden();
});

test("cancelled Save As leaves an unsaved model unchanged and returns focus to File", async ({
  page,
}) => {
  await installPickers(page);
  await page.goto("/");
  await createDirtyModel(page);
  await page.evaluate(() => {
    window.archie85.cancelSave = true;
  });
  await command(page, "Save As…");
  await expect.poll(() => page.evaluate(() => window.archie85.savePicker)).toBe(1);
  await expect(page.getByRole("alertdialog", { name: "Could not save file" })).toHaveCount(0);
  await expect(file(page)).toBeFocused();
  await expect(page.getByRole("heading", { name: "Original edits" })).toBeVisible();
  await expect(page.locator("footer").getByText("Unsaved", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.archie85.writes)).toEqual({});
});
