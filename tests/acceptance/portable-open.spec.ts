import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { decodeModel } from "@archie/model/portable";
import { card, heading } from "./support/shared-facts";
import { brokenFiles } from "./support/portable-open-cases";

type PortableFiles = {
  files: Record<string, string>;
  pick: string;
  writes: string[];
  savePickerActivations: boolean[];
  blockSavePicker: boolean;
  releasePicker?: () => void;
  holdExport?: boolean;
  releaseExport?: () => void;
};
declare global {
  interface Window {
    archie45: PortableFiles;
  }
}

async function picker(page: Page, files: Record<string, string>) {
  await page.addInitScript((files) => {
    const state: PortableFiles = {
      files,
      pick: "",
      writes: [],
      savePickerActivations: [],
      blockSavePicker: false,
    };
    const handle = (name: string) => ({
      name,
      getFile: async () => new File([state.files[name]], name, { type: "application/yaml" }),
      requestPermission: async () => (navigator.userActivation.isActive ? "granted" : "denied"),
      createWritable: async () => {
        state.writes.push(name);
        return {
          write: async (bytes: Uint8Array) => {
            state.files[name] = new TextDecoder().decode(bytes);
          },
          close: async () => {},
        };
      },
    });
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      ...args: [unknown, (StructuredSerializeOptions | Transferable[])?]
    ) {
      const request = args[0] as { command?: { kind?: string } };
      if (state.holdExport && request.command?.kind === "export") {
        state.releaseExport = () => Reflect.apply(send, this, args);
        return;
      }
      Reflect.apply(send, this, args);
    };
    Object.assign(window, {
      archie45: state,
      showOpenFilePicker: async () => [handle(state.pick)],
      showSaveFilePicker: async ({ suggestedName }: { suggestedName: string }) => {
        state.savePickerActivations.push(navigator.userActivation.isActive);
        if (!navigator.userActivation.isActive) throw Error("The picker lost its user gesture.");
        if (state.blockSavePicker)
          await new Promise<void>((resolve) => {
            state.releasePicker = resolve;
          });
        return handle(suggestedName);
      },
    });
  }, files);
  await page.goto("/");
}
async function fileMenu(page: Page, label: string) {
  await page.getByRole("button", { name: "File", exact: true }).click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
}
async function open(page: Page, name: string) {
  await page.evaluate((name) => {
    window.archie45.pick = name;
  }, name);
  await fileMenu(page, "Open…");
}
const failure = (page: Page) => page.getByRole("alertdialog", { name: "Could not open file" });
const confirmation = (page: Page) =>
  page.getByRole("dialog", { name: "Save changes before opening another model?" });
async function newDirty(page: Page) {
  await page.getByRole("button", { name: "Create model", exact: true }).click();
  const create = page.getByRole("dialog", { name: "Create model" });
  await create.getByRole("textbox", { name: "Model name" }).fill("Untitled work");
  await create.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, "system")).toBeVisible();
}

test("older supported file opens in the browser without writing its original bytes", async ({
  page,
}) => {
  const earlier = await readFile("tests/acceptance/portable-older-v1.yaml", "utf8");
  await picker(page, { "earlier.yaml": earlier });
  await open(page, "earlier.yaml");
  await expect(heading(page, "System context")).toBeVisible();
  await card(page, "system-a").dblclick();
  await expect(heading(page, "System A containers")).toBeVisible();
  await expect(card(page, "application-c")).toContainText("Application C");
  expect(await page.evaluate(() => window.archie45.files["earlier.yaml"])).toBe(earlier);
  expect(await page.evaluate(() => window.archie45.writes)).toEqual([]);
});

test("loads no invalid candidate and prompts for no Save before rejection", async ({ page }) => {
  const source = await readFile("tests/acceptance/portable-handoff.yaml", "utf8");
  const bad = brokenFiles(source);
  const originals = {
    "model-a.yaml": source,
    ...Object.fromEntries(bad.map(({ name, contents }) => [name, contents])),
  };
  await picker(page, originals);
  await open(page, "model-a.yaml");
  await card(page, "system-b").dblclick();
  await expect(heading(page, "View A")).toBeVisible();
  await page.getByRole("button", { name: "Container", exact: true }).click();
  await expect(card(page, "container")).toBeVisible();

  for (const file of bad) {
    await open(page, file.name);
    await expect(failure(page).getByRole("alert")).toContainText(file.reason);
    await expect(confirmation(page)).toHaveCount(0);
    await failure(page).getByRole("button", { name: "Close", exact: true }).click();
    await expect(heading(page, "View A")).toBeVisible();
    await expect(card(page, "container")).toBeVisible();
  }
  expect(await page.evaluate(() => window.archie45.writes)).toEqual([]);
  expect(await page.evaluate(() => window.archie45.files)).toEqual(originals);
});

test("a valid open preserves the Save gesture for an untitled model and keeps the files separate", async ({
  page,
}) => {
  const earlier = await readFile("tests/acceptance/portable-older-v1.yaml", "utf8");
  await picker(page, { "earlier.yaml": earlier });
  await newDirty(page);
  await open(page, "earlier.yaml");
  await expect(confirmation(page)).toBeVisible();
  await confirmation(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(heading(page, "Earlier container drawing")).toBeVisible();
  const state = await page.evaluate(() => window.archie45);
  expect(state.savePickerActivations).toEqual([true]);
  expect(state.writes).toEqual(["Untitled work.yaml"]);
  expect(state.files["earlier.yaml"]).toBe(earlier);
  expect(
    decodeModel(state.files["Untitled work.yaml"]).elements.some(({ id }) => id === "system"),
  ).toBe(true);
});

test("a candidate turned invalid while the real Save click waits in the picker cannot trigger a write", async ({
  page,
}) => {
  const earlier = await readFile("tests/acceptance/portable-older-v1.yaml", "utf8");
  await picker(page, { "earlier.yaml": earlier });
  await newDirty(page);
  await page.evaluate(() => {
    window.archie45.blockSavePicker = true;
  });
  await open(page, "earlier.yaml");
  await confirmation(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!window.archie45.releasePicker)).toBe(true);
  await page.evaluate(() => {
    window.archie45.files["earlier.yaml"] = 'bad: "broken';
    window.archie45.releasePicker?.();
  });
  await expect(failure(page).getByRole("alert")).toContainText(/quote|quoted|scalar/i);
  const state = await page.evaluate(() => {
    const { files, writes, savePickerActivations } = window.archie45;
    return { files, writes, savePickerActivations };
  });
  expect(state.savePickerActivations).toEqual([true]);
  expect(state.writes).toEqual([]);
  expect(state.files).toEqual({ "earlier.yaml": 'bad: "broken' });
  await failure(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(heading(page, "Untitled work")).toBeVisible();
  await expect(card(page, "system")).toBeVisible();
});

test("a valid bound-file replacement authorizes the existing handle in the click and validates before writing", async ({
  page,
}) => {
  const source = await readFile("tests/acceptance/portable-handoff.yaml", "utf8");
  const earlier = await readFile("tests/acceptance/portable-older-v1.yaml", "utf8");
  await picker(page, { "model-a.yaml": source, "earlier.yaml": earlier });
  await open(page, "model-a.yaml");
  await expect(heading(page, "System context")).toBeVisible();
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, "system")).toBeVisible();
  await open(page, "earlier.yaml");
  await confirmation(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(heading(page, "Earlier container drawing")).toBeVisible();
  const snapshot = await page.evaluate(() => window.archie45);
  expect(snapshot.savePickerActivations).toEqual([]);
  expect(snapshot.writes).toEqual(["model-a.yaml"]);
  expect(snapshot.files["earlier.yaml"]).toBe(earlier);
  expect(
    decodeModel(snapshot.files["model-a.yaml"]).elements.some(({ id }) => id === "system"),
  ).toBe(true);
});

test("a file that changes while the worker prepares a save is rejected before createWritable", async ({
  page,
}) => {
  const earlier = await readFile("tests/acceptance/portable-older-v1.yaml", "utf8");
  await picker(page, { "earlier.yaml": earlier });
  await newDirty(page);
  await page.evaluate(() => {
    window.archie45.holdExport = true;
  });
  await open(page, "earlier.yaml");
  await confirmation(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!window.archie45.releaseExport)).toBe(true);
  await page.evaluate(() => {
    window.archie45.files["earlier.yaml"] = 'bad: "broken';
    window.archie45.releaseExport?.();
  });
  await expect(failure(page).getByRole("alert")).toContainText(/quote|quoted|scalar/i);
  expect(await page.evaluate(() => window.archie45.writes)).toEqual([]);
  await failure(page).getByRole("button", { name: "Close", exact: true }).click();
  await expect(card(page, "system")).toBeVisible();
});
