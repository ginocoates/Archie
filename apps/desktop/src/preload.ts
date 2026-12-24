import { contextBridge, ipcRenderer } from "electron";
import { desktopPort } from "./bridge";
const port = desktopPort(
  (name, ...args) => ipcRenderer.invoke(name, ...args),
  (listener) => {
    const handler = (_: unknown, v: Parameters<typeof listener>[0]) => listener(v);
    ipcRenderer.on("archie:changed", handler);
    return () => {
      ipcRenderer.removeListener("archie:changed", handler);
    };
  },
);
contextBridge.exposeInMainWorld("archie", port);
