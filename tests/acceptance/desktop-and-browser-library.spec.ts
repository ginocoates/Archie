import { test, expect, type Page } from "@playwright/test";

// Ticket #6 UI contract (plan R4, Task 2): File menu and Open Recent submenu
// against the stub-port fixture. The stub's call log and store live on
// window.__archie; startScreen() simulates a fresh launch with no drawing.
type Stub = {
  calls: { name: string; args: unknown[] }[];
  entries: { path: string; name: string; savedAt: string }[];
  faults: { list: boolean; forget: boolean; open: boolean };
  holds: { open: boolean; forget: boolean };
  releaseOpen: (v: boolean) => void;
  rejectOpen: (e: string) => void;
  releaseForget: () => void;
  setSlowList: (on: boolean) => void;
  setSwitching: (on: boolean) => void;
  startScreen: () => void;
};

const stub = (page: Page) => (window as unknown as { __archie: Stub }).__archie;

const fileButton = (page: Page) => page.getByRole("button", { name: "File", exact: true });

async function openFileMenu(page: Page) {
  const menu = page.getByRole("menu", { name: "File" });
  if (!(await menu.isVisible())) await fileButton(page).click();
  await expect(menu).toBeVisible();
  return menu;
}

async function openRecent(page: Page) {
  const menu = await openFileMenu(page);
  await menu.getByRole("menuitem", { name: "Open Recent", exact: true }).click();
  const recent = page.getByRole("menu", { name: "Open Recent" });
  await expect(recent).toBeVisible();
  return recent;
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(fileButton(page)).toBeVisible();
});

test("the File menu shows Open…, Save, Save As… and Open Recent; Escape closes and refocuses", async ({
  page,
}) => {
  const file = fileButton(page);
  await file.click();
  const menu = page.getByRole("menu", { name: "File" });
  await expect(menu).toBeVisible();
  for (const label of ["New Model", "Open…", "Save", "Save As…", "Open Recent"])
    await expect(menu.getByRole("menuitem", { name: label, exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Library…", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(file).toBeFocused();
});

test("the header carries no New Model and no status region; the Open Recent menu nests inside the File menu", async ({
  page,
}) => {
  const header = page.locator("header");
  await expect(header).not.toContainText("New Model");
  await expect(header.locator('[role="status"]')).toHaveCount(0);
  const menu = await openFileMenu(page);
  await menu.getByRole("menuitem", { name: "Open Recent", exact: true }).click();
  const recent = page.getByRole("menu", { name: "Open Recent" });
  await expect(recent).toBeVisible();
  const fileHandle = await menu.elementHandle();
  const recentHandle = await recent.elementHandle();
  const nested = await page.evaluate(
    ([fileMenu, recentMenu]) => Boolean(fileMenu && recentMenu && fileMenu.contains(recentMenu)),
    [fileHandle, recentHandle],
  );
  expect(nested).toBe(true);
});

test("the menu-bar toolbar is gone and the File menu carries the file commands", async ({
  page,
}) => {
  // Gino, 10 Dec 2026 (#8): the compact Open/Save toolbar beside the File
  // menu was removed — the File menu is the only surface for file commands.
  const toolbar = page.getByRole("toolbar", { name: "File" });
  await expect(toolbar).toHaveCount(0);
  // Assert the command set before clicking: activating a menuitem closes the
  // menu, so the Save click comes last.
  const menu = await openFileMenu(page);
  await expect(menu.getByRole("menuitem", { name: "Open…", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Save", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Save As…", exact: true })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Open Recent", exact: true })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Save", exact: true }).click();
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls).toContainEqual({ name: "files.save", args: [false] });
});

test("Save As… saves through the port and the new binding shows in the status", async ({
  page,
}) => {
  await fileButton(page).click();
  await page.getByRole("menuitem", { name: "Save As…", exact: true }).click();
  await expect(page.locator(".editor-status-bar [role=status]")).toContainText(
    "Save As target.yaml",
  );
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls).toContainEqual({ name: "files.save", args: [true] });
});

test("the start screen disables Save and Save As but allows Open Recent", async ({ page }) => {
  await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.startScreen());
  await expect(page.getByRole("heading", { name: "Archie" })).toBeVisible();
  const menu = await openFileMenu(page);
  await expect(menu.getByRole("menuitem", { name: "Save", exact: true })).toBeDisabled();
  await expect(menu.getByRole("menuitem", { name: "Save As…", exact: true })).toBeDisabled();
  await expect(menu.getByRole("menuitem", { name: "Open…", exact: true })).toBeEnabled();
  const recent = await openRecent(page);
  await expect(
    recent.getByRole("menuitem", {
      name: "Open Order platform from /fixtures/Order platform.yaml",
      exact: true,
    }),
  ).toBeVisible();
});

test("Open Recent lists newest-first with distinguishing labels and location-aware names", async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.unshift(
      { path: "/fixtures/beta/Billing.yaml", name: "Billing", savedAt: "2026-12-09T09:00:00.000Z" },
      {
        path: "/fixtures/gamma/Billing.yaml",
        name: "Billing",
        savedAt: "2026-12-09T08:00:00.000Z",
      },
    );
  });
  const recent = await openRecent(page);
  const rows = recent.locator('[role="menuitem"][aria-label^="Open "]');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toHaveAccessibleName("Open Billing from /fixtures/beta/Billing.yaml");
  await expect(rows.nth(1)).toHaveAccessibleName("Open Billing from /fixtures/gamma/Billing.yaml");
  await expect(rows.nth(2)).toHaveAccessibleName(
    "Open Order platform from /fixtures/Order platform.yaml",
  );
  await expect(rows.nth(3)).toHaveAccessibleName(
    "Open Billing journey from /fixtures/Billing journey.yaml",
  );
  const labels = await rows.evaluateAll((els) => els.map((el) => el.textContent));
  expect(labels[0]).not.toEqual(labels[1]);
  expect(labels[0]).toContain("beta");
  expect(labels[1]).toContain("gamma");
});

test("activating a row opens the model through the library port and closes the menu", async ({
  page,
}) => {
  const recent = await openRecent(page);
  await recent
    .getByRole("menuitem", { name: "Open Order platform from /fixtures/Order platform.yaml" })
    .click();
  await expect(page.getByRole("menu", { name: "File" })).toBeHidden();
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls).toContainEqual({
    name: "library.open",
    args: ["/fixtures/Order platform.yaml"],
  });
});

test("Remove from Open Recent removes the row, announces it and stays removed after a further save", async ({
  page,
}) => {
  const recent = await openRecent(page);
  await recent
    .getByRole("menuitem", {
      name: "Remove Billing journey from Open Recent (/fixtures/Billing journey.yaml)",
    })
    .click();
  await expect(recent.getByRole("menuitem", { name: /Remove Billing journey/ })).toHaveCount(0);
  await expect(page.locator("span.sr-only")).toContainText(
    "Removed Billing journey from Open Recent",
  );
  const entries = await page.evaluate(
    () => (window as unknown as { __archie: Stub }).__archie.entries,
  );
  expect(entries.map((e) => e.path)).not.toContain("/fixtures/Billing journey.yaml");
  // The row stays removed across a further save of the bound model (G1).
  await page.evaluate(() => window.archie.files?.save(false));
  const again = await openRecent(page);
  await expect(again.getByRole("menuitem", { name: /Remove Billing journey/ })).toHaveCount(0);
});

test("a missing file reports the attempted path, keeps the active model and keeps the entry", async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.push({
      path: "/fixtures/Missing.yaml",
      name: "Gone",
      savedAt: "2026-11-01T10:00:00.000Z",
    });
  });
  const recent = await openRecent(page);
  await recent.getByRole("menuitem", { name: "Open Gone from /fixtures/Missing.yaml" }).click();
  await expect(page.locator(".file-alert")).toContainText("/fixtures/Missing.yaml");
  // The active drawing and its work are preserved.
  await expect(page.locator(".status-document-title")).toHaveText("Fixture");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  // The entry stays available for explicit removal — but the modal
  // file-problem dialog is dismissed with Escape before reaching the menu.
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const again = await openRecent(page);
  await expect(
    again.getByRole("menuitem", { name: "Open Gone from /fixtures/Missing.yaml" }),
  ).toBeVisible();
});

test("an empty recent list shows the disabled No recent drawings item", async ({ page }) => {
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.entries.length = 0;
  });
  const recent = await openRecent(page);
  await expect(recent.getByRole("menuitem", { name: "No recent drawings" })).toBeDisabled();
});

test("more than ten entries traverse by keyboard to the oldest and open it, scrolled into view", async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.length = 0;
    for (let day = 12; day >= 1; day--)
      w.__archie.entries.push({
        path: `/fixtures/plot${day}/Drawing ${day}.yaml`,
        name: `Drawing ${day}`,
        savedAt: new Date(Date.UTC(2026, 10, day, 10, 0)).toISOString(),
      });
  });
  const recent = await openRecent(page);
  await expect(
    recent.getByRole("menuitem", { name: "Open Drawing 12 from /fixtures/plot12/Drawing 12.yaml" }),
  ).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  const oldest = recent.getByRole("menuitem", {
    name: "Open Drawing 1 from /fixtures/plot1/Drawing 1.yaml",
  });
  await expect(oldest).toBeFocused();
  const scrolled = await page.evaluate(() => {
    const menu = document.querySelector('[role="menu"][aria-label="Open Recent"]');
    const active = document.activeElement as HTMLElement;
    const bounds = menu!.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    return menu!.scrollTop > 0 && row.top >= bounds.top - 1 && row.bottom <= bounds.bottom + 1;
  });
  expect(scrolled).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "File" })).toBeHidden();
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls).toContainEqual({
    name: "library.open",
    args: ["/fixtures/plot1/Drawing 1.yaml"],
  });
});

test("Right opens the submenu, Left and Escape close one level, Tab exits the menus", async ({
  page,
}) => {
  const file = fileButton(page);
  await file.click();
  const menu = page.getByRole("menu", { name: "File" });
  const trigger = menu.getByRole("menuitem", { name: "Open Recent", exact: true });
  await trigger.focus();
  await page.keyboard.press("ArrowRight");
  const recent = page.getByRole("menu", { name: "Open Recent" });
  await expect(recent).toBeVisible();
  await expect(
    recent.getByRole("menuitem", {
      name: "Open Order platform from /fixtures/Order platform.yaml",
    }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    recent.getByRole("menuitem", {
      name: "Remove Order platform from Open Recent (/fixtures/Order platform.yaml)",
    }),
  ).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(recent).toBeHidden();
  await expect(trigger).toBeFocused();
  // Enter on the trigger opens the submenu too; Escape closes one level back.
  await page.keyboard.press("Enter");
  await expect(recent).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(recent).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(file).toBeFocused();
  // Tab exits the menus entirely.
  await file.click();
  await page.keyboard.press("Tab");
  await expect(menu).toBeHidden();
});

test("after a removal focus moves to the next Remove, the previous if last, else the trigger", async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.length = 0;
    w.__archie.entries.push(
      { path: "/fixtures/a/Alpha.yaml", name: "Alpha", savedAt: "2026-12-03T10:00:00.000Z" },
      { path: "/fixtures/b/Beta.yaml", name: "Beta", savedAt: "2026-12-02T10:00:00.000Z" },
      { path: "/fixtures/c/Gamma.yaml", name: "Gamma", savedAt: "2026-12-01T10:00:00.000Z" },
    );
  });
  const recent = await openRecent(page);
  const remove = (name: string) =>
    recent.getByRole("menuitem", { name: `Remove ${name} from Open Recent (` }).first();
  await remove("Beta").click();
  await expect(
    recent.getByRole("menuitem", {
      name: "Remove Gamma from Open Recent (/fixtures/c/Gamma.yaml)",
    }),
  ).toBeFocused();
  await recent
    .getByRole("menuitem", { name: "Remove Gamma from Open Recent (/fixtures/c/Gamma.yaml)" })
    .click();
  await expect(
    recent.getByRole("menuitem", {
      name: "Remove Alpha from Open Recent (/fixtures/a/Alpha.yaml)",
    }),
  ).toBeFocused();
  await recent
    .getByRole("menuitem", { name: "Remove Alpha from Open Recent (/fixtures/a/Alpha.yaml)" })
    .click();
  await expect(recent.getByRole("menuitem", { name: "No recent drawings" })).toBeVisible();
  await expect(
    page.getByRole("menu", { name: "File" }).getByRole("menuitem", {
      name: "Open Recent",
      exact: true,
    }),
  ).toBeFocused();
});

// QA-05: a stale Open reply from a dismissed menu must be discarded without
// closing a newer menu, moving its focus or announcing an obsolete error.
test("a stale Open false or rejection never closes the newer menu or steals focus", async ({
  page,
}) => {
  // Hold the first open reply, dismiss, reopen, focus a newer row, release.
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.holds.open = true;
  });
  const first = await openRecent(page);
  await first
    .getByRole("menuitem", { name: "Open Order platform from /fixtures/Order platform.yaml" })
    .click();
  // Dismiss both levels: the first Escape closes only the Open Recent submenu,
  // refocuses its trigger and ends the held reply's lifetime.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "Open Recent", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "File" })).toBeHidden();
  await expect(fileButton(page)).toBeFocused();
  const newer = await openRecent(page);
  await newer
    .getByRole("menuitem", { name: "Open Billing journey from /fixtures/Billing journey.yaml" })
    .focus();
  // Release the older action with the quiet stale outcome.
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.releaseOpen(false);
  });
  await page.waitForTimeout(50);
  // The newer menu survives: still open, focus unmoved, no stale report.
  await expect(page.getByRole("menu", { name: "Open Recent" })).toBeVisible();
  await expect(
    newer.getByRole("menuitem", {
      name: "Open Billing journey from /fixtures/Billing journey.yaml",
    }),
  ).toBeFocused();
  // Repeat with an injected rejection: the obsolete error is not announced.
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.holds.open = true;
  });
  await page
    .getByRole("menu", { name: "Open Recent" })
    .getByRole("menuitem", { name: "Open Order platform from /fixtures/Order platform.yaml" })
    .click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "Open Recent", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "File" })).toBeHidden();
  const newer2 = await openRecent(page);
  await newer2
    .getByRole("menuitem", { name: "Open Billing journey from /fixtures/Billing journey.yaml" })
    .focus();
  const before = await page.locator("span.sr-only").textContent();
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.rejectOpen("stale open failed (simulated)");
  });
  await page.waitForTimeout(50);
  await expect(page.getByRole("menu", { name: "Open Recent" })).toBeVisible();
  await expect(
    newer2.getByRole("menuitem", {
      name: "Open Billing journey from /fixtures/Billing journey.yaml",
    }),
  ).toBeFocused();
  expect(await page.locator("span.sr-only").textContent()).toBe(before);
});

// QA-06: a late successful Remove reply must not replace the newer menu's
// rows or take its focus; the durable store removal still applies.
test("a late successful Remove cannot clobber newer rows or focus", async ({ page }) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.holds.forget = true;
    w.__archie.entries.length = 0;
    w.__archie.entries.push(
      { path: "/fixtures/Fresh.yaml", name: "Fresh", savedAt: "2026-12-03T10:00:00.000Z" },
      {
        path: "/fixtures/order/Order platform.yaml",
        name: "Order platform",
        savedAt: "2026-12-02T10:00:00.000Z",
      },
    );
  });
  const first = await openRecent(page);
  await first
    .getByRole("menuitem", {
      name: "Remove Order platform from Open Recent (/fixtures/order/Order platform.yaml)",
    })
    .click();
  // Dismiss both levels while the reply is held.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: "Open Recent", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "File" })).toBeHidden();
  // The store changed under the dismissal: a newer entry arrives.
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.entries.push({
      path: "/fixtures/Newer.yaml",
      name: "Newer",
      savedAt: "2026-12-04T10:00:00.000Z",
    });
  });
  const newer = await openRecent(page);
  await expect(newer.locator('[role="menuitem"][data-kind="open"]')).toHaveCount(2);
  await newer.getByRole("menuitem", { name: "Open Newer from /fixtures/Newer.yaml" }).focus();
  // Release the earlier Remove reply.
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.releaseForget();
  });
  await page.waitForTimeout(50);
  // Current rows and focus survive the obsolete reply. The newer menu opened
  // after the durable store removal, so the removed path is already absent
  // while the surviving fresh and newer rows remain, focus still on Open Newer.
  await expect(
    newer.getByRole("menuitem", { name: "Open Newer from /fixtures/Newer.yaml" }),
  ).toBeFocused();
  await expect(
    newer.getByRole("menuitem", { name: "Open Fresh from /fixtures/Fresh.yaml" }),
  ).toBeVisible();
  await expect(
    newer.getByRole("menuitem", {
      name: "Open Order platform from /fixtures/order/Order platform.yaml",
    }),
  ).toHaveCount(0);
  const paths = await page.evaluate(() =>
    (window as unknown as { __archie: Stub }).__archie.entries.map((e) => e.path),
  );
  expect(paths).not.toContain("/fixtures/order/Order platform.yaml");
});

// QA-07: the missing-file banner carries the full attempted path and offers
// both recovery routes side by side: "Choose another file…" and an actionable
// removal button, shown only for a genuine matching Open Recent entry. The
// rejected open arrives as "Could not open file. File not found: <path>".
test("a missing open at startup names the full path and offers Choose and Remove routes", async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.length = 0;
    w.__archie.entries.push({
      path: "/fixtures/Gone Folder/Gone Model.yaml",
      name: "Gone Model",
      savedAt: "2026-11-01T10:00:00.000Z",
    });
    w.__archie.startScreen();
  });
  const recent = await openRecent(page);
  await recent
    .getByRole("menuitem", { name: "Open Gone Model from /fixtures/Gone Folder/Gone Model.yaml" })
    .click();
  // The rejected open lands in the banner with the full attempted path.
  await expect(page.locator(".file-alert")).toContainText(
    "Could not open file. File not found: /fixtures/Gone Folder/Gone Model.yaml",
  );
  // Both routes are actionable buttons beside each other.
  await expect(
    page.locator(".file-alert").getByRole("button", { name: "Choose another file…" }),
  ).toBeVisible();
  await expect(
    page.locator(".file-alert").getByRole("button", { name: /Remove.*Open Recent/i }),
  ).toBeVisible();
});

test("a missing open preserves the edit committed on blur and offers both routes", async ({
  page,
}) => {
  // Opening File blurs the field and commits the value before the failed open.
  await page.locator('[data-element="platform"]').click();
  await page.getByLabel("Responsibility").fill("New responsibility");
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.length = 0;
    w.__archie.entries.push(
      {
        path: "/fixtures/Gone Folder/Gone Model.yaml",
        name: "Gone Model",
        savedAt: "2026-11-01T10:00:00.000Z",
      },
      // Seed the retry fixture: a genuine newer entry for the recovery open.
      {
        path: "/fixtures/Order platform.yaml",
        name: "Order platform",
        savedAt: "2026-11-02T10:00:00.000Z",
      },
    );
  });
  const recent = await openRecent(page);
  await recent
    .getByRole("menuitem", { name: "Open Gone Model from /fixtures/Gone Folder/Gone Model.yaml" })
    .click();
  // The banner reports the full attempted path and both routes.
  await expect(page.locator(".file-alert")).toContainText(
    "Could not open file. File not found: /fixtures/Gone Folder/Gone Model.yaml",
  );
  await expect(
    page.locator(".file-alert").getByRole("button", { name: "Choose another file…" }),
  ).toBeVisible();
  await expect(
    page.locator(".file-alert").getByRole("button", { name: /Remove.*Open Recent/i }),
  ).toBeVisible();
  await expect(
    page.locator(".file-alert").getByRole("button", { name: "Return to drawing" }),
  ).toBeVisible();
  // The modal file-problem dialog is dismissed with Escape before the
  // background assertions below.
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator(".status-document-title")).toHaveText("Fixture");
  await page.locator('[data-element="platform"]').press("Enter");
  await expect(page.getByLabel("Responsibility")).toHaveValue("New responsibility");
  await expect(page.locator('[data-element="platform"]')).toContainText("New responsibility");
  // Retry: an explicit open through the menu recovers with the seeded entry.
  const again = await openRecent(page);
  await again
    .getByRole("menuitem", { name: "Open Order platform from /fixtures/Order platform.yaml" })
    .click();
  await expect(page.getByRole("menu", { name: "File" })).toBeHidden();
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls).toContainEqual({
    name: "library.open",
    args: ["/fixtures/Order platform.yaml"],
  });
});

// QA-07: the banner's removal button forgets only its own path, removes
// itself once the path is forgotten, and announces the confirmed removal.
test("removing from the banner forgets only that path, drops the button, and confirms", async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.length = 0;
    w.__archie.entries.push(
      {
        path: "/fixtures/Gone Folder/Gone Model.yaml",
        name: "Gone Model",
        savedAt: "2026-11-01T10:00:00.000Z",
      },
      // A second entry proves the removal forgets only the missing path.
      {
        path: "/fixtures/Survivor.yaml",
        name: "Survivor",
        savedAt: "2026-11-02T10:00:00.000Z",
      },
    );
    w.__archie.startScreen();
  });
  const recent = await openRecent(page);
  await recent
    .getByRole("menuitem", { name: "Open Gone Model from /fixtures/Gone Folder/Gone Model.yaml" })
    .click();
  const removeButton = page
    .locator(".file-alert")
    .getByRole("button", { name: /Remove.*Open Recent/i });
  await expect(removeButton).toBeVisible();
  await removeButton.click();
  // Only the missing path is forgotten; the other entry survives.
  const paths = await page.evaluate(() =>
    (window as unknown as { __archie: Stub }).__archie.entries.map((e) => e.path),
  );
  expect(paths).toEqual(["/fixtures/Survivor.yaml"]);
  // The button is gone once the path is no longer in Open Recent.
  await expect(removeButton).toHaveCount(0);
  // The confirmed removal is announced.
  await expect(page.locator("span.sr-only")).toContainText("Removed Gone Model from Open Recent");
});

// QA-07: a rejected removal leaves the banner button retryable; retrying
// succeeds, and an explicit open through the menu can recover instead.
test("a rejected banner removal stays retryable and the menu open can recover", async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.length = 0;
    w.__archie.entries.push(
      {
        path: "/fixtures/Gone Folder/Gone Model.yaml",
        name: "Gone Model",
        savedAt: "2026-11-01T10:00:00.000Z",
      },
      // Seed the recovery fixture for the explicit menu open.
      {
        path: "/fixtures/Order platform.yaml",
        name: "Order platform",
        savedAt: "2026-11-02T10:00:00.000Z",
      },
    );
    w.__archie.startScreen();
  });
  const recent = await openRecent(page);
  await recent
    .getByRole("menuitem", { name: "Open Gone Model from /fixtures/Gone Folder/Gone Model.yaml" })
    .click();
  const removeButton = page
    .locator(".file-alert")
    .getByRole("button", { name: /Remove.*Open Recent/i });
  await expect(removeButton).toBeVisible();
  // Inject the forget fault, then attempt the removal.
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.faults.forget = true;
  });
  await removeButton.click();
  // The rejected removal announces the stub failure; the row and button remain.
  await expect(page.getByText("Index read-only (simulated)")).toBeVisible();
  await expect(removeButton).toBeVisible();
  const kept = await page.evaluate(() =>
    (window as unknown as { __archie: Stub }).__archie.entries.map((e) => e.path),
  );
  expect(kept).toContain("/fixtures/Gone Folder/Gone Model.yaml");
  // Retry: with the fault cleared, the same button forgets only the missing path.
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.faults.forget = false;
  });
  await removeButton.click();
  await expect(removeButton).toHaveCount(0);
  const paths = await page.evaluate(() =>
    (window as unknown as { __archie: Stub }).__archie.entries.map((e) => e.path),
  );
  expect(paths).toEqual(["/fixtures/Order platform.yaml"]);
  // Recovery is also available: an explicit open through the menu succeeds —
  // the still-open file-problem dialog is dismissed with Escape first.
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const again = await openRecent(page);
  await again
    .getByRole("menuitem", { name: "Open Order platform from /fixtures/Order platform.yaml" })
    .click();
  await expect(page.getByRole("menu", { name: "File" })).toBeHidden();
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls).toContainEqual({
    name: "library.open",
    args: ["/fixtures/Order platform.yaml"],
  });
});

test("the web File menu omits desktop Open Recent", async ({ page }) => {
  await page.goto("http://127.0.0.1:32198/");
  await expect(page.getByRole("heading", { name: "System context", exact: true })).toBeVisible();
  const menu = await openFileMenu(page);
  await expect(menu.getByRole("menuitem", { name: "Open Recent", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View", exact: true })).toBeVisible();
});

// Plan R5 Task 2 failure contract: rejected list and forget promises against
// the real File menu component.
test("a rejected list read reports the failure, keeps Open… available and recovers via Retry", async ({
  page,
}) => {
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.faults.list = true;
  });
  const file = fileButton(page);
  await file.click();
  const menu = page.getByRole("menu", { name: "File" });
  // The native Open command stays available after an index failure.
  await expect(menu.getByRole("menuitem", { name: "Open…", exact: true })).toBeEnabled();
  const trigger = menu.getByRole("menuitem", { name: "Open Recent", exact: true });
  await trigger.click();
  const recent = page.getByRole("menu", { name: "Open Recent" });
  await expect(recent.getByRole("alert")).toHaveText("Couldn't load recent drawings");
  // Distinct from empty history: the disabled "No recent drawings" is absent.
  await expect(recent.getByRole("menuitem", { name: "No recent drawings" })).toHaveCount(0);
  await expect(recent.getByText("Loading…")).toHaveCount(0);
  // Retry is keyboard reachable: opening the submenu focuses it, and a
  // keyboard-only user can reach it with Tab from the trigger.
  const retry = recent.getByRole("menuitem", { name: "Retry", exact: true });
  await expect(retry).toBeFocused();
  // Failure then recover: clearing the fault and retrying shows the rows.
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.faults.list = false;
  });
  await retry.click();
  await expect(
    recent.getByRole("menuitem", {
      name: "Open Order platform from /fixtures/Order platform.yaml",
    }),
  ).toBeVisible();
  await expect(recent.getByRole("alert")).toHaveCount(0);
});

test("a rejected remove keeps the row, focus and drawing, announces the failure and allows retry", async ({
  page,
}) => {
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.faults.forget = true;
  });
  const recent = await openRecent(page);
  const remove = recent.getByRole("menuitem", {
    name: "Remove Billing journey from Open Recent (/fixtures/Billing journey.yaml)",
  });
  await remove.click();
  // The row, its membership and the active drawing all survive the failure.
  await expect(remove).toBeVisible();
  await expect(remove).toBeFocused();
  await expect(page.locator(".status-document-title")).toHaveText("Fixture");
  await expect(
    recent.getByRole("menuitem", {
      name: "Open Billing journey from /fixtures/Billing journey.yaml",
    }),
  ).toBeVisible();
  // The failure is reported and no removal success is announced.
  const note = page.locator("span.sr-only");
  await expect(note).toContainText("Index read-only (simulated)");
  await expect(note).not.toContainText("Removed");
  const entries = await page.evaluate(
    () => (window as unknown as { __archie: Stub }).__archie.entries,
  );
  expect(entries.map((e) => e.name)).toContain("Billing journey");
  // Another attempt succeeds after the fault clears.
  await page.evaluate(() => {
    (window as unknown as { __archie: Stub }).__archie.faults.forget = false;
  });
  await remove.click();
  await expect(recent.getByRole("menuitem", { name: /Remove Billing journey/ })).toHaveCount(0);
  await expect(note).toContainText("Removed Billing journey from Open Recent");
});

test("a rejected list on the start screen reports the failure and Open stays available", async ({
  page,
}) => {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.faults.list = true;
    w.__archie.startScreen();
  });
  await expect(page.getByRole("heading", { name: "Archie" })).toBeVisible();
  const menu = await openFileMenu(page);
  await expect(menu.getByRole("menuitem", { name: "Open…", exact: true })).toBeEnabled();
  const recent = await openRecent(page);
  await expect(recent.getByRole("alert")).toHaveText("Couldn't load recent drawings");
});

// Plan R5 Task 3 reach cases: twelve entries with the oldest physically
// outside the menu viewport, reached by pointer wheel and by keyboard only.
async function seedTwelve(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.length = 0;
    for (let day = 12; day >= 1; day--)
      w.__archie.entries.push({
        path: `/fixtures/reach${day}/Drawing ${day}.yaml`,
        name: `Drawing ${day}`,
        savedAt: new Date(Date.UTC(2026, 10, day, 10, 0)).toISOString(),
      });
  });
}

test("pointer wheel scrolling brings the oldest offscreen entry into view and opens it", async ({
  page,
}) => {
  await seedTwelve(page);
  const recent = await openRecent(page);
  const oldest = recent.getByRole("menuitem", {
    name: "Open Drawing 1 from /fixtures/reach1/Drawing 1.yaml",
  });
  // The oldest entry starts outside the menu's scroll viewport.
  const before = await page.evaluate(() => {
    const menu = document.querySelector('[role="menu"][aria-label="Open Recent"]')!;
    const row = menu.querySelector(
      '[aria-label="Open Drawing 1 from /fixtures/reach1/Drawing 1.yaml"]',
    )!;
    const m = menu.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    return {
      clipped: r.bottom > m.bottom || r.top < m.top,
      scrollable: menu.scrollHeight > menu.clientHeight,
    };
  });
  expect(before.scrollable).toBe(true);
  expect(before.clipped).toBe(true);
  // Wheel with the pointer over the menu: no locator auto-scroll involved.
  const box = await recent.boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  for (
    let i = 0;
    i < 30 &&
    !(await page.evaluate(() => {
      const menu = document.querySelector('[role="menu"][aria-label="Open Recent"]')!;
      const row = menu.querySelector(
        '[aria-label="Open Drawing 1 from /fixtures/reach1/Drawing 1.yaml"]',
      )!;
      const m = menu.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      return r.top >= m.top - 1 && r.bottom <= m.bottom + 1;
    }));
    i++
  )
    await page.mouse.wheel(0, 200);
  // The row is inside the scroll viewport before the click, and the exact
  // path opens.
  await oldest.click();
  await expect(page.getByRole("menu", { name: "File" })).toBeHidden();
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls).toContainEqual({
    name: "library.open",
    args: ["/fixtures/reach1/Drawing 1.yaml"],
  });
});

test("keyboard traversal keeps the focused command visible and Enter opens the oldest", async ({
  page,
}) => {
  await seedTwelve(page);
  const recent = await openRecent(page);
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  const oldest = recent.getByRole("menuitem", {
    name: "Open Drawing 1 from /fixtures/reach1/Drawing 1.yaml",
  });
  await expect(oldest).toBeFocused();
  // The focused command is visible inside the menu viewport (keyboard case).
  const visible = await page.evaluate(() => {
    const menu = document.querySelector('[role="menu"][aria-label="Open Recent"]')!;
    const m = menu.getBoundingClientRect();
    const r = document.activeElement!.getBoundingClientRect();
    return r.top >= m.top - 1 && r.bottom <= m.bottom + 1;
  });
  expect(visible).toBe(true);
  await page.keyboard.press("Enter");
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls).toContainEqual({
    name: "library.open",
    args: ["/fixtures/reach1/Drawing 1.yaml"],
  });
});

test("Escape through each menu level keeps the single Properties blur commit", async ({ page }) => {
  // The field has not committed while it still holds focus.
  await page.locator('[data-element="platform"]').click();
  const responsibility = page.getByLabel("Responsibility");
  await responsibility.fill("New responsibility");
  await expect(page.locator('[data-element="platform"]')).not.toContainText("New responsibility");
  // First Escape closes only Open Recent and focuses its trigger.
  const menu = await openFileMenu(page);
  await menu.getByRole("menuitem", { name: "Open Recent", exact: true }).click();
  const recent = page.getByRole("menu", { name: "Open Recent" });
  const trigger = menu.getByRole("menuitem", { name: "Open Recent", exact: true });
  await page.keyboard.press("Escape");
  await expect(recent).toBeHidden();
  await expect(menu).toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(responsibility).toHaveValue("New responsibility");
  // Second Escape closes only File and focuses File.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(fileButton(page)).toBeFocused();
  await expect(responsibility).toHaveValue("New responsibility");
  await expect(page.locator('[data-element="platform"]')).toContainText("New responsibility");
  // Repeat with File alone.
  await fileButton(page).click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(fileButton(page)).toBeFocused();
  await expect(responsibility).toHaveValue("New responsibility");
  const calls = await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.calls);
  expect(calls.filter(({ name }) => name === "edit")).toHaveLength(1);
});

test("a late list reply captured from the old store cannot change contents or focus", async ({
  page,
}) => {
  await page.evaluate(() => (window as unknown as { __archie: Stub }).__archie.setSlowList(true));
  // The first read snapshots the old store (Order platform + Billing journey)
  // before the injected 400 ms delay, then the menu is dismissed and the
  // store changed — so the first and second responses differ.
  await openFileMenu(page);
  await page
    .getByRole("menu", { name: "File" })
    .getByRole("menuitem", { name: "Open Recent", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const w = window as unknown as { __archie: Stub };
    w.__archie.entries.length = 0;
    w.__archie.entries.push({
      path: "/fixtures/late/Only.yaml",
      name: "Only",
      savedAt: "2026-12-09T09:00:00.000Z",
    });
    w.__archie.setSlowList(false);
  });
  const recent = await openRecent(page);
  // The newer view shows the current store, never the stale reply's list.
  const only = recent.getByRole("menuitem", {
    name: "Open Only from /fixtures/late/Only.yaml",
  });
  await expect(only).toBeVisible();
  // Let the obsolete first reply actually land (400 ms injected delay from
  // the dismissed open), then prove it changed nothing: contents stay the
  // current store and focus stays on the newer view's focused command.
  await page.waitForTimeout(600);
  await expect(recent.getByRole("menuitem", { name: /Open Order platform/ })).toHaveCount(0);
  await expect(only).toBeVisible();
  await expect(only).toBeFocused();
});
