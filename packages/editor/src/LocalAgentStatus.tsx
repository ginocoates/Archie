import { useId } from "react";
import type { EditorPort, View } from "./authority";

export function LocalAgentStatus({
  port,
  view,
  onHumanControl,
  activeDrawing,
}: {
  port: EditorPort;
  view: View;
  onHumanControl?: () => void;
  activeDrawing?: string;
}) {
  const panelId = useId();
  const agent = port.localAgent;
  const connections = view.localAgents;
  if (!agent || !connections?.length) return null;
  const multiple = connections.length > 1;
  const followed = connections.find((connection) => connection.following);
  const occurrences = new Map<string, number>();
  const nameCounts = new Map<string, number>();
  for (const { name } of connections) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  function control(id: string, choice: "follow" | "take-over" | "resume") {
    onHumanControl?.();
    void agent!.control(id, choice).catch(() => {});
  }
  const rows = connections.map(({ id, name, following, parked, resumePending }) => {
    const occurrence = (occurrences.get(name) ?? 0) + 1;
    occurrences.set(name, occurrence);
    const label = (nameCounts.get(name) ?? 0) > 1 ? name + " (" + occurrence + ")" : name;
    return (
      <div
        key={id}
        className="local-agent-status-pair"
        role={multiple ? "group" : undefined}
        aria-label={multiple ? label : undefined}
      >
        <div className="local-agent-status-copy">
          {multiple && <strong title={name}>{label}</strong>}
          <span aria-live="polite" title={multiple ? undefined : name}>
            {multiple
              ? following
                ? "Following"
                : parked
                  ? "Paused"
                  : "Connected"
              : following
                ? "Following agent"
                : parked
                  ? "Agent paused"
                  : "Agent connected"}
          </span>
        </div>
        <div className="local-agent-status-actions">
          {view.model && (
            <button onClick={() => control(id, following ? "take-over" : "follow")}>
              {following ? "Take over" : "Follow"}
            </button>
          )}
          {parked && parked.id !== activeDrawing && !following && (
            <button
              title={parked.title}
              disabled={resumePending}
              aria-label={"Resume on " + parked.title}
              onClick={() => control(id, "resume")}
            >
              {resumePending ? "Resume offered" : "Resume"}
            </button>
          )}
          <button
            aria-label={multiple ? undefined : "Disconnect " + name}
            onClick={(event) => {
              if (multiple) event.currentTarget.closest<HTMLElement>("[popover]")?.focus();
              onHumanControl?.();
              void agent.disconnect(id).catch(() => {});
            }}
          >
            Disconnect
          </button>
        </div>
      </div>
    );
  });

  if (!multiple) return <div className="local-agent-status">{rows}</div>;
  return (
    <div className="local-agent-status local-agent-status-multiple">
      <button type="button" popoverTarget={panelId} aria-describedby={panelId + "-status"}>
        {connections.length} agents
        <span aria-hidden="true"> ▴</span>
      </button>
      <span className="sr-only" id={panelId + "-status"} aria-live="polite">
        {followed ? "Following agent: " + followed.name : "You control navigation"}
      </span>
      <section
        id={panelId}
        popover="auto"
        className="local-agent-status-panel"
        aria-labelledby={panelId + "-title"}
        tabIndex={-1}
      >
        <h2 id={panelId + "-title"}>Agent connections</h2>
        {rows}
      </section>
    </div>
  );
}
