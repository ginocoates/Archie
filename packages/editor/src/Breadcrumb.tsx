import { drawingCaption } from "./diagram-presentation";
import type { Diagram } from "@archie/model/context";

function levelName(diagram: Diagram, hasParent: boolean, nestedTrail: boolean): string {
  switch (diagram.kind) {
    case "context":
      return "System Context";
    case "container":
      return "Containers";
    case "component":
      return "Components";
    case "code":
      return "Code";
    case "deployment":
      if (hasParent || diagram.scope) return "Nodes";
      return nestedTrail ? `Deployment (${drawingCaption(diagram)})` : drawingCaption(diagram);
    case "landscape":
    case "dynamic":
      return drawingCaption(diagram);
  }
}

// Render levels, but navigate by the resolved diagram IDs, not by labels.
export function Breadcrumb({
  trail,
  onNavigate,
}: {
  trail: Diagram[];
  onNavigate: (diagramId: string) => void;
}) {
  return (
    <nav aria-label="Breadcrumb" className="breadcrumb">
      {trail.map((diagram, index) => {
        const label = levelName(diagram, index > 0, trail.length > 1);
        return index === trail.length - 1 ? (
          <span key={diagram.id} aria-current="page" title={drawingCaption(diagram)}>
            {label}
          </span>
        ) : (
          <span key={diagram.id} className="breadcrumb-step">
            <button title={drawingCaption(diagram)} onClick={() => onNavigate(diagram.id)}>
              {label}
            </button>
            <span aria-hidden="true">›</span>
          </span>
        );
      })}
    </nav>
  );
}
