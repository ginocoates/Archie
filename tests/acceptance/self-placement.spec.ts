import { navigatorElement, placeFromNavigator } from "./support/place-existing";
import { expect, test, type Page } from "@playwright/test";
import type { Reply, Request } from "../../apps/web/src/protocol";

async function openDrawing(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  await page.locator('[data-element="system-a"]').dblclick();
  await expect(
    page.getByRole("heading", { name: "System A containers", exact: true }),
  ).toBeVisible();
  await page.locator('[data-element="application-a"]').dblclick();
  await expect(
    page.getByRole("heading", { name: "Application A components", exact: true }),
  ).toBeVisible();
}

test("the current scope owner cannot be placed and another element can", async ({ page }) => {
  await openDrawing(page);
  const owner = navigatorElement(page, "application-a");
  await expect(owner).toHaveAttribute("draggable", "false");
  await owner.press("Shift+F10");
  await expect(page.getByRole("menu", { name: "Element Application A" })).toHaveCount(0);
  await placeFromNavigator(page, "component-c");
  await expect(page.locator('[data-element="component-c"]')).toBeVisible();
});

test("a rejected placement is announced without an alert and can be retried", async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      private view?: Reply["view"];
      private rejected = false;
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        this.addEventListener("message", (event: MessageEvent<Reply>) => {
          if (event.data?.view) this.view = event.data.view;
        });
      }
      override postMessage(
        message: Request,
        options?: Transferable[] | StructuredSerializeOptions,
      ) {
        if (
          !this.rejected &&
          this.view &&
          message.command?.kind === "edit" &&
          message.command.intent.type === "placeExisting"
        ) {
          this.rejected = true;
          const reply: Reply = {
            id: message.id,
            view: this.view,
            error: "The drawing changed. Try placing the element again.",
          };
          queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: reply })));
          return;
        }
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
  await openDrawing(page);
  await placeFromNavigator(page, "component-c");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "The drawing changed. Try placing the element again." }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(navigatorElement(page, "component-c")).toBeFocused();
  await expect(page.locator('[data-element="component-c"]')).toHaveCount(0);
  await placeFromNavigator(page, "component-c");
  await expect(page.locator('[data-element="component-c"]')).toBeVisible();
});
