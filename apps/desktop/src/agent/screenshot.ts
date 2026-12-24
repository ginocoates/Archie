import type { WebContents } from "electron";
import type { LocalAgentFrame } from "@archie/editor/authority";

type DiagramImage = { png: string; width: number; height: number };
const maxPngChars = 4 * 1024 * 1024;

export function screenshotRenderer(contents: WebContents) {
  let running = false;
  return async (frame: LocalAgentFrame): Promise<DiagramImage> => {
    if (running) throw Error("Another drawing screenshot is being prepared. Try again shortly.");
    running = true;
    try {
      // Invoke only our fixed, local renderer function. Identifiers are passed
      // as JSON data, never as code. No OS window capture or file write.
      const result: unknown = await contents.executeJavaScript(
        `window.archieRenderScreenshot(${JSON.stringify(frame)})`,
      );
      if (!result || typeof result !== "object")
        throw Error("The screenshot could not be rendered.");
      const { png, width, height } = result as Partial<DiagramImage>;
      if (
        typeof png !== "string" ||
        png.length > maxPngChars ||
        !png.startsWith("iVBORw0KGgo") ||
        typeof width !== "number" ||
        !Number.isInteger(width) ||
        width < 1 ||
        width > 2048 ||
        typeof height !== "number" ||
        !Number.isInteger(height) ||
        height < 1 ||
        height > 2048
      )
        throw Error("The drawing image could not be returned within the MCP size limit.");
      return { png, width, height };
    } finally {
      running = false;
    }
  };
}
