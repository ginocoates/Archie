import { app, BrowserWindow, dialog, ipcMain, Menu } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { handleWindowsInstall } from "./windows-install";
import { desktopCommands } from "./commands";
import { diagramExportWriter } from "./diagram-export";
import { exportFormats } from "@archie/editor/export-contract";
import { DesktopSession } from "./session";
import { watchBoundFile } from "./watch-file";
import { createLibraryStore } from "./library";
import { launchPath } from "./launch";
import { AgentAccess } from "./agent/access";
import { screenshotRenderer } from "./agent/screenshot";
import { runAgentBridge, serveAgent } from "./agent/transport";
import type { View } from "@archie/editor/authority";
let win: BrowserWindow | null = null;
let session: DesktopSession;
const file = join(__dirname, "index.html");
const pending: string[] = [];
let ready = false;
const filters = [{ name: "Archie YAML model", extensions: ["yaml", "yml", "archie"] }];
async function openPath(p: string) {
  if (!ready) {
    pending.push(p);
    return;
  }
  try {
    await session.open(p);
  } catch (e) {
    dialog.showErrorBox("Could not open model", String(e));
  }
  win?.show();
  win?.focus();
}
const bridgeMode = process.argv.includes("--archie-mcp");
const profile = () => app.commandLine.getSwitchValue("user-data-dir") || app.getPath("userData");
if (!bridgeMode)
  app.on("open-file", (event, path) => {
    event.preventDefault();
    void openPath(path);
  });
if (bridgeMode) {
  void app.whenReady().then(async () => {
    app.dock?.hide();
    app.exit(await runAgentBridge(profile()));
  });
} else if (
  handleWindowsInstall(process.argv, process.execPath) ||
  !app.requestSingleInstanceLock()
) {
  app.quit();
} else {
  // The guarded native close owns quit, including release of the local
  // endpoint. Electron's default last-window quit would bypass that cleanup.
  app.on("window-all-closed", () => {});
  app.on("second-instance", (_e, argv, cwd) => {
    const p = launchPath(argv, cwd);
    if (p) void openPath(p);
    else {
      win?.show();
      win?.focus();
    }
  });
  const initial = launchPath(process.argv, process.cwd());
  if (initial) pending.push(initial);
  app
    .whenReady()
    .then(async () => {
      win = new BrowserWindow({
        width: 1230,
        height: 820,
        minWidth: 340,
        minHeight: 420,
        show: false,
        backgroundColor: "#fbfaf5",
        webPreferences: {
          preload: join(__dirname, "preload.cjs"),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
        },
      });
      const window = win;
      const library = createLibraryStore(join(app.getPath("userData"), "library.json"));
      const locks = join(app.getPath("appData"), "Archie local files", "publication-locks");
      let agents: AgentAccess | undefined;
      const notify = (view: View) => {
        if (!window.isDestroyed())
          window.webContents.send("archie:changed", {
            ...view,
            localAgents: agents?.connections(view),
            agentRoute: agents?.route(),
          });
      };
      session = new DesktopSession({
        locks,
        watchBound: watchBoundFile,
        library,
        chooseOpen: async () => {
          const r = await dialog.showOpenDialog(window, {
            title: "Open local model",
            properties: ["openFile"],
            filters,
          });
          return r.canceled ? null : (r.filePaths[0] ?? null);
        },
        chooseSave: async (name) => {
          const safe = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, "-").slice(0, 80) || "Model";
          const r = await dialog.showSaveDialog(window, {
            title: "Save Archie model",
            defaultPath: safe + ".archie.yaml",
            filters,
          });
          return r.canceled ? null : (r.filePath ?? null);
        },
        discardForReload: async (name) => {
          const result = await dialog.showMessageBox(window, {
            type: "question",
            message: "Discard unsaved changes to " + name + " and load the disk version?",
            buttons: ["Return to drawing", "Discard and load"],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          return result.response === 1;
        },
        decision: async (name, allowSave) => {
          const actions = allowSave
            ? (["return", "save", "discard"] as const)
            : (["return", "discard"] as const);
          const r = await dialog.showMessageBox(window, {
            type: "question",
            message: allowSave
              ? "Save changes to " + name + "?"
              : "The file changed on disk. Discard unsaved changes to " + name + "?",
            buttons: allowSave
              ? ["Return to drawing", "Save", "Discard"]
              : ["Return to drawing", "Discard"],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          return actions[r.response] ?? "return";
        },
        openingChanged: (active) => agents?.openingChanged(active),
        updated: (view) => {
          agents?.observe(view);
          notify(view);
        },
      });
      agents = new AgentAccess({
        read: () => session.read(),
        renderScreenshot: screenshotRenderer(window.webContents),
        initialModel: (name, current) => session.createInitialFromAgent(name, current),
        edit: (stamp, intent) => session.edit(stamp, intent),
        editBatch: (stamp, label, plan) => session.editAgentBatch(stamp, label, plan),
        deletion: {
          preview: (actor, stamp, diagram, element) => {
            session.activateDeletionScope(actor, stamp.session, diagram);
            return session.previewDeletion(actor, stamp, diagram, element);
          },
          confirm: (actor, token) => session.confirmDeletion(actor, token),
          release: (actor) => session.releaseDeletionScope(actor),
        },
        changed: () => notify(session.read()),
        approve: async ({ client, model, signal }) => {
          if (!ready || window.isDestroyed()) return false;
          const decision = await dialog.showMessageBox(window, {
            type: "question",
            message: model
              ? "Connect a local agent to " + model + "?"
              : "Let a local agent create a model?",
            detail:
              "Client: " +
              client +
              " (unverified)\n" +
              (model
                ? "It can read and edit this model, including confirming a reviewed deletion."
                : "It can create one model and edit it, including confirming a reviewed deletion. You choose where to save it.") +
              "\n\nThe first connected agent can switch drawings. Choose Take over to pause its navigation.",
            buttons: ["Don’t connect", "Connect"],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
            signal,
          });
          return decision.response === 1;
        },
      });
      const stopAgent = await serveAgent(profile(), agents).catch(() => {
        console.warn("Archie could not make its local agent connection available.");
        return undefined;
      });
      const saveExport = diagramExportWriter({
        locks,
        active: () => !window.isDestroyed(),
        choose: async ({ name, format }) => {
          const result = await dialog.showSaveDialog(window, {
            title: "Save diagram export",
            defaultPath: name,
            filters: [{ name: exportFormats[format].label, extensions: [format] }],
            properties: format === "pdf" ? ["showOverwriteConfirmation"] : undefined,
          });
          return result.canceled ? null : (result.filePath ?? null);
        },
      });
      for (const [channel, command] of Object.entries(
        desktopCommands(session, library, saveExport, agents),
      )) {
        ipcMain.handle(channel, (event, ...args: unknown[]) => {
          const frame = event.senderFrame;
          if (
            event.sender !== window.webContents ||
            !frame ||
            frame !== window.webContents.mainFrame ||
            frame.url !== pathToFileURL(file).href
          )
            throw Error("Unexpected editor frame.");
          return (command as (...args: unknown[]) => unknown)(...args);
        });
      }
      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      window.webContents.on("will-navigate", (e) => e.preventDefault());
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
          { role: "editMenu" },
          {
            role: "viewMenu",
            submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }],
          },
        ]),
      );
      let checkingClose = false;
      const requestClose = (event: Electron.Event) => {
        event.preventDefault();
        if (checkingClose) return;
        checkingClose = true;
        // Finish the cancelled native event before resolving the drawing's fate.
        setImmediate(() => {
          void session
            .close(() => window.destroy())
            .catch((error) => dialog.showErrorBox("Could not close model", String(error)))
            .finally(() => {
              checkingClose = false;
            });
        });
      };
      app.on("before-quit", requestClose);
      window.on("close", requestClose);
      window.once("closed", () => {
        agents?.close();
        session.dispose();
        app.off("before-quit", requestClose);
        win = null;
        if (stopAgent) void stopAgent().finally(() => app.quit());
        else setImmediate(() => app.quit());
      });
      await window.loadFile(file);
      ready = true;
      for (const p of pending.splice(0)) await openPath(p);
      window.show();
    })
    .catch((e) => {
      dialog.showErrorBox("Archie could not start", String(e));
      app.quit();
    });
}
