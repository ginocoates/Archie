import type { DeletionPreview } from "@archie/editor/deletion-review";
import type { EditorPort, LibraryEntry, View } from "@archie/editor/authority";
export function desktopPort(
  invoke: (name: string, ...args: unknown[]) => Promise<unknown>,
  watch: (listener: (v: View) => void) => () => void,
): EditorPort {
  const action = async (name: string, ...args: unknown[]) => {
    await invoke("archie:" + name, ...args);
  };
  return {
    read: async () => (await invoke("archie:read")) as View,
    subscribe: watch,
    exportDiagram: async (request) => (await invoke("archie:export:diagram", request)) === true,
    create: (name, _previous, theme) =>
      theme ? action("create", name, theme) : action("create", name),
    edit: (stamp, intent) => action("edit", stamp, intent),
    undo: () => action("undo"),
    redo: () => action("redo"),
    deletion: {
      activate: (session, diagram) => action("deletion:activate", session, diagram),
      preview: (stamp, diagram, element) =>
        invoke("archie:deletion:preview", stamp, diagram, element) as Promise<DeletionPreview>,
      cancel: (token) => action("deletion:cancel", token),
      confirm: (token) => action("deletion:confirm", token),
    },
    localAgent: {
      activate: async (session, diagram, proof) =>
        (await invoke("archie:agent:activate", session, diagram, proof)) as number | null,
      navigating: (session, drawing) => action("agent:navigating", session, drawing),
      claimRoute: async (route) => (await invoke("archie:agent:claim-route", route)) === true,
      commitRoute: async (route) =>
        (await invoke("archie:agent:commit-route", route)) as Awaited<
          ReturnType<NonNullable<EditorPort["localAgent"]>["commitRoute"]>
        >,
      painted: (frame) => action("agent:painted", frame),
      geometry: (frame, labels) => action("agent:geometry", frame, labels),
      control: (id, choice) => action("agent:control", id, choice),
      disconnect: (id) => action("agent:disconnect", id),
    },
    files: {
      open: () => action("open"),
      save: (another) => action("save", another === true),
      check: () => action("check"),
      retrySave: () => action("retry-save"),
      loadDisk: () => action("load-disk"),
    },
    library: {
      list: () => invoke("archie:library:list") as Promise<LibraryEntry[]>,
      forget: (path) => invoke("archie:library:forget", path) as Promise<LibraryEntry[]>,
      open: (path) => invoke("archie:library:open", path) as Promise<boolean>,
    },
  };
}
