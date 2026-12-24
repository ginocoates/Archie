import { _electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { decodeModel } from "@archie/model/portable";
import { card, drawing, editSharedApplication, heading } from "./support/shared-facts";

const electronPath = createRequire(join(__dirname, "noop.cjs"))("electron") as string;
const main = resolve("apps/desktop/dist/main.cjs");

async function launch(file: string, profile: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => key !== "ELECTRON_RUN_AS_NODE" && value !== undefined,
    ),
  ) as Record<string, string>;
  const application = await _electron.launch({
    executablePath: electronPath,
    args: ["--headless", "--user-data-dir=" + profile, main, file],
    env,
    timeout: 30000,
  });
  const page = await application.firstWindow();
  await application.evaluate(() => {
    const { BrowserWindow } = process.mainModule!.require("electron");
    BrowserWindow.getAllWindows()[0].setContentSize(1760, 900);
  });
  return { application, page };
}

async function closeTestApp(app: ElectronApplication) {
  const child = app.process();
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
    if (child?.exitCode === null) child.kill("SIGKILL");
  }
}

test("desktop saves and reopens one shared rename without losing fills, interaction order or replicas", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-18-desktop-"));
  const file = join(scratch, "shared-facts.yaml");
  let application: ElectronApplication | undefined;
  try {
    await copyFile(resolve("tests/acceptance/shared-facts.yaml"), file);
    const first = await launch(file, join(scratch, "first"));
    application = first.application;
    await expect(heading(first.page, "System context")).toBeVisible();
    await editSharedApplication(first.page);
    await first.page.getByRole("button", { name: "File", exact: true }).click();
    await first.page.getByRole("menuitem", { name: "Save", exact: true }).click();
    await expect
      .poll(
        async () =>
          decodeModel(await readFile(file)).elements.find((item) => item.id === "container-b")
            ?.name,
      )
      .toBe("Container B");
    await closeTestApp(application);
    application = undefined;
    const second = await launch(file, join(scratch, "second"));
    application = second.application;
    await expect(heading(second.page, "System context")).toBeVisible();
    await drawing(second.page, "View A");
    await expect(card(second.page, "container-b").locator(".card")).toHaveCSS(
      "fill",
      "rgb(236, 134, 30)",
    );
    await expect(card(second.page, "container-b").locator(".card-name")).toHaveText("Container B");
    await expect(second.page.locator("[data-step] .arrow-label")).toHaveText(["Start", "Finish"]);
    await drawing(second.page, "View B");
    await expect(card(second.page, "container-b").locator(".card")).toHaveCSS(
      "fill",
      "rgb(52, 95, 221)",
    );
    await expect(second.page.locator('[data-step="check"]')).toHaveAttribute(
      "aria-label",
      /Container B to System A/,
    );
    await drawing(second.page, "Host B");
    await expect(second.page.locator('[data-instance="replica-b"]')).toContainText("×4");
    await expect(second.page.locator('[data-instance="replica-b"] .card-name')).toHaveText(
      "Container B",
    );
  } finally {
    if (application) await closeTestApp(application);
    await rm(scratch, { recursive: true, force: true });
  }
});
