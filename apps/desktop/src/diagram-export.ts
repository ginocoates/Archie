import { basename } from "node:path";
import {
  exportLimits,
  matchesExportExtension,
  verifyExportRequest,
  type ExportRequest,
} from "@archie/editor/export-contract";
import { inspect, publish } from "./files";

export function diagramExportWriter({
  locks,
  choose,
  active,
}: {
  locks: string;
  choose: (request: Pick<ExportRequest, "name" | "format">) => Promise<string | null>;
  active: () => boolean;
}) {
  let saving = false;
  return async (request: ExportRequest) => {
    verifyExportRequest(request);
    if (saving) throw Error("A diagram export is already saving.");
    saving = true;
    try {
      const target = await choose({ name: request.name, format: request.format });
      if (!target) return false;
      if (!matchesExportExtension(basename(target), request.format))
        throw Error("Choose a ." + request.format + " filename.");
      // Only the PDF picker requests replacement. Pin the file version as soon as it returns.
      const baseline = request.format === "pdf" ? await inspect(target, exportLimits.bytes) : null;
      await publish({
        target,
        bytes: new Uint8Array(request.bytes),
        maximumBytes: exportLimits.bytes,
        baseline,
        locks,
        current: active,
        onCommit: () => undefined,
      });
      return true;
    } finally {
      saving = false;
    }
  };
}
