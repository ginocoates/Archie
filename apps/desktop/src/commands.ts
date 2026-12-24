import type { ExportRequest } from "@archie/editor/export-contract";
import { suppliedTheme } from "@archie/model/schema";
import type {
  EditIntent,
  LocalAgentFrame,
  LocalAgentRoute,
  LocalAgentRouteProof,
  Stamp,
} from "@archie/editor/authority";
import type { DesktopSession } from "./session";
import type { LibraryStore } from "./library";
import type { AgentAccess } from "./agent/access";
export function desktopCommands(
  session: DesktopSession,
  library: LibraryStore,
  saveExport?: (request: ExportRequest) => Promise<boolean>,
  agents?: AgentAccess,
) {
  // main.ts only exposes these handlers to the verified app main frame.
  const actor = "desktop-canvas";
  return {
    "archie:read": () =>
      agents
        ? { ...session.read(), localAgents: agents.connections(), agentRoute: agents.route() }
        : session.read(),
    ...(agents
      ? {
          "archie:agent:activate": (
            sessionId: string,
            diagramId: string,
            proof?: LocalAgentRouteProof,
          ) => {
            if (
              proof &&
              (typeof proof.token !== "string" || !Number.isSafeInteger(proof.generation))
            )
              return null;
            return typeof sessionId === "string" && typeof diagramId === "string"
              ? agents.activate(sessionId, diagramId, proof)
              : null;
          },
          "archie:agent:navigating": (sessionId: string, drawing: string) => {
            if (typeof sessionId === "string" && typeof drawing === "string")
              agents.navigating(sessionId, drawing);
          },
          "archie:agent:claim-route": (route: LocalAgentRoute) => {
            if (
              !route ||
              [route.token, route.session, route.from, route.target].some(
                (item) => typeof item !== "string",
              )
            )
              return false;
            return agents.claim(route);
          },
          "archie:agent:commit-route": (route: LocalAgentRoute) => {
            if (
              !route ||
              [route.token, route.session, route.from, route.target].some(
                (item) => typeof item !== "string",
              )
            )
              return null;
            return agents.commitRoute(route);
          },
          "archie:agent:painted": (frame: LocalAgentFrame) => {
            if (
              frame &&
              typeof frame.session === "string" &&
              typeof frame.diagramId === "string" &&
              Number.isSafeInteger(frame.revision) &&
              Number.isSafeInteger(frame.navigationGeneration)
            )
              agents.painted(frame);
          },
          "archie:agent:geometry": (frame: unknown, labels: unknown) => {
            if (!frame || typeof frame !== "object") return;
            const stamp = frame as LocalAgentFrame;
            if (
              typeof stamp.session === "string" &&
              typeof stamp.diagramId === "string" &&
              Number.isSafeInteger(stamp.revision) &&
              Number.isSafeInteger(stamp.navigationGeneration)
            )
              agents.geometry(stamp, labels);
          },
          "archie:agent:control": (id: string, choice: "follow" | "take-over" | "resume") => {
            if (typeof id === "string" && ["follow", "take-over", "resume"].includes(choice))
              agents.control(id, choice);
          },
          "archie:agent:disconnect": (peerId: string) => {
            if (typeof peerId === "string") agents.disconnect(peerId);
          },
        }
      : {}),
    ...(saveExport ? { "archie:export:diagram": saveExport } : {}),
    "archie:edit": (s: Stamp, i: EditIntent) => session.edit(s, i),
    "archie:deletion:activate": (fileSession: string, diagram: string) =>
      session.activateDeletionScope(actor, fileSession, diagram),
    "archie:deletion:preview": (stamp: Stamp, diagram: string, element: string) =>
      session.previewDeletion(actor, stamp, diagram, element),
    "archie:deletion:cancel": (token: string) => session.cancelDeletion(actor, token),
    "archie:deletion:confirm": (token: string) => session.confirmDeletion(actor, token),
    "archie:undo": () => session.undo(),
    "archie:redo": () => session.redo(),
    "archie:create": async (name: string, theme?: unknown) => {
      if (typeof name !== "string") throw Error("Enter a model name.");
      await session.create(name, theme === undefined ? undefined : suppliedTheme.parse(theme));
    },
    "archie:open": async () => {
      await session.open();
    },
    "archie:save": async (another: boolean) => {
      await session.save(another === true);
    },
    "archie:retry-save": async () => {
      await session.save(false, true);
    },
    "archie:load-disk": async () => {
      await session.loadDisk();
    },
    "archie:check": async () => {
      await session.check();
    },
    "archie:library:list": () => library.list(),
    "archie:library:forget": async (path: string) => {
      if (typeof path !== "string") throw Error("Expected a library path.");
      return library.forget(path);
    },
    "archie:library:open": async (path: string) => {
      if (typeof path !== "string") throw Error("Expected a library path.");
      // Rejects with the path-specific failure; true means activated.
      return session.open(path, true);
    },
  };
}
