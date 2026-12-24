import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { Pool } from "pg";
import { testNames, testPasswords, testProof } from "./support/hosted-identity-fixture";

const app = () => process.env.ARCHIE_39_APP!;
const secretCookie = "archie-test-session";
const library = (page: Page) => page.getByRole("heading", { name: "Your model library" });
async function inArchie(page: Page) {
  await page.goto(app());
}
async function signIn(page: Page, login: string, password: string) {
  await inArchie(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Provider sign in" })).toBeVisible();
  await page.getByLabel("Username").fill(login);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
}
async function assertPrivateResponse(context: BrowserContext, containsModel: boolean) {
  const variants: Record<string, string>[] = [{}, { RSC: "1", "Next-Url": "/" }];
  for (const headers of variants) {
    const response = await context.request.get(app() + "/", { headers });
    const body = await response.text();
    expect(response.status()).toBe(200);
    if (headers.RSC) expect(response.headers()["content-type"]).toContain("text/x-component");
    expect(response.headers()["cache-control"]).toMatch(/private.*no-store|no-store.*private/);
    expect(response.headers()["referrer-policy"]).toBe("same-origin");
    expect(body.includes("Model A")).toBe(containsModel);
    expect(body).not.toContain("access_token");
  }
}

test("signed-out hosted entry has sign-in, registration and recovery but no private model data", async ({
  page,
  context,
}) => {
  await inArchie(page);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Recover access" })).toBeVisible();
  await expect(library(page)).toHaveCount(0);
  await assertPrivateResponse(context, false);
});

test("existing sign-in opens the same private library after a browser navigation", async ({
  page,
  context,
}) => {
  await signIn(page, testNames.alex, testPasswords.first);
  await expect(
    page.getByRole("list", { name: "Private models" }).getByText("Model A"),
  ).toBeVisible();
  await page.goto("about:blank");
  await inArchie(page);
  await expect(library(page)).toBeVisible();
  await expect(page.getByText("Model A", { exact: true })).toBeVisible();
  const session = (await context.cookies(app())).find(({ name }) => name === secretCookie);
  expect(session).toMatchObject({ httpOnly: true, path: "/", sameSite: "Lax" });
  expect(session?.expires).toBeGreaterThan(Date.now() / 1000);
  if (process.env.ARCHIE_ACCOUNT_SCREENSHOT)
    await page.screenshot({ path: process.env.ARCHIE_ACCOUNT_SCREENSHOT });
});

test("self-registration passes through the provider and opens a new empty private library", async ({
  page,
  context,
}) => {
  await inArchie(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create provider account" })).toBeVisible();
  await page.getByLabel("Username").fill(testNames.newAlex);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Create provider account" }).click();
  await expect(library(page)).toBeVisible();
  await expect(page.getByText("No models yet.")).toBeVisible();
  await assertPrivateResponse(context, false);
});

test("sign in to the previously used account after signing out", async ({ page, context }) => {
  await signIn(page, testNames.alex, testPasswords.first);
  await expect(page.getByText("Model A", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await assertPrivateResponse(context, false);
  await signIn(page, testNames.alex, testPasswords.first);
  await expect(page.getByText("Model A", { exact: true })).toBeVisible();
});

test("invalid provider credentials do not establish a session or expose Model A", async ({
  page,
  context,
}) => {
  await signIn(page, testNames.alex, "fixture-invalid-input");
  await expect(page.locator("main").getByRole("alert")).toHaveText(
    "Could not sign in. Try again or recover access.",
  );
  await expect(library(page)).toHaveCount(0);
  expect((await context.cookies(app())).some(({ name }) => name === secretCookie)).toBe(false);
  await assertPrivateResponse(context, false);
});

test("a signed provider response for a different client is not accepted", async ({
  page,
  context,
}) => {
  await signIn(page, testNames.wrongAudience, testPasswords.first);
  await expect(page.locator("main").getByRole("alert")).toContainText("Could not sign in");
  expect((await context.cookies(app())).some(({ name }) => name === secretCookie)).toBe(false);
  await assertPrivateResponse(context, false);
});

test("a warmed HTML and RSC route never leaks between Alice, same-profile Bea and a visitor", async ({
  browser,
}) => {
  const alice = await browser.newContext();
  const bea = await browser.newContext();
  const visitor = await browser.newContext();
  try {
    const a = await alice.newPage();
    const b = await bea.newPage();
    const v = await visitor.newPage();
    await signIn(a, testNames.alex, testPasswords.first);
    await expect(a.getByText("Model A", { exact: true })).toBeVisible();
    await assertPrivateResponse(alice, true);
    await signIn(b, testNames.bea, testPasswords.first);
    await expect(library(b)).toBeVisible();
    await expect(b.getByText("No models yet.")).toBeVisible();
    await inArchie(v);
    await expect(v.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    for (let times = 0; times < 2; times++) {
      await Promise.all([
        assertPrivateResponse(alice, true),
        assertPrivateResponse(bea, false),
        assertPrivateResponse(visitor, false),
      ]);
      await Promise.all([a.reload(), b.reload(), v.reload()]);
      await expect(a.getByText("Model A", { exact: true })).toBeVisible();
      await expect(b.getByText("Model A", { exact: true })).toHaveCount(0);
      await expect(v.getByText("Model A", { exact: true })).toHaveCount(0);
    }
  } finally {
    await Promise.all([alice.close(), bea.close(), visitor.close()]);
  }
});

test("the authorization callback is one-use; a session must still be valid in the database", async ({
  page,
  context,
}) => {
  let callback: string | undefined;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === app() && url.pathname === "/auth/callback") callback = url.href;
  });
  await inArchie(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Provider sign in" })).toBeVisible();
  const binding = (await context.cookies(app())).find(({ name }) => name === "archie-test-flow");
  expect(binding?.httpOnly).toBe(true);
  await page.getByLabel("Username").fill(testNames.alex);
  await page.getByLabel("Password", { exact: true }).fill(testPasswords.first);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Model A", { exact: true })).toBeVisible();
  expect(callback !== undefined).toBe(true);
  await context.addCookies([binding!]);
  const replay = await context.request.get(callback!, { maxRedirects: 0 });
  expect(replay.status()).toBe(303);
  expect(replay.headers().location).toBe(app() + "/?account=failed");
  expect(replay.headers()["cache-control"]).toContain("no-store");
  expect(replay.headers()["referrer-policy"]).toBe("no-referrer");
  expect(replay.headers()["set-cookie"]).toBeUndefined();
  const sql = new Pool({ connectionString: process.env.ARCHIE_39_PG_ADMIN });
  try {
    await sql.query("UPDATE archie_web_sessions SET expires_at=now() - interval '1 second'");
  } finally {
    await sql.end();
  }
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await assertPrivateResponse(context, false);
});

test("an older tab’s callback does not clear the newer sign-in in the same browser", async ({
  page,
  context,
}) => {
  const newer = await context.newPage();
  const begin = async (tab: Page) => {
    await inArchie(tab);
    await tab.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(tab.getByRole("heading", { name: "Provider sign in" })).toBeVisible();
  };
  const complete = async (tab: Page) => {
    await tab.getByLabel("Username").fill(testNames.alex);
    await tab.getByLabel("Password", { exact: true }).fill(testPasswords.first);
    await tab.getByRole("button", { name: "Continue" }).click();
  };
  await begin(page);
  await begin(newer);
  await complete(page);
  await expect(page.locator("main").getByRole("alert")).toContainText("Could not sign in");
  await complete(newer);
  await expect(newer.getByText("Model A", { exact: true })).toBeVisible();
});

test("provider recovery keeps the original owner and private library", async ({ page }) => {
  await inArchie(page);
  await page.getByRole("link", { name: "Recover access" }).click();
  await expect(page.getByRole("heading", { name: "Recover provider account" })).toBeVisible();
  await page.getByLabel("Username").fill(testNames.alex);
  await page.getByLabel("Proof").fill(testProof);
  await page.getByLabel("New password").fill(testPasswords.recovered);
  await page.getByRole("button", { name: "Recover provider account" }).click();
  await expect(page.getByRole("heading", { name: "Provider account recovered" })).toBeVisible();
  await page.getByRole("link", { name: "Return to Archie" }).click();
  await signIn(page, testNames.alex, testPasswords.recovered);
  await expect(page.getByText("Model A", { exact: true })).toBeVisible();
});

test("missing configuration stays closed rather than rendering the local editor", async ({
  page,
}) => {
  const response = await page.goto(process.env.ARCHIE_39_UNCONFIGURED!);
  expect(response?.headers()["cache-control"]).toContain("no-store");
  await expect(page.locator("main").getByRole("alert")).toHaveText(
    "Private accounts are unavailable.",
  );
  await expect(page.getByRole("button", { name: "File", exact: true })).toHaveCount(0);
  await expect(library(page)).toHaveCount(0);
});
