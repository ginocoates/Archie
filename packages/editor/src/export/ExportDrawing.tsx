import { useLayoutEffect, useRef, useState } from "react";
import type { AcceptedExport, AcceptedModelExport } from "./accepted-svg";
import { Modal } from "../Modal";
import type { EditorPort } from "../authority";
import type { FileMenuItem } from "../FileMenu";
import { hasExportContent } from "./content";
import type { ExportFormat, ExportRequest, ExportSettings, ModelPdfSettings } from "./contract";

type ExportJob = {
  publish: (request: ExportRequest) => Promise<boolean>;
} & (
  | { kind: "diagram"; snapshot: AcceptedExport }
  | { kind: "model"; snapshot: AcceptedModelExport; download: boolean }
);

type ExportSource = AcceptedExport & {
  port: Pick<EditorPort, "exportDiagram" | "exportModelPdf">;
  blocked: boolean;
  onFinish: (saved?: string) => void;
};

// Capture the accepted drawing, model and theme when the command is selected.
// Gesture previews and subsequent edits never leak into a prepared export.
export function useDrawingExport({
  port,
  model,
  diagram,
  theme,
  revision,
  blocked,
  onFinish,
}: ExportSource) {
  const [job, setJob] = useState<ExportJob | null>(null);
  const items: FileMenuItem[] = [];
  const diagramPublisher = port.exportDiagram;
  const modelPublisher = port.exportModelPdf ?? diagramPublisher;
  if (diagramPublisher) {
    const disabled = blocked || !!job || !hasExportContent(diagram);
    items.push({
      label: "Diagram…",
      disabled,
      onSelect: () => {
        if (!disabled)
          setJob({
            kind: "diagram",
            snapshot: { model, diagram, theme, revision },
            publish: (request) => diagramPublisher.call(port, request),
          });
      },
    });
  }
  if (modelPublisher) {
    const disabled = blocked || !!job || !model.diagrams.some(hasExportContent);
    items.push({
      label: "Model PDF…",
      disabled,
      onSelect: () => {
        if (!disabled)
          setJob({
            kind: "model",
            snapshot: { model, theme, revision },
            download: !!port.exportModelPdf,
            publish: (request) => modelPublisher.call(port, request),
          });
      },
    });
  }
  return {
    items,
    isOpen: job !== null,
    dialog: job && (
      <ExportDrawingDialog
        job={job}
        onFinish={(saved) => {
          setJob(null);
          onFinish(saved);
        }}
      />
    ),
  };
}

type Activity = "preparing" | "saving" | null;

function ExportDrawingDialog({
  job,
  onFinish,
}: {
  job: ExportJob;
  onFinish: (saved?: string) => void;
}) {
  const wholeModel = job.kind === "model";
  const [format, setFormat] = useState<ExportFormat>(wholeModel ? "pdf" : "svg");
  const [scale, setScale] = useState<1 | 2 | 3>(2);
  const [paper, setPaper] = useState<ModelPdfSettings["paper"]>(wholeModel ? "auto" : "landscape");
  const [appearance, setAppearance] = useState<ModelPdfSettings["appearance"]>("print");
  const [paging, setPaging] = useState<"fit" | "tile">("fit");
  const [grayscale, setGrayscale] = useState(false);
  const [activity, setActivity] = useState<Activity>(null);
  const active = useRef<Activity>(null);
  const busy = activity !== null;
  function mark(next: Activity) {
    active.current = next;
    setActivity(next);
  }
  function cancel() {
    if (!active.current) onFinish();
  }
  const [prepared, setPrepared] = useState<ExportRequest | null>(null);
  const [error, setError] = useState("");
  const save = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (prepared && !busy) save.current?.focus();
  }, [prepared, busy]);

  async function prepare() {
    if (active.current) return;
    mark("preparing");
    setPrepared(null);
    setError("");
    try {
      const settings: ExportSettings =
        format === "svg"
          ? { format }
          : format === "png"
            ? { format, scale }
            : { format, paper: paper === "auto" ? "landscape" : paper, paging, grayscale };
      const { encodeDiagram, encodeModelPdf } = await import("./encode");
      setPrepared(
        job.kind === "model"
          ? await encodeModelPdf(job.snapshot, { paper, appearance, grayscale })
          : await encodeDiagram(job.snapshot, settings),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      mark(null);
    }
  }
  async function savePrepared() {
    if (!prepared || active.current) return;
    mark("saving");
    setError("");
    try {
      if (await job.publish(prepared)) onFinish(prepared.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      mark(null);
    }
  }
  function clearPrepared() {
    setPrepared(null);
    setError("");
  }
  return (
    <Modal title={wholeModel ? "Export model as PDF" : "Export diagram"} onCancel={cancel}>
      <form
        className="export-diagram-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!prepared) void prepare();
        }}
      >
        <fieldset disabled={busy}>
          {wholeModel && (
            <p>
              {job.snapshot.model.diagrams.filter(hasExportContent).length} drawings · one page per
              drawing
            </p>
          )}
          {!wholeModel && (
            <label>
              Format
              <select
                data-modal-initial-focus
                value={format}
                onChange={(e) => {
                  setFormat(e.target.value as ExportFormat);
                  clearPrepared();
                }}
              >
                <option value="svg">SVG</option>
                <option value="png">PNG</option>
                <option value="pdf">PDF</option>
              </select>
            </label>
          )}
          {format === "png" && (
            <label>
              PNG resolution
              <select
                value={scale}
                onChange={(e) => {
                  setScale(Number(e.target.value) as 1 | 2 | 3);
                  clearPrepared();
                }}
              >
                <option value={1}>1×</option>
                <option value={2}>2×</option>
                <option value={3}>3×</option>
              </select>
            </label>
          )}
          {format === "pdf" && (
            <>
              <label>
                Paper
                <select
                  value={paper}
                  onChange={(e) => {
                    setPaper(e.target.value as typeof paper);
                    clearPrepared();
                  }}
                >
                  {wholeModel && <option value="auto">Auto per drawing (A4)</option>}
                  <option value="landscape">A4 landscape</option>
                  <option value="portrait">A4 portrait</option>
                </select>
              </label>
              {!wholeModel && (
                <label>
                  Page scale
                  <select
                    value={paging}
                    onChange={(e) => {
                      setPaging(e.target.value as typeof paging);
                      clearPrepared();
                    }}
                  >
                    <option value="fit">Fit on one page</option>
                    <option value="tile">100% across pages</option>
                  </select>
                </label>
              )}
              {wholeModel && (
                <label>
                  Appearance
                  <select
                    value={appearance}
                    onChange={(event) => {
                      setAppearance(event.target.value as ModelPdfSettings["appearance"]);
                      clearPrepared();
                    }}
                  >
                    <option value="print">Light print</option>
                    <option value="model">Model theme</option>
                  </select>
                </label>
              )}
              <label className="appearance-theme-toggle">
                <input
                  type="checkbox"
                  checked={grayscale}
                  onChange={(e) => {
                    setGrayscale(e.target.checked);
                    clearPrepared();
                  }}
                />
                Greyscale
              </label>
            </>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <p role="status" className="export-progress">
          {activity === "preparing"
            ? "Preparing export…"
            : activity === "saving"
              ? "Saving export…"
              : prepared?.name}
        </p>
        <div className="actions">
          {prepared ? (
            <button
              className="primary"
              ref={save}
              type="button"
              disabled={busy}
              onClick={() => void savePrepared()}
            >
              {job.kind === "model" && job.download ? "Download PDF" : "Save export…"}
            </button>
          ) : (
            <button className="primary" type="submit" disabled={busy}>
              Prepare export
            </button>
          )}
          <button type="button" disabled={busy} onClick={cancel}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
