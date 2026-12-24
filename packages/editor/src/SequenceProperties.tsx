import type { SequenceItem, SequenceMessageKind, Step } from "@archie/model/context";
import type { ReactNode } from "react";

export const sequenceItemChoices = [
  ["activation", "Activation"],
  ["termination", "Termination marker"],
  ["gate", "Gate"],
  ["fragment", "Combined fragment"],
  ["reference", "Interaction reference"],
  ["duration", "Duration constraint"],
  ["time", "Time constraint"],
  ["note", "Sequence note"],
] as const;
export const sequenceMessageChoices = [
  ["sync", "Synchronous"],
  ["async", "Asynchronous"],
  ["reply", "Return / reply"],
  ["self", "Self message"],
  ["create", "Create"],
  ["destroy", "Destroy"],
  ["found", "Found"],
  ["lost", "Lost"],
] as const;

export function singleEndpoint(kind: SequenceMessageKind) {
  return kind === "self" || kind === "found" || kind === "lost";
}

type Option = { id: string; label: string };
function choices(options: Option[]): ReactNode {
  return options.map(({ id, label }) => (
    <option key={id} value={id}>
      {label}
    </option>
  ));
}

export function SequenceMessageProperties({
  step,
  participants,
  gates,
  save,
}: {
  step: Step;
  participants: Option[];
  gates: Option[];
  save(step: Step): void;
}) {
  const kind = step.messageKind ?? "sync";
  return (
    <>
      <label>
        Message type
        <select
          value={kind}
          onChange={(event) => {
            const messageKind = event.currentTarget.value as SequenceMessageKind;
            const to = singleEndpoint(messageKind)
              ? step.from
              : step.to !== step.from
                ? step.to
                : (participants.find(({ id }) => id !== step.from)?.id ?? step.from);
            save({
              ...step,
              messageKind,
              to,
              gateId: ["found", "lost"].includes(messageKind) ? step.gateId : undefined,
            });
          }}
        >
          {sequenceMessageChoices.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        {singleEndpoint(kind) ? "Participant" : "From"}
        <select
          value={step.from}
          onChange={(event) => {
            const from = event.currentTarget.value;
            save({ ...step, from, to: singleEndpoint(kind) ? from : step.to });
          }}
        >
          {choices(participants)}
        </select>
      </label>
      {!singleEndpoint(kind) && (
        <label>
          To
          <select
            value={step.to}
            onChange={(event) => save({ ...step, to: event.currentTarget.value })}
          >
            {choices(participants)}
          </select>
        </label>
      )}
      {(kind === "found" || kind === "lost") && (
        <label>
          Gate
          <select
            value={step.gateId ?? ""}
            onChange={(event) => save({ ...step, gateId: event.currentTarget.value || undefined })}
          >
            <option value="">Unspecified endpoint</option>
            {choices(gates)}
          </select>
        </label>
      )}
      <label>
        Guard
        <input
          key={step.guard ?? ""}
          defaultValue={step.guard ?? ""}
          maxLength={2000}
          onBlur={(event) => {
            const guard = event.currentTarget.value.trim() || undefined;
            if (guard !== step.guard) save({ ...step, guard });
          }}
        />
      </label>
    </>
  );
}

export function SequenceItemProperties({
  item,
  participants,
  steps,
  diagrams,
  save,
  remove,
}: {
  item: SequenceItem;
  participants: Option[];
  steps: Option[];
  diagrams: Option[];
  save(item: SequenceItem): void;
  remove(): void;
}) {
  function select(
    label: string,
    key: "participant" | "startStep" | "endStep" | "reference",
    entries: Option[],
  ) {
    return (
      <label>
        {label}
        <select
          value={item[key] ?? ""}
          onChange={(event) => save({ ...item, [key]: event.currentTarget.value || undefined })}
        >
          <option value="">None</option>
          {choices(entries)}
        </select>
      </label>
    );
  }
  function dimension(label: string, key: "x" | "y" | "width" | "height") {
    return (
      <label>
        {label}
        <input
          key={String(item[key])}
          type="number"
          defaultValue={item[key]}
          onBlur={(event) => {
            const next = event.currentTarget.valueAsNumber;
            if (
              Number.isFinite(next) &&
              next !== item[key] &&
              (key === "x" || key === "y" || next > 0)
            )
              save({ ...item, [key]: next });
          }}
        />
      </label>
    );
  }
  return (
    <>
      <h3>{sequenceItemChoices.find(([kind]) => kind === item.kind)?.[1]}</h3>
      <label>
        {item.kind === "note" ? "Note" : "Label"}
        <textarea
          key={item.label}
          defaultValue={item.label}
          maxLength={2000}
          onBlur={(event) => {
            const label = event.currentTarget.value;
            if (label !== item.label) save({ ...item, label });
          }}
        />
      </label>
      {["activation", "termination", "duration", "time"].includes(item.kind) &&
        select("Participant", "participant", participants)}
      {["activation", "termination", "fragment", "reference", "duration", "time"].includes(
        item.kind,
      ) && select("Starts at message", "startStep", steps)}
      {["activation", "fragment", "reference", "duration"].includes(item.kind) &&
        select("Ends at message", "endStep", steps)}
      {item.kind === "reference" && select("Sequence diagram", "reference", diagrams)}
      {item.kind === "fragment" && (
        <>
          <label>
            Operator
            <select
              value={item.operator ?? "alt"}
              onChange={(event) =>
                save({ ...item, operator: event.currentTarget.value as SequenceItem["operator"] })
              }
            >
              {["alt", "opt", "loop", "par", "break", "neg", "region"].map((operator) => (
                <option key={operator}>{operator}</option>
              ))}
            </select>
          </label>
          <label>
            Branch guards (one per line)
            <textarea
              key={item.guards?.join("\n")}
              defaultValue={item.guards?.join("\n")}
              onBlur={(event) => {
                const guards = event.currentTarget.value
                  .split("\n")
                  .map((line) => line.trim())
                  .filter(Boolean);
                if (guards.join("\n") !== (item.guards ?? []).join("\n")) save({ ...item, guards });
              }}
            />
          </label>
        </>
      )}
      {dimension("X", "x")}
      {dimension("Y", "y")}
      {["activation", "fragment", "reference", "note"].includes(item.kind) && (
        <>
          {dimension("Width", "width")}
          {dimension("Height", "height")}
        </>
      )}
      <button type="button" onClick={remove}>
        Remove {sequenceItemChoices.find(([kind]) => kind === item.kind)?.[1].toLowerCase()}
      </button>
    </>
  );
}
