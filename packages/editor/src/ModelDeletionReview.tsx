import type { DeletionPreview } from "./deletion-review";

function Items({ title, items }: { title: string; items: Array<{ id: string; label: string }> }) {
  if (!items.length) return null;
  return (
    <section>
      <h3>
        {title} ({items.length})
      </h3>
      <ul>
        {items.map((item) => (
          <li key={item.id}>{item.label}</li>
        ))}
      </ul>
    </section>
  );
}

export function ModelDeletionReview({
  review,
  stale,
  pending,
  error,
  onCancel,
  onRefresh,
  onConfirm,
}: {
  review: DeletionPreview;
  stale: boolean;
  pending: boolean;
  error: string;
  onCancel: () => void;
  onRefresh: () => void;
  onConfirm: () => void;
}) {
  const { impact } = review;
  return (
    <>
      <div className="model-deletion-impact">
        <Items title="Elements to delete" items={impact.elements} />
        <Items title="Drawings to delete" items={impact.drawings} />
        <Items title="Relationships to delete" items={impact.relationships} />
        <Items
          title="Relationships that will keep their endpoints but lose their parent"
          items={impact.ungrouped}
        />
        {impact.views.length > 0 && <h3>Changes by drawing</h3>}
        {impact.views.map((view) => (
          <details key={view.id} open={true}>
            <summary>{view.label}</summary>
            <Items title="Shapes" items={view.placements} />
            <Items title="Arrow depictions" items={view.relationships} />
            <Items title="Interactions" items={view.steps} />
            <Items title="Instances" items={view.instances} />
          </details>
        ))}
      </div>
      {(stale || error) && (
        <p role="alert">
          {error || "The drawing changed. Review the updated impact before deleting."}
        </p>
      )}
      <div className="actions">
        <button data-modal-initial-focus disabled={pending} onClick={onCancel}>
          Cancel
        </button>
        {stale || error ? (
          <button disabled={pending} onClick={onRefresh}>
            Review again
          </button>
        ) : (
          <button className="primary" disabled={pending} onClick={onConfirm}>
            {pending ? "Deleting…" : "Delete from model"}
          </button>
        )}
      </div>
    </>
  );
}
