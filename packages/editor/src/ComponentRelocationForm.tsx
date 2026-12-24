import { useState, type FormEvent } from "react";
import {
  previewComponentRelocation,
  type Intent,
  type Model,
  type RelocationImpact,
} from "@archie/model/context";

type Move = Extract<Intent, { type: "relocateComponent" }>;

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function impactText(model: Model, impact: RelocationImpact, destination: string): string {
  const relation = model.relationships.find((item) => item.id === impact.relationshipId)!;
  const name = (id: string) => model.elements.find((item) => item.id === id)?.name ?? id;
  const endpoints = `${name(relation.source)} to ${name(relation.target)}`;
  const label = relation.label ? `${relation.label} (${endpoints})` : endpoints;
  if (impact.kind === "parent-group") return `Review the parent grouping for ${label}.`;
  const view =
    model.diagrams.find((item) => item.id === impact.diagramId)?.title ?? impact.diagramId;
  return impact.kind === "moved"
    ? `${label} will be shown in ${destination} instead of ${view}.`
    : `${label} will no longer be drawn in ${view}. The relationship stays in the model.`;
}

export function ComponentRelocationForm({
  model,
  diagramId,
  componentId,
  valid,
  onCommit,
  onCancel,
}: {
  model: Model;
  diagramId: string;
  componentId: string;
  valid: boolean;
  onCommit: (intent: Move, targetId: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [targetContainerId, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const originContainerId = model.diagrams.find((view) => view.id === diagramId)?.scope?.element;
  const destinations = model.elements.flatMap((element) => {
    if (element.kind !== "container" || element.id === originContainerId) return [];
    const hosts = model.diagrams.filter(
      (view) =>
        view.kind === "container" &&
        view.placements.some((placement) => placement.element === element.id),
    );
    if (hosts.length !== 1) return [];
    const system = model.elements.find((item) => item.id === hosts[0].scope?.element)?.name;
    return [{ id: element.id, name: system ? `${element.name} (${system})` : element.name }];
  });
  const intent: Move = { type: "relocateComponent", diagramId, componentId, targetContainerId };
  const preview = (() => {
    if (!valid || !targetContainerId) return null;
    try {
      return { result: previewComponentRelocation(model, intent) };
    } catch (problem) {
      return { error: message(problem) };
    }
  })();
  const result = preview?.result;
  const newTitle = result?.model.diagrams.find((view) => view.id === result.targetId)?.title ?? "";
  const warning = !valid
    ? "The model changed. Reopen Move to review the current drawing."
    : error || preview?.error;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!result || busy || !valid) return;
    setBusy(true);
    setError("");
    try {
      await onCommit(intent, result.targetId);
    } catch (problem) {
      setError(message(problem));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label>
        Destination container
        <select
          autoFocus
          disabled={!valid || busy}
          value={targetContainerId}
          onChange={(event) => {
            setError("");
            setTarget(event.target.value);
          }}
        >
          <option value="">Choose a container</option>
          {destinations.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {!destinations.length && <p>No other container is on a system diagram.</p>}
      {result && result.impacts.length > 0 && (
        <section aria-label="Relationship changes" aria-live="polite">
          <h3>Relationship changes</h3>
          <ul>
            {result.impacts.map((impact) => (
              <li
                key={`${impact.kind}:${impact.relationshipId}:${"diagramId" in impact ? impact.diagramId : ""}`}
              >
                {impactText(model, impact, newTitle)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {warning && <p role="alert">{warning}</p>}
      <div className="actions">
        <button className="primary" disabled={!result || busy || !valid}>
          Move
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
