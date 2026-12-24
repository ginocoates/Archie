import { embedded, licence, sketchEmbedded, sketchLicence } from "./font-data.js";
import { sketchFontFamily } from "../drawing-presentation";
import { exportLimits } from "./contract";

export const fontFamily = "ArchieJP";

function bundledFont(family: string, file: string, licence: string, embedded: string) {
  const comma = embedded.indexOf(",");
  const base64 = embedded.slice(comma + 1);
  if (
    !/^data:[^,]+;base64,/u.test(embedded) ||
    !/^[A-Za-z0-9+/]+=*$/u.test(base64) ||
    Math.ceil((base64.length * 3) / 4) > exportLimits.fontBytes
  )
    throw Error("The bundled diagram font could not be prepared.");
  return { family, file, licence, base64, uri: "data:font/ttf;base64," + base64 };
}

export function bundledFonts(withSketch: boolean) {
  const fallback = bundledFont(fontFamily, "BIZUDGothic-Regular.ttf", licence, embedded);
  return withSketch
    ? [
        fallback,
        bundledFont(
          sketchFontFamily,
          "ShantellSans-Informal-Regular.ttf",
          sketchLicence,
          sketchEmbedded,
        ),
      ]
    : [fallback];
}

export async function loadDiagramFonts(withSketch: boolean) {
  const families = withSketch ? [fontFamily, sketchFontFamily] : [fontFamily];
  await Promise.all(families.map((family) => document.fonts.load("16px " + family)));
}
