"use client";

import { useRef, useState } from "react";
import { UnsupportedArrowElbowError } from "@archie/model/schema";
import type { Journal, LoginProof } from "./contract";
import { claimJournal } from "./journal";

function lastElementName(draft: Journal) {
  const action = draft.actions.at(-1);
  if (
    action?.kind === "intent" &&
    (action.intent.type === "addElement" || action.intent.type === "editElement")
  )
    return " · " + action.intent.element.name;
  if (action?.kind === "intent" && action.intent.type === "renameElement")
    return " · " + action.intent.name;
  return "";
}
export default function DraftPicker({
  drafts,
  proof,
  onChoose,
  openSaved,
}: {
  drafts: Journal[];
  proof: LoginProof;
  onChoose(journal: Journal): void;
  openSaved?: () => void;
}) {
  const choosing = useRef(false);
  const [fault, setFault] = useState("");
  async function choose(id: string) {
    if (choosing.current) return;
    choosing.current = true;
    setFault("");
    try {
      onChoose(await claimJournal(proof, id));
    } catch (error) {
      setFault(
        error instanceof UnsupportedArrowElbowError
          ? error.message
          : "This browser could not reopen the draft.",
      );
    } finally {
      choosing.current = false;
    }
  }
  const saved = drafts.find((draft) => draft.id.startsWith("saved:"));
  const pending = drafts.filter((draft) => !draft.id.startsWith("saved:"));
  return (
    <section aria-labelledby="recovery-choice">
      <h1 id="recovery-choice">Recover a drawing</h1>
      {pending.length > 0 && (
        <ul aria-label="Model drafts">
          {pending.map((draft, index) => (
            <li key={draft.id}>
              <button onClick={() => void choose(draft.id)}>
                {(draft.actions.length || draft.flight || draft.localOnly || draft.copy
                  ? "Resume draft "
                  : "Open saved drawing ") +
                  (index + 1)}
              </button>{" "}
              {draft.working.name}
              {draft.localOnly ? " · local only" : ""}
              {draft.actions.length ? " · " + draft.actions.length + " pending" : ""}
              {lastElementName(draft)}
            </li>
          ))}
        </ul>
      )}
      {saved && <button onClick={() => void choose(saved.id)}>Open saved drawing</button>}
      {openSaved && <button onClick={openSaved}>Open saved model</button>}
      {fault && <p role="alert">{fault}</p>}
    </section>
  );
}
