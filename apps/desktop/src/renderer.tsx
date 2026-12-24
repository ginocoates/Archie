import { createRoot } from "react-dom/client";
import { ContextEditor } from "@archie/editor/context";
import { screenshotForFrame } from "@archie/editor/diagram-screenshot";
import type { EditorPort, LocalAgentFrame } from "@archie/editor/authority";
import "@archie/editor/style";
declare global {
  interface Window {
    archie: EditorPort;
    archieRenderScreenshot(frame: LocalAgentFrame): ReturnType<typeof screenshotForFrame>;
  }
}
window.archieRenderScreenshot = (frame) => screenshotForFrame(window.archie, frame);
createRoot(document.getElementById("root")!).render(<ContextEditor port={window.archie} />);
