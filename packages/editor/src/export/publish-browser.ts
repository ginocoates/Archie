import {
  exportFormats,
  matchesExportExtension,
  verifyExportRequest,
  type ExportRequest,
} from "./contract";

type ExportHandle = {
  name: string;
  getFile(): Promise<File>;
  createWritable(options?: { keepExistingData?: boolean; mode?: "exclusive" }): Promise<{
    write(blob: Blob): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
};
type OpenExportPicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<ExportHandle>;

export function downloadInBrowser(request: ExportRequest): Promise<boolean> {
  return publishInBrowser(request, true);
}

export async function publishInBrowser(request: ExportRequest, download = false): Promise<boolean> {
  verifyExportRequest(request);
  const { format, name, bytes } = request;
  const mime = exportFormats[format].mime;
  const blob = new Blob([new Uint8Array(bytes)], { type: mime });
  const browser = window as Window & { showSaveFilePicker?: OpenExportPicker };
  if (!download && browser.showSaveFilePicker) {
    let handle: ExportHandle;
    try {
      handle = await browser.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: exportFormats[format].label, accept: { [mime]: ["." + format] } }],
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return false;
      throw error;
    }
    if (!matchesExportExtension(handle.name, format))
      throw Error("Choose a ." + format + " filename.");
    if ((await handle.getFile()).size !== 0)
      throw Error("That file already contains data. Choose a different name.");
    const stage = await handle.createWritable({ keepExistingData: false, mode: "exclusive" });
    try {
      await stage.write(blob);
      if ((await handle.getFile()).size !== 0)
        throw Error("That destination changed before saving. Choose a different name.");
      await stage.close();
    } catch (error) {
      await stage.abort().catch(() => undefined);
      throw error;
    }
    return true;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  return true;
}
