const { app, dialog, Menu } = require("electron");
const assert = require("node:assert/strict");
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const [folder, scenario] = process.argv.slice(-2);
const target = join(folder, "Quit Ω.archie.yaml");
const occupied = join(folder, "occupied.yaml");
const decisions = [];
const destinations = [];
let prompted = 0;
let finalQuit = false;
let returnedToWelcome = false;
let closed = false;

app.setPath("userData", folder);
if (process.platform === "darwin") app.setActivationPolicy("prohibited");

dialog.showMessageBox = async (_window, options) => {
  assert.deepEqual(options.buttons, ["Return to drawing", "Save", "Discard"]);
  assert.equal(options.message, "Save changes to Quit probe?");
  assert.ok(decisions.length, "unexpected quit decision");
  prompted++;
  return { response: decisions.shift() };
};
dialog.showSaveDialog = async () => {
  assert.ok(destinations.length, "unexpected Save picker");
  const filePath = destinations.shift();
  return { canceled: filePath === null, filePath };
};
dialog.showErrorBox = (title, message) => fail(Error(title + ": " + message));

function quit() {
  if (process.platform === "darwin") {
    Menu.sendActionToFirstResponder("terminate:");
  } else {
    app.quit();
  }
}

function fail(error) {
  console.error(error);
  app.exit(1);
}

app.on("will-quit", () => {
  writeFileSync(
    join(folder, "quit.json"),
    JSON.stringify({ finalQuit, closed, returnedToWelcome, prompted, decisions, destinations }),
  );
});

async function exercise(window) {
  const run = (code) => window.webContents.executeJavaScript(code);
  const read = () => run("window.archie.read()");
  const edit = (id) =>
    run(`(async () => {
    const port = window.archie;
    await port.edit(await port.read(), {
      type: 'addElement', diagramId: 'context', focal: false,
      element: { id: ${JSON.stringify(id)}, name: 'Person', kind: 'person', responsibility: 'Tests quit' },
      position: { x: 125, y: 275 }
    });
  })()`);
  await run("window.archie.create('Quit probe')");
  await edit("before-quit");
  if (scenario === "clean" || scenario === "interrupted") {
    destinations.push(target);
    await run("window.archie.files.save()");
    assert.equal((await read()).dirty, false);
  } else if (scenario === "discard" || scenario === "window-close") {
    decisions.push(2);
  } else {
    if (scenario !== "save") {
      decisions.push(scenario === "return" ? 0 : 1);
      if (scenario === "cancel") destinations.push(null);
      if (scenario === "failed") destinations.push(occupied);
      quit();
      const deadline = Date.now() + 4000;
      let view;
      do {
        view = await read();
        if (prompted === 1 && !view.switching) break;
        await delay(10);
      } while (Date.now() < deadline);
      assert.equal(prompted, 1);
      assert.equal(view.switching, false);
      assert.equal(view.dirty, true);
      assert.deepEqual(
        view.model.elements.map((e) => e.id),
        ["before-quit"],
      );
      if (scenario === "failed") assert.equal(view.problem, "save");
      await edit("after-return");
    }
    decisions.push(1);
    destinations.push(target);
  }
  if (scenario === "interrupted") {
    // Model Cocoa declining a nested quit while the first window-close event unwinds.
    // If that leaves a live editor, run QA's second quit with genuinely new dirty work.
    window.once("close", () => {
      app.once("before-quit", (event) => {
        if (window.isDestroyed()) return;
        event.preventDefault();
        setImmediate(async () => {
          try {
            await run("window.archie.create('Quit probe')");
            await edit("unsaved-after-first-quit");
            assert.equal((await read()).dirty, true);
            finalQuit = false;
            decisions.push(0);
            console.error(
              "First quit left the editor alive; testing a second quit with unsaved work",
            );
            quit();
          } catch (error) {
            fail(error);
          }
        });
      });
    });
  }
  finalQuit = true;
  if (scenario === "window-close") window.close();
  else quit();
  setTimeout(async () => {
    try {
      const view = await read();
      fail(Error("Quit left the process alive with " + (view.model?.name ?? "Welcome")));
    } catch (error) {
      fail(error);
    }
  }, 3000).unref();
}

// Exercise the shipped entry and its actual lifecycle in a private, hidden Electron process.
app.once("browser-window-created", (_event, window) => {
  window.show = () => {};
  window.once("closed", () => {
    closed = true;
  });
  const send = window.webContents.send.bind(window.webContents);
  window.webContents.send = (channel, ...args) => {
    if (finalQuit && channel === "archie:changed" && args[0].model === null)
      returnedToWelcome = true;
    return send(channel, ...args);
  };
  window.webContents.once("did-finish-load", () => {
    setImmediate(() => exercise(window).catch(fail));
  });
});
require("../../apps/desktop/dist/main.cjs");
