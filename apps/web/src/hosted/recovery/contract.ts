import type { Model } from "@archie/model/context";
import type { CopyPayload, Envelope, ModelAction, SavePayload } from "../model-contract";

export const shellProtocol = "v1";
export const channelName = "archie-hosted-binding-v1";
export type Viewer = { ownerId: string; epoch: string };
export type LoginProof = Viewer & { generation: number };
export type Profile = {
  key: "active";
  generation: number;
  viewer: Viewer | null;
  locked: string[];
};
export type Flight = {
  envelope: Envelope<SavePayload>;
  count: number;
  first?: number;
  afterHash?: string;
};
export type FrozenCopy = { envelope: Envelope<CopyPayload>; afterHash: string };
export type Journal = {
  id: string;
  modelId: string;
  ownerId: string;
  holder: string;
  lease: number;
  sequence: number;
  protocol: typeof shellProtocol;
  baseRevision: number;
  base: Model;
  working: Model;
  actions: ModelAction[];
  flight: Flight | null;
  acknowledged?: number;
  conflict?: boolean;
  localOnly?: boolean;
  copy?: FrozenCopy | null;
  copiedTo?: string;
  imported?: true;
  /** Only the latest committed base is stored under the model's anchor. */
  savedAnchor?: true;
  /** In-memory first writer, materialized atomically on its first action. */
  pristine?: true;
};
export type Fence = Pick<Journal, "id" | "holder" | "lease"> & { proof: LoginProof };
export function sameViewer(a: Viewer | null, b: Viewer) {
  return a?.ownerId === b.ownerId && a.epoch === b.epoch;
}
