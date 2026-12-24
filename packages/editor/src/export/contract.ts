export const exportFormats = {
  svg: { mime: "image/svg+xml", label: "SVG diagram" },
  png: { mime: "image/png", label: "PNG image" },
  pdf: { mime: "application/pdf", label: "PDF document" },
} as const;

export type ExportFormat = keyof typeof exportFormats;
export type ExportRequest = { format: ExportFormat; name: string; bytes: Uint8Array };
export type PdfSettings = {
  format: "pdf";
  paper: "portrait" | "landscape";
  paging: "fit" | "tile";
  grayscale: boolean;
};
export type ModelPdfSettings = {
  paper: PdfSettings["paper"] | "auto";
  appearance: "print" | "model";
  grayscale: boolean;
};
export type ExportSettings = { format: "svg" } | { format: "png"; scale: 1 | 2 | 3 } | PdfSettings;

export const exportLimits = {
  bytes: 32 * 1024 * 1024,
  fontBytes: 6 * 1024 * 1024,
  svgNodes: 20000,
  dimension: 8192,
  pixels: 16777216,
  tilePixels: 1024,
  pages: 24,
  modelPages: 100,
} as const;

export function exportFilename(title: string, format: ExportFormat) {
  const safe = title
    .normalize("NFC")
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/gu, "-")
    .replace(/^[.\s]+|[.\s]+$/gu, "")
    .slice(0, 78);
  return (safe || "Archie diagram") + "." + format;
}

export function matchesExportExtension(name: string, format: ExportFormat) {
  return name.toLowerCase().endsWith("." + format);
}

export function verifyExportRequest(request: ExportRequest) {
  if (
    !Object.hasOwn(exportFormats, request.format) ||
    !(request.bytes instanceof Uint8Array) ||
    !request.bytes.byteLength ||
    request.bytes.byteLength > exportLimits.bytes ||
    typeof request.name !== "string" ||
    request.name.length > 84 ||
    /[<>:"/\\|?*\u0000-\u001f\u007f]/u.test(request.name) ||
    !matchesExportExtension(request.name, request.format)
  )
    throw Error("The export format, filename, or file size is invalid.");
  const { bytes, format } = request;
  if (!hasFileEnvelope(format, bytes))
    throw Error("The diagram export is not a complete file in the selected format.");
}

function hasFileEnvelope(format: ExportFormat, bytes: Uint8Array): boolean {
  const decoder = new TextDecoder();
  const head = decoder.decode(bytes.subarray(0, 96));
  const tail = decoder.decode(bytes.subarray(-96)).trimEnd();
  if (format === "svg")
    return (
      /^<svg(?:\s|>)/u.test(head) &&
      (tail.endsWith("</svg>") || /^<svg(?:\s+[^<>]*)?\/>\s*$/u.test(decoder.decode(bytes)))
    );
  if (format === "pdf")
    return /^%PDF-\d+\.\d+[\r\n]/u.test(head) && /startxref\s+\d+\s+%%EOF$/u.test(tail);

  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  const iend = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
  const matches = (values: number[], start: number) =>
    values.every((value, index) => bytes[start + index] === value);
  if (!matches(signature, 0) || !matches(iend, bytes.length - iend.length)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boundary = bytes.length - iend.length;
  let cursor = signature.length;
  let hasData = false;
  while (cursor + 12 <= boundary) {
    const size = view.getUint32(cursor);
    const kind = view.getUint32(cursor + 4);
    const next = cursor + size + 12;
    if (next > boundary) return false;
    if (cursor === signature.length && (kind !== 0x49484452 || size !== 13)) return false;
    if (kind === 0x49444154 && size > 0) hasData = true;
    cursor = next;
  }
  return hasData && cursor === boundary;
}
