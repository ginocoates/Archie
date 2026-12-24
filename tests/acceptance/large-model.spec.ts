import { expect, test, type Page } from "@playwright/test";
import { decodeModel } from "@archie/model/portable";
import { card, drawing, heading } from "./support/shared-facts";
import { drillToCode, editorCommand, codeDrawing } from "./support/large-release-editor";
import { releaseModel, releaseModelSizes } from "./support/large-release-model";
import { editSettled, installWire, readModelView, wireBaseline } from "./support/model-wire";

async function portableBrowser(page: Page, yaml: string) {
  await installWire(page);
  // Playwright supplies only the OS-facing picker and mock file; the real editor,
  // browser worker, model codec, Save command and reopen path remain in the test.
  await page.addInitScript((initial) => {
    let contents = initial;
    const file = {
      name: "release-model.archie.yaml",
      getFile: async () => new File([contents], "release-model.archie.yaml"),
      requestPermission: async () => "granted",
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => {
          contents = new TextDecoder().decode(bytes);
        },
        close: async () => {},
      }),
    };
    Object.assign(window, {
      showOpenFilePicker: async () => [file],
      showSaveFilePicker: async () => file,
      releaseBytes: () => contents,
    });
  }, yaml);
  await page.goto("/");
  await editorCommand(page, "File", "Open…");
  await expect(heading(page, "System context")).toBeVisible();
}

for (const size of releaseModelSizes) {
  test(`browser release exercise: ${size} systems, live paint, undo and portable reopen`, async ({
    page,
    browser,
    baseURL,
  }) => {
    const fixture = releaseModel(size);
    await portableBrowser(page, fixture.yaml);
    expect((await readModelView(page)).model?.diagrams).toHaveLength(fixture.model.diagrams.length);
    await drawing(page, "Operations landscape");
    await expect(page.locator("svg.drawing [data-element]")).toHaveCount(size * 5 + 1);
    await drawing(page, "System context");
    await drillToCode(page);
    const baseline = await wireBaseline(page);
    await page.getByRole("button", { name: "Class", exact: true }).click();
    const added = await editSettled(page, baseline, (intent) => intent.type === "addElement");
    const created = added.reply.view.model!.elements.at(-1)!;
    await expect(card(page, created.id)).toBeVisible();
    await editorCommand(page, "Edit", /^Undo/);
    await expect(card(page, created.id)).toHaveCount(0);
    await editorCommand(page, "Edit", /^Redo/);
    await expect(card(page, created.id)).toBeVisible();
    await editorCommand(page, "File", "Save");
    async function fileBytes() {
      return page.evaluate(() => (window as unknown as { releaseBytes(): string }).releaseBytes());
    }
    await expect
      .poll(async () => decodeModel(await fileBytes()).elements.at(-1)?.id)
      .toBe(created.id);
    const saved = decodeModel(await fileBytes());
    const old = saved.diagrams.find((diagram) => diagram.id === codeDrawing)!;
    expect(old.placements).toHaveLength(7);
    expect(saved.elements.slice(0, -1)).toEqual(fixture.model.elements);
    expect(saved.relationships).toEqual(fixture.model.relationships);
    expect(saved.diagrams.filter((view) => view.id !== codeDrawing)).toEqual(
      fixture.model.diagrams.filter((view) => view.id !== codeDrawing),
    );
    // A new tab in the same context can auto-restore an IndexedDB model and
    // render its System context before the explicit YAML import completes.
    const recipient = await browser.newContext({ baseURL, viewport: page.viewportSize() });
    try {
      const reopened = await recipient.newPage();
      await portableBrowser(reopened, await fileBytes());
      await drillToCode(reopened);
      await expect(card(reopened, created.id)).toBeVisible();
      expect((await readModelView(reopened)).model).toEqual(saved);
      await reopened.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(reopened.getByRole("menuitem", { name: "Undo", exact: true })).toBeDisabled();
    } finally {
      await recipient.close();
    }
  });
}
