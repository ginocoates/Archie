// Ticket #6 acceptance fixture (plan R3 Task 6, R5 Task 3): drives the shipped
// desktop entry in a private, hidden Electron process against real files in a
// tmp user-data dir, one named scenario per run. Mirrors
// desktop-quit-fixture.cjs. The cold scenarios (R5 review focus 03/05) run a
// second offline process with no model path, block external network and click
// the rendered File menu with real input events.
//
// Ticket #6 review: the primary journeys — Open, Save As, canvas rename and
// library removal — are driven through the real File menu, canvas controls and
// native pickers (stubbed at dialog.showSaveDialog/showOpenDialog only); the
// bridge is used for observation (read/list) and evidence, never to perform
// the journey itself.
const { app, dialog, Menu, session: electronSession, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const { writeFileSync, chmodSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const [folder, scenario] = process.argv.slice(-2);
const target = join(folder, "Model A.yaml");
const copy = join(folder, "Model A Copy.yaml");
const libraryFile = join(folder, "library.json");
const result = {};

app.setPath("userData", folder);
if (process.platform === "darwin") app.setActivationPolicy("prohibited");

// Offline guarantee: any external request is blocked and recorded, so the node
// test can fail the journey on network use. Registered before main.cjs loads,
// so it runs first once the app is ready.
const blocked = [];
app.whenReady().then(() => {
  electronSession.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    if (/^https?:/i.test(details.url)) {
      blocked.push(details.url);
      cb({ cancel: true });
    } else cb({});
  });
});

const destinations = [];
dialog.showSaveDialog = async () => {
  assert.ok(destinations.length, "unexpected Save picker");
  const filePath = destinations.shift();
  return { canceled: filePath === null, filePath };
};
const openDestinations = [];
dialog.showOpenDialog = async () => {
  assert.ok(openDestinations.length, "unexpected Open picker");
  const filePath = openDestinations.shift();
  return { canceled: filePath === undefined, filePaths: filePath === undefined ? [] : [filePath] };
};
// Every scenario keeps its model clean, so any decision prompt is a failure.
dialog.showMessageBox = async () => {
  throw Error("unexpected decision prompt");
};
dialog.showErrorBox = (title, message) => fail(Error(title + ": " + message));

function fail(error) {
  console.error(error);
  try {
    writeFileSync(
      join(folder, "files.json"),
      JSON.stringify({ ...result, blocked, error: String(error) }),
    );
  } catch {}
  app.exit(1);
}

app.on("will-quit", () => {
  writeFileSync(join(folder, "files.json"), JSON.stringify({ ...result, blocked }));
});

function quit() {
  if (process.platform === "darwin") {
    Menu.sendActionToFirstResponder("terminate:");
  } else {
    app.quit();
  }
}

function shot(name) {
  const win = BrowserWindow.getAllWindows()[0];
  // A hidden window only composites new frames on layout/size changes; a
  // 1px nudge and back forces a fresh frame so DOM-only updates (menu rows)
  // are never captured stale.
  const [w, h] = win.getContentSize();
  return win.webContents
    .executeJavaScript("new Promise((r) => setTimeout(r, 50))")
    .then(async () => {
      win.setContentSize(w, h + 1);
      await delay(100);
      win.setContentSize(w, h);
      await delay(150);
      return win.capturePage();
    })
    .then((image) => {
      writeFileSync(join(folder, name + ".png"), image.toPNG());
    });
}

// Real pointer clicks on a rendered control: the match function runs in the
// page to locate the control's centre, then native input events deliver the
// press and release (plan R5 Task 3: clicking controls stays the action).
async function click(win, match) {
  const point = await win.webContents.executeJavaScript(
    `(() => {
      const el = [...document.querySelectorAll('button, [role="button"], [data-element]')].find(
        (b) => !b.disabled && (${match})(b),
      );
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`,
  );
  assert.ok(point, "no enabled control matched " + match);
  // Chromium event names (mouseMove/mouseDown/mouseUp); a short gap between
  // press and release lets the renderer synthesise the click.
  win.webContents.sendInputEvent({ type: "mouseMove", x: point.x, y: point.y });
  win.webContents.sendInputEvent({
    type: "mouseDown",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await delay(50);
  win.webContents.sendInputEvent({
    type: "mouseUp",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await delay(50);
}
// SVG elements need matches() and textContent; the card group carries
// data-element.
async function svgClick(win, match) {
  const point = await win.webContents.executeJavaScript(
    `(() => {
      const el = [...document.querySelectorAll('svg g[role="button"], svg g[data-element]')].find(
        (b) => (${match})(b),
      );
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`,
  );
  assert.ok(point, "no enabled svg control matched " + match);
  win.webContents.sendInputEvent({ type: "mouseMove", x: point.x, y: point.y });
  win.webContents.sendInputEvent({
    type: "mouseDown",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await delay(50);
  win.webContents.sendInputEvent({
    type: "mouseUp",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await delay(50);
}

const clickFile = (win) => click(win, `(b) => b.textContent.trim() === 'File'`);
// File > Open Recent trigger: role + aria-haspopup plus the visible first
// span's exact text — the aria-hidden chevron span no longer pollutes the
// match, and no background control carries this role/label combination.
const clickOpenRecent = (win) =>
  click(
    win,
    `(b) => b.getAttribute('role') === 'menuitem' && b.hasAttribute('aria-haspopup') && [...b.querySelectorAll('span')].find((s) => !s.hasAttribute('aria-hidden'))?.textContent.trim() === 'Open Recent'`,
  );
// Double-click on a placed card: the drill badge is gone in the new
// interaction model — a double-click on the [data-element] card group
// itself creates and opens the scoped child diagram.
const clickDrill = async (win, id) => {
  const point = await win.webContents.executeJavaScript(
    `(() => {
      const el = [...document.querySelectorAll('svg g[data-element]')].find(
        (b) => b.dataset.element === '${id}',
      );
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect();
      // Prefer a painted-body probe (never the name text, whose ordinary
      // click opens the inline editor) inside the card's own subtree.
      const probes = [
        [0.5, 0.5],
        [0.75, 0.5],
        [0.25, 0.5],
        [0.5, 0.75],
        [0.5, 0.25],
      ];
      for (const [fx, fy] of probes) {
        const x = Math.round(r.left + r.width * fx);
        const y = Math.round(r.top + r.height * fy);
        const hit = document.elementFromPoint(x, y);
        if (
          hit &&
          /^(rect|path|circle|ellipse|polygon|line)$/.test(hit.tagName.toLowerCase()) &&
          el.contains(hit)
        ) {
          return { x, y };
        }
      }
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`,
  );
  assert.ok(point, "no svg card matched " + id);
  // Two press/release pairs with an incrementing clickCount at the same
  // point: Chromium synthesises the dblclick the card group listens for.
  for (const clickCount of [1, 2]) {
    win.webContents.sendInputEvent({ type: "mouseMove", x: point.x, y: point.y });
    win.webContents.sendInputEvent({
      type: "mouseDown",
      x: point.x,
      y: point.y,
      button: "left",
      clickCount,
    });
    await delay(20);
    win.webContents.sendInputEvent({
      type: "mouseUp",
      x: point.x,
      y: point.y,
      button: "left",
      clickCount,
    });
    await delay(50);
  }
};

async function exercise(window) {
  const run = (code) => window.webContents.executeJavaScript(code);
  const read = () => run("window.archie.read()");
  // Real-control journeys: every command below is a real click on the
  // rendered File menu, canvas or header; native pickers are stubbed at the
  // dialog layer only.
  const clickMenuItem = (label) =>
    click(
      window,
      `(b) => b.closest('[role="menu"]') && b.textContent.trim() === ${JSON.stringify(label)}`,
    );
  const openViaMenu = async (dest) => {
    openDestinations.push(dest);
    await clickFile(window);
    await clickMenuItem("Open…");
  };
  const saveAsViaMenu = async (dest) => {
    destinations.push(dest);
    await clickFile(window);
    await clickMenuItem("Save As…");
  };
  const openFromRecent = (name) =>
    click(
      window,
      `(b) => (b.getAttribute('data-kind') === 'open') && (b.getAttribute('aria-label') || '').startsWith('Open ${name} from ')`,
    );
  const removeRecent = () =>
    click(
      window,
      `(b) => (b.getAttribute('data-kind') === 'remove') && (b.getAttribute('data-path') || '').endsWith('Model A.yaml')`,
    );
  // The store status region announces removal outcomes (ContextEditor's
  // sr-only role="status"), including the failure's "kept" suffix.
  const statusText = () =>
    run(
      `(() => {
        const spans = [...document.querySelectorAll('span[role="status"]')];
        return spans.length ? spans[spans.length - 1].textContent : '';
      })()`,
    );
  // Type into a form field the way a user does: the native value setter plus
  // an input event, so the React-controlled field sees a genuine change.
  const setField = (labelText, value) =>
    run(
      `(() => {
        const input = [...document.querySelectorAll('label input')]
          .find((i) => i.closest('label')?.textContent.includes(${JSON.stringify(labelText)}));
        if (!input) return false;
        const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        set.call(input, ${JSON.stringify(value)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`,
    );
  const createViaModal = async (name) => {
    await clickFile(window);
    await clickMenuItem("New Model");
    await waitFor(
      `(() => {
        const dlg = document.querySelector('dialog[aria-label="Create model"]');
        return !!dlg && [...dlg.querySelectorAll('label input')].some(
          (i) => i.closest('label')?.textContent.includes('Model name'),
        );
      })()`,
      "the Create model dialog or its Model name field never opened",
    );
    assert.ok(await setField("Model name", name), "no Model name field in the modal");
    await click(window, `(b) => b.textContent.trim() === 'Create'`);
  };
  // Select the SVG card and use the same inline editor as the canvas's F2 shortcut.
  const renameViaCanvas = async () => {
    await svgClick(window, `(b) => b.dataset.element === 'system-a'`);
    await waitFor(
      `document.querySelector('[data-element="system-a"]')?.getAttribute("aria-pressed") === "true"`,
      "the canvas shape was not selected",
    );
    await run(`document.querySelector('[data-element="system-a"]').focus()`);
    window.webContents.sendInputEvent({ type: "keyDown", keyCode: "F2" });
    window.webContents.sendInputEvent({ type: "keyUp", keyCode: "F2" });
    await waitFor(
      `document.activeElement?.getAttribute("aria-label") === "Edit shape name"`,
      "the inline shape name editor never focused",
    );
    window.webContents.insertText("Renamed System A");
    await waitFor(
      'document.activeElement?.value === "Renamed System A"',
      "the keystrokes never reached the inline editor",
    );
    window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Enter" });
    window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Enter" });
    await waitFor(
      "(window.archie.read()).then((v) => v.model.elements.some((e) => e.name === 'Renamed System A'))",
      "the canvas rename never applied",
    );
  };
  async function waitFor(code, message) {
    const deadline = Date.now() + 8000;
    do {
      if (await run(code)) return;
      await delay(25);
    } while (Date.now() < deadline);
    throw Error("timed out: " + message);
  }
  const settled = () =>
    waitFor(
      "(window.archie.read()).then((v) => !v.dirty && v.phase === 'ready')",
      "the model never settled clean",
    );

  if (scenario === "cold-save" || scenario === "forget-open") {
    // R5 Task 3 setup: the first native process opens the real drawing through
    // the normal file flow (File → Open… with the native picker), leaving
    // durable history.
    await openViaMenu(target);
    await waitFor("(window.archie.read()).then((v) => v.model !== null)", "the model never opened");
    assert.equal((await read()).model.name, "Model A");
    result.opened = true;
    if (scenario === "cold-save") {
      await waitFor(
        "(window.archie.library.list()).then((l) => l.length === 1)",
        "history never became durable",
      );
      quit();
      return;
    }
    // forget-open: remove the active entry through the rendered menu, then
    // rename on the canvas and let the original file autosave.
    await waitFor(
      "(window.archie.library.list()).then((l) => l.length === 1)",
      "the library never remembered the opened model",
    );
    await clickFile(window);
    await clickOpenRecent(window);
    await removeRecent();
    await waitFor(
      "(window.archie.library.list()).then((l) => l.length === 0)",
      "the removal never reached the store",
    );
    result.afterRemove = await run("window.archie.library.list()");
    await clickFile(window); // close the menu again
    await renameViaCanvas();
    await settled();
    // Wait past the autosave debounce so a re-remembering bug would fire.
    await delay(2 * 1000);
    result.afterAutosave = await run("window.archie.library.list()");
    quit();
    return;
  }

  if (scenario === "cold-reopen" || scenario === "forget-cold") {
    // R5 review focus 03: a second offline process on the same profile with no
    // model path. The unconditional path-open prelude is skipped; the start
    // screen must show no active drawing.
    const initial = await read();
    result.initial = { model: initial.model === null, path: initial.path, dirty: initial.dirty };
    await shot(scenario + "-launch");
    if (scenario === "cold-reopen") {
      await clickFile(window);
      await shot(scenario + "-menu");
      await clickOpenRecent(window);
      await shot(scenario + "-recent");
      result.listed = (await run("window.archie.library.list()")).map((e) => e.name);
      // Select the visible intended entry with a real click.
      await openFromRecent("Model A");
    } else {
      // forget-cold: before opening any file, the removed drawing is absent in
      // the real menu; then the real Open… command selects it again.
      await clickFile(window);
      await clickOpenRecent(window);
      result.emptyItem = await run(
        `(() => {
          const el = [...document.querySelectorAll('[role="menu"][aria-label="Open Recent"] button')]
            .find((b) => b.disabled);
          return el ? el.textContent.trim() : null;
        })()`,
      );
      await shot(scenario + "-empty");
      openDestinations.push(target);
      await clickMenuItem("Open…");
    }
    await waitFor("(window.archie.read()).then((v) => v.model !== null)", "the model never opened");
    const v = await read();
    result.name = v.model.name;
    result.path = v.path;
    result.placement = v.model.diagrams
      .find((d) => d.id === "context")
      .placements.find((p) => p.element === "system-a");
    // Drill into System A on the canvas and assert the saved child. The heading
    // follows the element name (archie #8 rename-follows): cold-reopen never
    // renames, so the authored title stands; forget-cold's process 1 renamed the
    // system, so the owned child view's title is "Renamed System A containers".
    const expectedHeading =
      scenario === "forget-cold" ? "Renamed System A" : "System A applications";
    await clickDrill(window, "system-a");
    await waitFor(
      `(() => {
        const h = [...document.querySelectorAll('svg.drawing[aria-label]')].some((el) => el.getAttribute('aria-label').includes(${JSON.stringify(expectedHeading)}));
        return h && !!document.querySelector('[data-element="app-a"]');
      })()`,
      "the drill never revealed Application A",
    );
    const drilled = await read();
    const scoped = drilled.model.diagrams.find((d) => d.kind === "container" && d.scope?.element);
    result.drilled = {
      owner: drilled.model.elements.find((e) => e.id === scoped?.scope?.element)?.name ?? null,
      reveals: scoped
        ? scoped.placements.map((p) => drilled.model.elements.find((e) => e.id === p.element)?.name)
        : [],
    };
    await shot(scenario + "-child");
    quit();
    return;
  }

  // Every remaining scenario starts from the start screen and opens the real
  // drawing through File → Open… with the native picker.
  await openViaMenu(target);
  await waitFor("(window.archie.read()).then((v) => v.model !== null)", "the model never opened");
  assert.equal((await read()).model.name, "Model A");

  if (scenario === "autosave") {
    // feature :15 — rename on the canvas, autosave lands at the original path.
    await renameViaCanvas();
    assert.equal((await read()).dirty, true);
    await settled();
    const v = await read();
    result.dirty = v.dirty;
    result.phase = v.phase;
  } else if (scenario === "saveas" || scenario === "independent" || scenario === "pair") {
    // feature :25 / :31 — Save As to a second path through the real menu; the
    // copy is independent.
    await saveAsViaMenu(copy);
    await waitFor(
      `(window.archie.read()).then((v) => v.path !== null && v.path.endsWith('Model A Copy.yaml'))`,
      "the Save As never bound the copy",
    );
    assert.equal((await read()).path.endsWith("Model A Copy.yaml"), true);
    if (scenario === "pair") {
      // Review deliverable: an actual original/copy pair with the same model
      // name and readable distinguishing paths — captured with the recent
      // menu open so both rows are visible. Wait for the rows to render
      // before the shot, never a "Loading…" placeholder.
      await shot("pair-saved");
      await clickFile(window);
      await clickOpenRecent(window);
      await waitFor(
        `(() => {
          const rows = [...document.querySelectorAll('[role="menu"][aria-label="Open Recent"] [data-kind="open"]')];
          return rows.length === 2;
        })()`,
        "the pair rows never rendered",
      );
      result.listed = (await run("window.archie.library.list()")).map((e) => ({
        name: e.name,
        path: e.path,
      }));
      await shot("pair-recent");
      await clickFile(window);
      quit();
      return;
    }
    if (scenario === "saveas") {
      // Review addition: an occupied destination is reported, the binding and
      // the original bytes survive, and an explicit retry elsewhere succeeds.
      await saveAsViaMenu(copy);
      await waitFor(
        `(document.querySelector('.file-alert [role="alert"]')?.textContent || '').includes('already exists')`,
        "the occupied destination was not reported",
      );
      result.occupied = {
        message: await run(`document.querySelector('.file-alert [role="alert"]').textContent`),
        path: (await read()).path,
      };
      assert.ok(result.occupied.path.endsWith("Model A Copy.yaml"));
      // Explicit recovery: dismiss the occupied-destination dialog through a
      // real control first — click "Return to drawing" when it is offered,
      // otherwise Escape — so the retry never force-clicks the background.
      const hasReturn = await run(
        `[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Return to drawing' && !b.disabled)`,
      );
      if (hasReturn) {
        await click(window, `(b) => b.textContent.trim() === 'Return to drawing'`);
      } else {
        window.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
        window.webContents.sendInputEvent({ type: "keyUp", keyCode: "Escape" });
      }
      await waitFor(
        `!document.querySelector('[role="alertdialog"]')`,
        "the occupied-destination dialog was never dismissed",
      );
      // Explicit recovery: Save As to a fresh path binds again.
      const fresh = join(folder, "Model A Fresh.yaml");
      await saveAsViaMenu(fresh);
      await waitFor(
        `(window.archie.read()).then((v) => v.path !== null && v.path.endsWith('Model A Fresh.yaml'))`,
        "the retry never bound the fresh path",
      );
      result.recovered = (await read()).path;
    }
    if (scenario === "independent") {
      await renameViaCanvas();
      await settled();
    }
  } else if (scenario === "storefaults") {
    // Review addition: real store read and remove failures against the actual
    // library.json — the menu reports the failure, keeps the rows and recovers
    // once the store is readable/writable again.
    await waitFor(
      "(window.archie.library.list()).then((l) => l.length === 1)",
      "the library never remembered the opened model",
    );
    // Read failure: the store file is unreadable.
    chmodSync(libraryFile, 0o000);
    await clickFile(window);
    await clickOpenRecent(window);
    await waitFor(
      `(document.querySelector('[role="menu"][aria-label="Open Recent"] [role="alert"]')?.textContent || '').includes("Couldn't load recent drawings")`,
      "the read failure was never reported",
    );
    result.readFault = await run(
      `document.querySelector('[role="menu"][aria-label="Open Recent"] [role="alert"]').textContent`,
    );
    chmodSync(libraryFile, 0o644);
    await click(window, `(b) => b.closest('[role="menu"]') && b.textContent.trim() === 'Retry'`);
    await waitFor(
      `(() => {
        const rows = [...document.querySelectorAll('[role="menu"][aria-label="Open Recent"] [data-kind="open"]')];
        return rows.length === 1;
      })()`,
      "the retry never recovered the rows",
    );
    result.recovered = (await run("window.archie.library.list()")).map((e) => e.name);
    // Remove failure: the store file is unreadable, so forget rejects.
    chmodSync(libraryFile, 0o000);
    await removeRecent();
    await waitFor(
      `(document.querySelector('span.sr-only')?.textContent || '').includes('the entry was kept')`,
      "the remove failure was never reported",
    );
    result.removeFault = await run(`document.querySelector('span.sr-only').textContent`);
    // The row survives the failure and the file is untouched.
    await waitFor(
      `(() => {
        const rows = [...document.querySelectorAll('[role="menu"][aria-label="Open Recent"] [data-kind="remove"]')];
        return rows.length === 1;
      })()`,
      "the failed removal lost the row",
    );
    // Recovery: the store is writable again and the removal completes.
    chmodSync(libraryFile, 0o644);
    await removeRecent();
    await waitFor(
      `(document.querySelector('span.sr-only')?.textContent || '').includes('Removed Model A from Open Recent')`,
      "the retried removal never succeeded",
    );
    result.afterRemove = await run("window.archie.library.list()");
    assert.deepEqual(result.afterRemove, []);
  } else if (scenario === "forget") {
    // feature :36 — the library remembers the opened model; forget drops the
    // entry only, the file stays. G1 regression re-check: a further autosave
    // of the still-bound model must not re-remember the removed path.
    await waitFor(
      "(window.archie.library.list()).then((l) => l.length === 1)",
      "the library never remembered the opened model",
    );
    result.before = await run("window.archie.library.list()");
    // Forget the stored (canonicalised) path through the real menu: the store
    // dedupes on realpath'd keys.
    const stored = result.before[0].path;
    assert.ok(stored.endsWith("Model A.yaml"));
    await clickFile(window);
    await clickOpenRecent(window);
    await removeRecent();
    await waitFor(
      "(window.archie.library.list()).then((l) => l.length === 0)",
      "the removal never reached the store",
    );
    result.after = await run("window.archie.library.list()");
    await clickFile(window); // close the menu again
    await renameViaCanvas();
    await settled();
    // Wait past the autosave debounce so a re-remembering bug would fire.
    await delay(2 * 1000);
    result.afterAutosave = await run("window.archie.library.list()");
  } else if (scenario === "reopen") {
    // feature :42 — leave a clean model behind, then reopen Model A from the
    // library through the real menu. A fresh model is dirty by design, so it
    // is saved through File → Save As… first: the plan keeps every model
    // clean before the reopen cycle so session.open never routes through the
    // dirty-transition decision prompt.
    await createViaModal("Blank");
    await waitFor(
      "(window.archie.read()).then((v) => v.model !== null && v.model.name === 'Blank')",
      "the blank model never opened",
    );
    await saveAsViaMenu(join(folder, "Blank.yaml"));
    await waitFor(
      "(window.archie.read()).then((v) => !v.dirty && v.phase === 'ready')",
      "the blank model never settled clean",
    );
    result.listed = await run("window.archie.library.list()");
    await clickFile(window);
    await clickOpenRecent(window);
    await openFromRecent("Model A");
    await waitFor(
      "(window.archie.read()).then((v) => v.model !== null && v.model.name === 'Model A')",
      "the reopen from Open Recent never completed",
    );
    const v = await read();
    result.name = v.model.name;
    // G6: drill-through evidence — the reopened model keeps System A's scoped
    // view with the saved Application A placed on it.
    const scoped = v.model.diagrams.find((d) => d.kind === "container" && d.scope?.element);
    result.drilled = {
      owner: v.model.elements.find((e) => e.id === scoped?.scope?.element)?.name ?? null,
      reveals: scoped
        ? scoped.placements.map((p) => v.model.elements.find((e) => e.id === p.element)?.name)
        : [],
    };
  } else {
    throw Error("unknown scenario " + scenario);
  }
  quit();
}

// Exercise the shipped entry and its actual lifecycle in a private, hidden process.
app.once("browser-window-created", (_event, window) => {
  window.show = () => {};
  window.webContents.once("did-finish-load", () => {
    setImmediate(() => exercise(window).catch(fail));
  });
});
require("../../apps/desktop/dist/main.cjs");
