import { expect, test, type Page } from "@playwright/test";
import { decodeModel } from "@archie/model/portable";

type FileFixture = {
  names: string[];
  files: Record<string, string>;
  next: "" | "cancel" | "fail";
  hold: boolean;
  release: (() => void) | null;
};

declare global {
  interface Window {
    archie84: FileFixture;
  }
}

async function fakeFiles(page: Page) {
  await page.addInitScript(() => {
    const state: FileFixture = { names: [], files: {}, next: "", hold: false, release: null };
    Object.assign(window, {
      archie84: state,
      showSaveFilePicker: async ({ suggestedName }: { suggestedName: string }) => {
        state.names.push(suggestedName);
        if (state.next === "cancel") {
          state.next = "";
          throw new DOMException("Picker cancelled", "AbortError");
        }
        return {
          name: suggestedName,
          createWritable: async () => {
            let bytes = "";
            return {
              write: async (value: Uint8Array) => {
                bytes = new TextDecoder().decode(value);
              },
              close: async () => {
                if (state.hold) {
                  await new Promise<void>((resolve) => {
                    state.release = resolve;
                  });
                }
                if (state.next === "fail") {
                  state.next = "";
                  throw new Error("Could not write the test file");
                }
                state.files[suggestedName] = bytes;
              },
            };
          },
        };
      },
    });
  });
}

function readFiles(page: Page) {
  return page.evaluate(() => window.archie84);
}

function fixtureOption(page: Page, next: FileFixture["next"]) {
  return page.evaluate((next) => {
    window.archie84.next = next;
  }, next);
}

async function fileCommand(page: Page, name: string) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function nameModel(page: Page, name: string) {
  const dialog = page.getByRole("dialog", { name: "Create model" });
  await dialog.getByRole("textbox", { name: "Model name" }).fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

async function prepareOld(page: Page) {
  await fakeFiles(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  await nameModel(page, "Original");
  await fileCommand(page, "Save");
  await expect
    .poll(async () => Object.keys((await readFiles(page)).files))
    .toEqual(["Original.yaml"]);
  await expect(page.locator("footer").getByText(/\bSaved\b/)).toBeVisible();
}

async function addPerson(page: Page) {
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", {
      name: "Person",
      exact: true,
    })
    .click();
  await expect(page.locator("svg.drawing [data-element]").first()).toBeVisible();
}

function guard(page: Page) {
  return page.getByRole("dialog", { name: "Save changes before creating a new model?" });
}

test("cancel retains dirty edits; discard and Save leave two independent YAML models", async ({
  page,
}, info) => {
  await prepareOld(page);
  const old = (await readFiles(page)).files["Original.yaml"];
  await addPerson(page);
  await fileCommand(page, "New Model");
  await expect(guard(page)).toBeVisible();
  if (info.project.metadata.captureReviewScreenshots !== false) {
    await page.screenshot({ path: info.outputPath("unsaved-model-choice.png") });
  }
  await guard(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Original", exact: true })).toBeVisible();
  await expect(page.locator("svg.drawing [data-element]").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "File", exact: true })).toBeFocused();
  expect((await readFiles(page)).files["Original.yaml"]).toBe(old);

  await fileCommand(page, "New Model");
  await guard(page).getByRole("button", { name: "Discard", exact: true }).click();
  await nameModel(page, "Replacement");
  await fileCommand(page, "Save");
  await expect
    .poll(async () => (await readFiles(page)).names)
    .toEqual(["Original.yaml", "Replacement.yaml"]);
  await expect
    .poll(async () => Object.keys((await readFiles(page)).files))
    .toEqual(["Original.yaml", "Replacement.yaml"]);
  const { files } = await readFiles(page);
  expect(files["Original.yaml"]).toBe(old);
  expect(decodeModel(files["Original.yaml"]).name).toBe("Original");
  expect(decodeModel(files["Replacement.yaml"]).name).toBe("Replacement");
});

test("failed save keeps the original; retry saves its edits before switching", async ({ page }) => {
  await prepareOld(page);
  const old = (await readFiles(page)).files["Original.yaml"];
  await addPerson(page);
  await fileCommand(page, "New Model");
  await fixtureOption(page, "fail");
  await guard(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(guard(page).getByRole("alert")).toHaveText("Could not write the test file");
  await expect(page.getByRole("heading", { name: "Original", exact: true })).toBeVisible();
  expect((await readFiles(page)).files["Original.yaml"]).toBe(old);

  await guard(page).getByRole("button", { name: "Save", exact: true }).click();
  await nameModel(page, "After save");
  const saved = (await readFiles(page)).files["Original.yaml"];
  expect(saved).not.toBe(old);
  expect(decodeModel(saved).name).toBe("Original");
  expect(decodeModel(saved).elements).toHaveLength(1);
});

test("cancelling the first save picker leaves the unsaved model open", async ({ page }) => {
  await fakeFiles(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  await nameModel(page, "Untitled edits");
  await addPerson(page);
  await fileCommand(page, "New Model");
  await fixtureOption(page, "cancel");
  const save = guard(page).getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect.poll(async () => (await readFiles(page)).names).toEqual(["Untitled edits.yaml"]);
  await expect(save).toBeEnabled();
  await expect(guard(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Untitled edits", exact: true })).toBeVisible();
  await expect(page.locator("svg.drawing [data-element]").first()).toBeVisible();
  expect((await readFiles(page)).files).toEqual({});
});

test("a clean switch starts a new save target without a dirty prompt", async ({ page }) => {
  await prepareOld(page);
  const old = (await readFiles(page)).files["Original.yaml"];
  await fileCommand(page, "New Model");
  await expect(guard(page)).toHaveCount(0);
  await nameModel(page, "Clean switch");
  await fileCommand(page, "Save");
  await expect
    .poll(async () => Object.keys((await readFiles(page)).files))
    .toEqual(["Original.yaml", "Clean switch.yaml"]);
  expect((await readFiles(page)).files["Original.yaml"]).toEqual(old);
});

test("New Model is unavailable while a write is pending, and a newer edit stays dirty", async ({
  page,
}) => {
  await prepareOld(page);
  const old = (await readFiles(page)).files["Original.yaml"];
  await page.evaluate(() => {
    window.archie84.hold = true;
  });
  await fileCommand(page, "Save");
  await expect.poll(() => page.evaluate(() => !!window.archie84.release)).toBe(true);
  const file = page.getByRole("button", { name: "File", exact: true });
  await file.click();
  await expect(page.getByRole("menuitem", { name: "New Model", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await addPerson(page);
  await page.evaluate(() => {
    const state = window.archie84;
    state.hold = false;
    state.release?.();
  });
  await expect(page.locator("footer").getByText(/Unsaved changes/)).toBeVisible();
  expect((await readFiles(page)).files["Original.yaml"]).toBe(old);
  await fileCommand(page, "New Model");
  await expect(guard(page)).toBeVisible();
});

test("an edit that arrives while naming a new model still requires confirmation", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      this: Worker,
      message: { command?: { kind?: string } },
      ...rest: unknown[]
    ) {
      if (message.command?.kind === "edit") {
        Object.assign(window, {
          releaseLateEdit: () => Reflect.apply(post, this, [message, ...rest]),
        });
        return;
      }
      return Reflect.apply(post, this, [message, ...rest]);
    } as typeof post;
  });
  await prepareOld(page);
  const original = (await readFiles(page)).files["Original.yaml"];
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", {
      name: "Person",
      exact: true,
    })
    .click();
  await expect
    .poll(() => page.evaluate(() => Boolean(Reflect.get(window, "releaseLateEdit"))))
    .toBe(true);
  await fileCommand(page, "New Model");
  const naming = page.getByRole("dialog", { name: "Create model" });
  await naming.getByRole("textbox", { name: "Model name" }).fill("Replacement");
  await page.evaluate(() => Reflect.get(window, "releaseLateEdit")());
  await expect(page.locator("footer").getByText(/Unsaved changes/)).toBeVisible();
  await naming.getByRole("button", { name: "Create", exact: true }).click();
  await expect(guard(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Original", exact: true })).toBeVisible();
  expect((await readFiles(page)).files["Original.yaml"]).toBe(original);
  await guard(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(naming.getByRole("textbox", { name: "Model name" })).toHaveValue("Replacement");
  await naming.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Replacement", exact: true })).toBeVisible();
  expect(decodeModel((await readFiles(page)).files["Original.yaml"]).elements).toHaveLength(1);
});

test("worker rejects a create if an edit arrives after the final dirty check", async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    let delayed: (() => void) | null = null;
    Worker.prototype.postMessage = function (
      this: Worker,
      message: { command?: { kind?: string; previous?: unknown } },
      ...rest: unknown[]
    ) {
      if (message.command?.kind === "edit" && !delayed) {
        delayed = () => Reflect.apply(post, this, [message, ...rest]);
        return;
      }
      if (message.command?.kind === "create" && message.command.previous && delayed) {
        delayed();
        delayed = null;
      }
      return Reflect.apply(post, this, [message, ...rest]);
    } as typeof post;
  });
  await prepareOld(page);
  const original = (await readFiles(page)).files["Original.yaml"];
  await page
    .getByRole("group", { name: "Drawing tools" })
    .getByRole("button", {
      name: "Person",
      exact: true,
    })
    .click();
  await fileCommand(page, "New Model");
  const naming = page.getByRole("dialog", { name: "Create model" });
  await naming.getByRole("textbox", { name: "Model name" }).fill("Replacement");
  await naming.getByRole("button", { name: "Create", exact: true }).click();
  await expect(guard(page)).toBeVisible();
  await guard(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Original", exact: true })).toBeVisible();
  await expect(page.locator("svg.drawing [data-element]").first()).toBeVisible();
  expect((await readFiles(page)).files["Original.yaml"]).toBe(original);
});
