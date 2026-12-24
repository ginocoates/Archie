import type { LintFinding } from "./diagram-lint";

export function DiagramLint({ findings }: { findings: readonly LintFinding[] }) {
  return (
    <section className="diagram-lint-panel" aria-label="Diagram lint">
      <h3>Diagram lint</h3>
      <p className="lint-status" role="status">
        {findings.length
          ? `${findings.length} ${findings.length === 1 ? "finding" : "findings"}`
          : "No findings."}
      </p>
      {findings.length > 0 && (
        <ul tabIndex={0} aria-label="Findings">
          {findings.map((item) => (
            <li
              key={item.rule + ":" + item.targetId}
              data-lint-rule={item.rule}
              data-lint-target={item.targetId}
            >
              <strong>{item.target}</strong>
              <span>{item.message}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
