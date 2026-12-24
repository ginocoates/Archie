import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import {
  card,
  chooseDestination,
  diagramHeading,
  enterSource,
  verifyMoved,
} from "./support/component-relocation";

const electronPath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;

async function closeTestApp(app: ElectronApplication) {
  const process = app.process();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      app.close(),
      new Promise<void>((done) => {
        timer = setTimeout(done, 5000);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    // Tear down only the isolated Electron child launched by this test.
    if (process?.exitCode === null) process.kill("SIGKILL");
  }
}

test("desktop moves and saves a shared component, then one Undo restores its owning drawing", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-19-desktop-"));
  const modelPath = join(scratch, "relocation.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/component-relocation.yaml"), modelPath);
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key, value]) => key !== "ELECTRON_RUN_AS_NODE" && value !== undefined,
      ),
    ) as Record<string, string>;
    application = await _electron.launch({
      executablePath: electronPath,
      args: [
        "--headless",
        "--user-data-dir=" + join(scratch, "profile"),
        resolve("apps/desktop/dist/main.cjs"),
        modelPath,
      ],
      env,
      timeout: 30000,
    });
    await application.evaluate(() => {
      const { BrowserWindow } = process.mainModule!.require("electron");
      BrowserWindow.getAllWindows()[0].setContentSize(1760, 900);
    });
    const page = await application.firstWindow();
    await expect(diagramHeading(page, "System context")).toBeVisible();
    await enterSource(page);
    const dialog = await chooseDestination(page);
    await expect(
      dialog.getByText(/Review the parent grouping for Writes to Data Store B/),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Move", exact: true }).click();
    await verifyMoved(page);
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () =>
        decodeModel(await readFile(modelPath))
          .diagrams.find((view) => view.id === "components-application-d")
          ?.placements.map(({ element }) => element),
      )
      .toContain("component-c");
    const saved = decodeModel(await readFile(modelPath));
    expect(
      saved.diagrams.find((view) => view.id === "code-component-c")?.placements[0]?.element,
    ).toBe("class-c");
    expect(saved.relationships.find((relation) => relation.id === "detail")).toMatchObject({
      source: "component-c",
      target: "data-store-b",
    });
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("menuitem", { name: /Undo.*Move Component C/ }).click();
    await expect(card(page, "class-c")).toBeVisible();
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("button", { name: "Components", exact: true })
      .click();
    await expect(diagramHeading(page, "Application C components")).toBeVisible();
    await expect(card(page, "component-c")).toBeVisible();
    await page.getByRole("button", { name: "File", exact: true }).click();
    await page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(async () =>
        decodeModel(await readFile(modelPath))
          .diagrams.find((view) => view.id === "components-application-c")
          ?.placements.map(({ element }) => element),
      )
      .toContain("component-c");
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
