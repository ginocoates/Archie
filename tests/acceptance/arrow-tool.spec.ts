import { expect, test } from "@playwright/test";
import { drawing } from "./support/shared-facts";
import { editSettled, installWire, wireBaseline } from "./support/model-wire";

test("a replica ID that matches a card does not change the selected Arrow source", async ({
  page,
}) => {
  await installWire(page);
  await page.goto("/");
  await drawing(page, "Attachment collision");
  const host = page.locator('[data-element="host-a"]:not([data-instance])');
  const collidingReplica = page.locator('[data-instance="host-a"]');
  const target = page.locator('[data-element="host-b"]');
  const arrow = page.getByRole("button", { name: "Arrow", exact: true });
  await host.press("Enter");
  await expect(host).toHaveAttribute("aria-pressed", "true");
  await expect(collidingReplica).toHaveAttribute("aria-pressed", "false");
  await arrow.click();
  let baseline = await wireBaseline(page);
  await target.press("Enter");
  const first = await editSettled(page, baseline, (intent) => intent.type === "addArrow");
  expect(first.intent).toMatchObject({ arrow: { source: "host-a", target: "host-b" } });

  const spare = page.locator('[data-instance="spare"]');
  await spare.press("Enter");
  await expect(spare).toHaveAttribute("aria-pressed", "true");
  // Option was already held when focus entered this canvas. Test the click
  // itself, without a preceding global Option keydown arming the tool.
  await spare.dispatchEvent("click", { altKey: true, button: 0, detail: 1, bubbles: true });
  await expect(page.locator(".sr-only[role=status]")).toContainText("Sidecar is the source");
  baseline = await wireBaseline(page);
  await target.press("Enter");
  const second = await editSettled(page, baseline, (intent) => intent.type === "addArrow");
  expect(second.intent).toMatchObject({ arrow: { source: "sidecar", target: "host-b" } });

  await collidingReplica.press("F2");
  const rename = page.getByRole("textbox", { name: "Edit shape name", exact: true });
  await expect(rename).toHaveValue("Sidecar");
  await rename.press("Escape");
  await expect(collidingReplica).toHaveAttribute("aria-pressed", "true");
  await expect(host).toHaveAttribute("aria-pressed", "false");
  await arrow.click();
  await expect(page.locator(".sr-only[role=status]")).toContainText("Sidecar is the source");
});
