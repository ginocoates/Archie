import { openFileExport } from "./support/open-file-export";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { decodeModel } from "@archie/model/portable";
import { card, heading, properties } from "./support/shared-facts";
import { testNames, testPasswords } from "./support/hosted-identity-fixture";

test("the hosted File menu downloads the full editable model without browser or account state", async ({
  page,
}, info) => {
  const app = process.env.ARCHIE_39_APP!;
  const id = process.env.ARCHIE_39_MODEL_A!;
  const fixture = decodeModel(await readFile("tests/acceptance/portable-handoff.yaml"));
  const pool = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  try {
    await pool.query("UPDATE archie_hosted_models SET name=$2,snapshot=$3 WHERE id=$1", [
      id,
      fixture.name,
      JSON.stringify(fixture),
    ]);
  } finally {
    await pool.end();
  }
  await page.goto(app);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(testNames.alex);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("link", { name: fixture.name, exact: true }).click();
  await expect(heading(page, "System context")).toBeVisible();

  const status = page.locator(".editor-status-bar").getByRole("status");
  await page.getByRole("button", { name: "Software system", exact: true }).click();
  await expect(card(page, "system")).toBeVisible();
  await expect(status).toHaveText("Saved");
  await card(page, "system").press("Enter");
  await properties(page)
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("System from sender");
  await properties(page).getByLabel("Name", { exact: true }).press("Tab");
  await expect(card(page, "system")).toContainText("System from sender");
  await expect(status).toHaveText("Saved");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: /^Undo Edit System from sender$/ }),
  ).toBeEnabled();
  await page.keyboard.press("Escape");

  const downloading = page.waitForEvent("download");
  const exports = await openFileExport(page);
  await exports.getByRole("menuitem", { name: "Editable model…", exact: true }).click();
  const downloaded = await downloading;
  expect(downloaded.suggestedFilename()).toBe("Portable handoff.archie.yaml");
  const outfile = process.env.ARCHIE_44_WEB_ARTIFACT || info.outputPath("web-export.archie.yaml");
  await downloaded.saveAs(outfile);
  const bytes = await readFile(outfile);
  const model = decodeModel(bytes);
  expect(model.elements.find(({ id }) => id === "system")?.name).toBe("System from sender");
  expect(model.relationships).toMatchObject([
    { id: "relationship-b", source: "container-b", target: "store-b" },
  ]);
  expect(model.diagrams.find(({ id }) => id === "containers-system-b")).toMatchObject({
    scope: { element: "system-b" },
    placements: expect.arrayContaining([
      { element: "container-b", x: 40, y: 60, size: { width: 180, height: 80 } },
    ]),
  });
  expect(model.diagrams.find(({ id }) => id === "host-a-deployment")).toMatchObject({
    instances: expect.arrayContaining([
      expect.objectContaining({ id: "app-a-instance", element: "app-a" }),
    ]),
  });
  expect(bytes.toString("utf8")).not.toContain(process.env.ARCHIE_39_MODEL_A!);
  await expect(page).toHaveURL(app + "/models/" + id);
});
