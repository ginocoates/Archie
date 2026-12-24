import type { EditorPort, LocalAgentFrame } from "../authority";
import { preferredTheme, resolvedTheme } from "../themes";
import { diagramScreenshot } from "./encode";

export async function screenshotForFrame(
  port: Pick<EditorPort, "read">,
  { session, revision, diagramId }: LocalAgentFrame,
) {
  const view = await port.read();
  const diagram = view.model?.diagrams.find(({ id }) => id === diagramId);
  if (
    view.switching ||
    view.session !== session ||
    view.revision !== revision ||
    !view.model ||
    !diagram
  )
    throw Error("The drawing changed before the screenshot. Inspect it again.");
  return diagramScreenshot({
    model: view.model,
    diagram,
    revision,
    theme: resolvedTheme(view.model.theme, preferredTheme()),
  });
}
