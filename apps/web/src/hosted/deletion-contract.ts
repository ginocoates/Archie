export type HostedDeletionReview = {
  token: string;
  modelId: string;
  revision: number;
  name: string;
  drawings: { id: string; title: string }[];
};
export type HostedDeletionResult = { deleted: true; modelId: string; revision: number };
export type HostedDeletionAction =
  | { kind: "preview" }
  | { kind: "cancel" | "confirm"; token: string }
  | { kind: "resolve-pending"; fingerprint: string };
export type PendingDeletionResult = {
  modelId: string;
  fingerprint: string;
  outcome: "kept" | "deleted";
};
