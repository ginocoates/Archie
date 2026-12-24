import { useEffect, useState } from "react";
import type { EditorPort, OpenCandidate } from "./authority";
import { Modal } from "./Modal";

type Library = NonNullable<EditorPort["browserModels"]>;
type Entries = Awaited<ReturnType<Library["list"]>>;
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function BrowserModelsDialog({
  library,
  onOpen,
  onClose,
}: {
  library: Library;
  onOpen: (candidate: OpenCandidate) => void;
  onClose: () => void;
}) {
  const [entries, setEntries] = useState<Entries | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    library.list().then(
      (rows) => {
        if (active) setEntries(rows);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [library]);
  return (
    <Modal title="Browser models" onCancel={onClose}>
      {failed ? (
        <p role="alert">Could not read models saved in this browser.</p>
      ) : !entries ? (
        <p role="status">Loading models…</p>
      ) : !entries.length ? (
        <p>No models saved in this browser yet.</p>
      ) : (
        <ul className="browser-model-list">
          {entries.map(({ id, name, recovered, savedAt }) => (
            <li key={id}>
              <button onClick={() => onOpen(library.candidate(id, name))}>
                {name}
                {recovered ? " · Recovered copy" : ""}
                <small>
                  {date.format(savedAt)} · {id.slice(0, 8)}
                </small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
