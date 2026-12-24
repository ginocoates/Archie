import { depictionIconLicence } from "../depiction-icons";
import { breadcrumbTrail, modelDrawingPresentation } from "@archie/model/context";
import { drawingCaption } from "../diagram-presentation";
import { THEMES, type Theme } from "../themes";
import {
  acceptedSvg,
  type AcceptedExport,
  type AcceptedModelExport,
  type AcceptedSvg,
} from "./accepted-svg";
import {
  exportLimits,
  exportFilename,
  verifyExportRequest,
  type ExportRequest,
  type ExportSettings,
  type PdfSettings,
  type ModelPdfSettings,
} from "./contract";
import { hasExportContent } from "./content";
import {
  modelPdfPage,
  pdfPages,
  printMargin,
  rasterSize,
  rasterTiles,
  type Tile,
} from "./geometry";
import { svgNamespace } from "./flatten-svg";
import { bundledFonts, fontFamily, loadDiagramFonts } from "./font";
import { addPngCopyright } from "./png-metadata";

const serialize = (source: SVGSVGElement) => new XMLSerializer().serializeToString(source);

function svgBytes(svg: SVGSVGElement): Uint8Array {
  const bytes = new TextEncoder().encode(serialize(svg));
  if (bytes.byteLength > exportLimits.bytes)
    throw Error("The exported drawing exceeds the file size limit.");
  return bytes;
}

function boxForTile(source: SVGSVGElement, tile: Tile, scale = 1) {
  const root = source.cloneNode(true) as SVGSVGElement;
  root.setAttribute(
    "viewBox",
    [tile.x / scale, tile.y / scale, tile.width / scale, tile.height / scale].join(" "),
  );
  root.setAttribute("width", tile.width.toString());
  root.setAttribute("height", tile.height.toString());
  root.setAttribute("overflow", "hidden");
  return root;
}

async function rasterImage(svg: SVGSVGElement) {
  const img = new Image();
  // Generated SVG only: a data source works under the desktop img-src policy.
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(serialize(svg));
  await img.decode();
  return img;
}

/** A fitted, PNG visual of the committed drawing for MCP. It deliberately
 * renders only the accepted scene, so app controls and other files cannot leak. */
export async function diagramScreenshot(snapshot: AcceptedExport) {
  await loadDiagramFonts(modelDrawingPresentation(snapshot.model).font === "draw");
  const source = acceptedSvg(snapshot, false);
  svgBytes(source.root);
  const maximum = 2048;
  const scale = Math.min(1, maximum / Math.max(source.width, source.height));
  const surface = document.createElement("canvas");
  surface.width = Math.max(1, Math.round(source.width * scale));
  surface.height = Math.max(1, Math.round(source.height * scale));
  const context = surface.getContext("2d");
  if (!context) throw Error("PNG rendering is unavailable.");
  // Decode at the fitted output size even if the authored drawing is spacious.
  source.root.setAttribute("width", String(surface.width));
  source.root.setAttribute("height", String(surface.height));
  try {
    const image = await rasterImage(source.root);
    context.drawImage(image, 0, 0, surface.width, surface.height);
    const data = surface.toDataURL("image/png");
    return {
      png: data.slice("data:image/png;base64,".length),
      width: surface.width,
      height: surface.height,
    };
  } finally {
    surface.width = 0;
    surface.height = 0;
  }
}

async function raster(source: AcceptedSvg, scale: number): Promise<Uint8Array> {
  const size = rasterSize(source, scale);
  const surface = document.createElement("canvas");
  surface.width = size.width;
  surface.height = size.height;
  const context = surface.getContext("2d");
  if (!context) throw Error("PNG rendering is unavailable.");
  try {
    for (const core of rasterTiles(size)) {
      // The 1,024-pixel core plus two pixels per edge decodes at most 1,028.
      const left = Math.max(0, core.x - 2),
        top = Math.max(0, core.y - 2);
      const right = Math.min(size.width, core.x + core.width + 2);
      const bottom = Math.min(size.height, core.y + core.height + 2);
      const withGutter = { x: left, y: top, width: right - left, height: bottom - top };
      const image = await rasterImage(boxForTile(source.root, withGutter, scale));
      context.drawImage(
        image,
        core.x - left,
        core.y - top,
        core.width,
        core.height,
        core.x,
        core.y,
        core.width,
        core.height,
      );
      image.src = "";
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      surface.toBlob(
        (file) => (file ? resolve(file) : reject(Error("Could not encode the PNG."))),
        "image/png",
      ),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return source.containsDepictionIcons ? addPngCopyright(bytes, depictionIconLicence) : bytes;
  } finally {
    surface.width = 0;
    surface.height = 0;
  }
}

function clippedForPdf(source: SVGSVGElement, tile: Tile) {
  const root = boxForTile(source, tile);
  const defs = document.createElementNS(svgNamespace, "defs");
  const clip = document.createElementNS(svgNamespace, "clipPath");
  clip.setAttribute("id", "archie-print-margin");
  clip.setAttribute("clipPathUnits", "userSpaceOnUse");
  const rect = document.createElementNS(svgNamespace, "rect");
  for (const [key, value] of Object.entries(tile)) rect.setAttribute(key, value.toString());
  clip.append(rect);
  defs.append(clip);
  const content = document.createElementNS(svgNamespace, "g");
  content.setAttribute("clip-path", "url(#archie-print-margin)");
  for (const element of Array.from(root.children)) {
    if (!["defs", "style", "title", "desc", "metadata"].includes(element.localName))
      content.append(element);
    if (element.localName === "style") element.remove();
  }
  root.append(defs, content);
  return root;
}

async function pdfDocument(options: PdfSettings, fonts: AcceptedSvg["fonts"]) {
  const { jsPDF } = await import("jspdf");
  await import("svg2pdf.js");
  const doc = new jsPDF({
    unit: "mm",
    orientation: options.paper,
    format: "a4",
    compress: true,
    putOnlyUsedFonts: true,
  });
  for (const { family, file, base64 } of fonts) {
    doc.addFileToVFS(file, base64);
    doc.addFont(file, family, "normal");
    doc.addFont(file, family, "bold");
  }
  doc.setFont(fontFamily);
  return doc;
}

type PdfDocument = Awaited<ReturnType<typeof pdfDocument>>;

async function appendDrawing(
  doc: PdfDocument,
  source: AcceptedSvg,
  options: PdfSettings,
  firstPage: boolean,
) {
  const pages = pdfPages(source, options.paper, options.paging, source.protectedText);
  for (const [index, tile] of pages.tiles.entries()) {
    if (!firstPage || index) doc.addPage("a4", options.paper);
    await doc.svg(clippedForPdf(source.root, tile), {
      x: printMargin,
      y: printMargin,
      width: tile.width * pages.scale,
      height: tile.height * pages.scale,
      loadExternalStyleSheets: false,
      loadImages: false,
    });
  }
}

async function printablePdf(source: AcceptedSvg, options: PdfSettings) {
  const doc = await pdfDocument(options, source.fonts);
  if (source.containsDepictionIcons) doc.setProperties({ subject: depictionIconLicence });
  await appendDrawing(doc, source, options, true);
  return new Uint8Array(doc.output("arraybuffer"));
}

const printTheme = (modelTheme: Theme): Theme => {
  const light = THEMES.find((theme) => theme.id === "slate-blue")!;
  return {
    ...light,
    relationshipPattern: modelTheme.relationshipPattern,
    cssVars: { ...light.cssVars, "--archie-paper": "#ffffff", "--archie-muted": "#3f4f64" },
  };
};

export async function encodeModelPdf(
  snapshot: AcceptedModelExport,
  settings: ModelPdfSettings,
): Promise<ExportRequest> {
  const { model } = snapshot;
  const diagrams = model.diagrams.filter(hasExportContent);
  if (!diagrams.length) throw Error("There are no populated drawings to export.");
  if (diagrams.length > exportLimits.modelPages)
    throw Error(
      "A model PDF supports up to " +
        exportLimits.modelPages +
        " drawings. Export individual diagrams instead.",
    );

  const withSketch = modelDrawingPresentation(model).font === "draw";
  await loadDiagramFonts(withSketch);
  const theme = settings.appearance === "print" ? printTheme(snapshot.theme) : snapshot.theme;
  let doc: PdfDocument | undefined;
  let svgByteTotal = 0;
  for (const [index, diagram] of diagrams.entries()) {
    try {
      const path = breadcrumbTrail(model, diagram.id).map(drawingCaption);
      const breadcrumb = path.slice(0, -1).join(" / ");
      // PDF embeds fonts once; individual drawing DOMs omit the SVG font URI.
      const source = acceptedSvg(
        { ...snapshot, theme, diagram },
        settings.grayscale,
        false,
        breadcrumb,
      );
      svgByteTotal += svgBytes(source.root).byteLength;
      if (svgByteTotal > exportLimits.bytes)
        throw Error("The combined drawings exceed the PDF preparation limit.");
      const { paper, ...fit } = modelPdfPage(source, settings.paper);
      if (!doc) {
        doc = await pdfDocument(
          { format: "pdf", paper, paging: "fit", grayscale: settings.grayscale },
          bundledFonts(withSketch),
        );
        doc.setProperties({ title: model.name });
      } else doc.addPage("a4", paper);
      if (source.containsDepictionIcons) doc.setProperties({ subject: depictionIconLicence });
      doc.outline.add(null, path.join(" / ") || drawingCaption(diagram), { pageNumber: index + 1 });
      await doc.svg(
        clippedForPdf(source.root, { x: 0, y: 0, width: source.width, height: source.height }),
        { ...fit, loadExternalStyleSheets: false, loadImages: false },
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw Error("Could not include “" + diagram.title + "”: " + reason);
    }
  }
  if (!doc) throw Error("There are no drawings to export.");
  const result = {
    format: "pdf" as const,
    name: exportFilename(model.name, "pdf"),
    bytes: new Uint8Array(doc.output("arraybuffer")),
  };
  verifyExportRequest(result);
  return result;
}

export async function encodeDiagram(
  snapshot: AcceptedExport,
  options: ExportSettings,
): Promise<ExportRequest> {
  if (!hasExportContent(snapshot.diagram)) throw Error("An empty drawing cannot be exported.");
  // Ensure SVG layout samples are measured against the bundled face, not a fallback.
  await loadDiagramFonts(modelDrawingPresentation(snapshot.model).font === "draw");
  const source = acceptedSvg(snapshot, options.format === "pdf" && options.grayscale);
  // Measure the prepared SVG for every format before repeated tile encoding.
  const prepared = svgBytes(source.root);
  const bytes =
    options.format === "svg"
      ? prepared
      : options.format === "png"
        ? await raster(source, options.scale)
        : await printablePdf(source, options);
  const result = {
    format: options.format,
    name: exportFilename(snapshot.diagram.title, options.format),
    bytes,
  };
  verifyExportRequest(result);
  return result;
}
