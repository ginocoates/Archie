import { expect, test } from "@playwright/test";

test("the hosted editor exposes no desktop agent grant or MCP endpoint", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.hasOwn(window, "archie"))).toBe(false);
  await expect(page.getByRole("button", { name: /Disconnect .*client/ })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /^(Follow|Take over|Resume on .*)$/u }),
  ).toHaveCount(0);
  const response = await request.post("/api/mcp", {
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18" },
    },
    headers: { accept: "application/json, text/event-stream" },
  });
  expect(response.status()).toBe(404);
});
