import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { modelDrawingPresentation, type Diagram, type Model } from "@archie/model/context";
import { DrawingRenderer } from "../DrawingRenderer";
import { depictionIconLicence } from "../depiction-icons";
import { includeDiagramKey, layoutDiagramKey } from "../DiagramKey";
import { diagramKeyVisible } from "../diagram-presentation";
import { includeDiagramTitle, layoutDiagramTitle } from "../DiagramTitleBlock";
import { buildScene, wrap } from "../scene";
import type { Theme } from "../themes";
import { exportLimits } from "./contract";
import { flattenSvg } from "./flatten-svg";
import { bundledFonts } from "./font";
import { drawingFontStacks } from "../drawing-presentation";
import type { Tile } from "./geometry";
import { verifySceneBudget } from "./scene-budget";

export type AcceptedModelExport = { model: Model; theme: Theme; revision: number };
export type AcceptedExport = AcceptedModelExport & { diagram: Diagram };

export type AcceptedSvg = {
  root: SVGSVGElement;
  width: number;
  height: number;
  fonts: ReturnType<typeof bundledFonts>;
  protectedText: Tile[];
  containsDepictionIcons: boolean;
};

export function acceptedSvg(
  snapshot: AcceptedExport,
  grayscale: boolean,
  embedFont = true,
  breadcrumb?: string,
): AcceptedSvg {
  const { model, diagram, theme } = snapshot;
  const scene = buildScene(model, diagram);
  const containsDepictionIcons = [...scene.cards, ...scene.ghosts].some((card) => card.icon);
  const key = diagramKeyVisible(diagram)
    ? layoutDiagramKey(diagram, scene, theme.relationshipPattern)
    : null;
  const title = layoutDiagramTitle(diagram, scene, key);
  const frame = includeDiagramTitle(
    includeDiagramKey(
      {
        left: scene.left,
        top: scene.top,
        right: scene.left + scene.width,
        bottom: scene.top + scene.height,
      },
      key,
    ),
    title,
  );
  const padding = 22;
  const width = Math.ceil(Math.max(frame.right - frame.left + padding * 2, 480));
  const trail = breadcrumb
    ? wrap(breadcrumb, Math.min(114, Math.floor((width - padding * 2) / 8)))
    : [];
  const drawingTop = padding + (trail.length ? trail.length * 18 + 8 : 0);
  const drawingHeight = Math.ceil(frame.bottom - frame.top);
  const height = drawingTop + drawingHeight + padding;
  verifySceneBudget(
    scene,
    (title ? title.title.length + title.scope.length + 2 : 0) +
      trail.length +
      (key?.renderBudget ?? 0),
  );
  const presentation = modelDrawingPresentation(model);
  const drawingFont = presentation.font;
  const fonts = bundledFonts(drawingFont === "draw");
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.position = "fixed";
  host.style.left = "-200000px";
  host.style.pointerEvents = "none";
  host.style.top = "0";
  host.style.width = width + "px";
  for (const [key, value] of Object.entries(theme.cssVars)) host.style.setProperty(key, value);
  host.style.color = theme.cssVars["--archie-ink"];
  document.body.append(host);
  const renderer = createRoot(host);
  try {
    flushSync(() =>
      renderer.render(
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          xmlns="http://www.w3.org/2000/svg"
          fontFamily={drawingFontStacks[drawingFont]}
          color={theme.cssVars["--archie-ink"]}
        >
          {containsDepictionIcons && <metadata>{depictionIconLicence}</metadata>}
          <rect width={width} height={height} fill={theme.cssVars["--archie-paper"]} />
          {trail.length > 0 && (
            <g data-export-part="breadcrumb" fill={theme.cssVars["--archie-muted"]}>
              {trail.map((line, i) => (
                <text key={i} x={padding} y={padding + 13 + 18 * i} fontSize={13}>
                  {line}
                </text>
              ))}
            </g>
          )}
          <g transform={`translate(${padding} ${drawingTop})`}>
            <DrawingRenderer
              drawing={diagram}
              scene={scene}
              frame={frame}
              relationshipPattern={theme.relationshipPattern}
              presentation={presentation}
              diagramKey={key}
              diagramTitle={title}
            />
          </g>
        </svg>,
      ),
    );
    const raw = host.firstElementChild;
    if (!(raw instanceof SVGSVGElement) || raw.querySelectorAll("*").length > exportLimits.svgNodes)
      throw Error("This drawing is too large to export.");
    const origin = raw.getBoundingClientRect();
    const protectedText = [...raw.querySelectorAll("text, [data-key-row]")].flatMap((node) => {
      const bounds = node.getBoundingClientRect();
      return bounds.width && bounds.height
        ? [
            {
              x: bounds.left - origin.left,
              y: bounds.top - origin.top,
              width: bounds.width,
              height: bounds.height,
            },
          ]
        : [];
    });
    return {
      root: flattenSvg(raw, embedFont ? fonts : [], grayscale, drawingFont),
      width,
      height,
      fonts,
      protectedText,
      containsDepictionIcons,
    };
  } finally {
    renderer.unmount();
    host.remove();
  }
}
