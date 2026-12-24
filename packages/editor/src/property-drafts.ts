import type { ArrowLayoutPatch, Point } from "@archie/model/context";
import type { ElementDraft } from "./shape-properties";

export type ArrowDraft = {
  type: "arrow";
  old: string | null;
  from: string;
  to: string;
  label: string;
  // Protocol and identifier (archie #8, D6/D7): create-mode inputs; in edit
  // mode the draft carries the existing arrow's protocol through the full-
  // object editArrow replacement, and the id stays immutable.
  protocol: string;
  identifier: string;
  pick: "from" | "to";
  layout?: ArrowLayoutPatch;
};
export type ArrowPropertyPatch = Partial<Pick<ArrowDraft, "from" | "to" | "label" | "protocol">> & {
  layout?: ArrowLayoutPatch;
  appearance?: boolean;
  coordinate?: { axis: keyof Point; value: number; fallback: Point };
};
export type PendingArrowProperties = { arrowId: string; patch: ArrowPropertyPatch };
export type PropertyDraft = ElementDraft | ArrowDraft;
