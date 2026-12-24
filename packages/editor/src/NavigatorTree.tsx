import { EntitySilhouette } from "./DiagramKey";
import { drawingCaption, elementCaption } from "./diagram-presentation";
import {
  useEffect,
  useRef,
  type Dispatch,
  type DragEvent,
  type KeyboardEvent,
  type SetStateAction,
} from "react";
import {
  placementHomeId,
  resolveDrawingScope,
  type Diagram,
  type Model,
} from "@archie/model/context";

export type NavigatorReveal = { elementId: string; rowDiagramId?: string };

type Point = { x: number; y: number };
export type NavigatorEntryMenu = (
  diagramId: string,
  anchor: Point,
  trigger: HTMLButtonElement,
  diagramRow?: boolean,
) => void;

function keyboardAnchor(trigger: HTMLButtonElement): Point {
  const bounds = trigger.getBoundingClientRect();
  return { x: bounds.left, y: bounds.bottom };
}

export type NavigatorPlacement = {
  canPlace: (elementId: string) => boolean;
  canShowMenu: (elementId: string) => boolean;
  menu: (elementId: string, anchor: Point, trigger: HTMLButtonElement) => void;
  dragStart?: (elementId: string, event: DragEvent<HTMLButtonElement>) => void;
  dragEnd?: () => void;
};

function moveRowFocus(event: KeyboardEvent<HTMLUListElement>) {
  if (!(event.target instanceof HTMLButtonElement) || !event.target.classList.contains("nav-row"))
    return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button.nav-row")];
  const index = rows.indexOf(event.target);
  const target =
    event.key === "ArrowDown"
      ? rows[index + 1]
      : event.key === "ArrowUp"
        ? rows[index - 1]
        : event.key === "Home"
          ? rows[0]
          : event.key === "End"
            ? rows.at(-1)
            : undefined;
  if (!target || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  target.focus();
}

export function NavigatorTree({
  model,
  currentDiagramId,
  selectedElementId,
  selectedGroup = [],
  reveal,
  expanded,
  setExpanded,
  onNavigate,
  onSelectElement,
  onOpenElement,
  onEntryMenu,
  placement,
}: {
  model: Model;
  currentDiagramId: string;
  selectedElementId: string | null;
  selectedGroup?: readonly string[];
  reveal?: NavigatorReveal | null;
  expanded: ReadonlySet<string>;
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
  onNavigate: (diagramId: string) => void;
  onSelectElement: (elementId: string) => void;
  onOpenElement: (elementId: string) => void;
  onEntryMenu?: NavigatorEntryMenu;
  placement?: NavigatorPlacement;
}) {
  const tree = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!reveal) return;
    const id = CSS.escape(reveal.elementId);
    const rows = Array.from(
      tree.current?.querySelectorAll(`[data-nav-element="${id}"], [data-nav-reference="${id}"]`) ??
        [],
    );
    const row =
      rows.find((row) => row.getAttribute("data-nav-view") === reveal.rowDiagramId) ??
      rows.find((row) => row.hasAttribute("data-nav-element")) ??
      rows[0];
    row?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [reveal]);
  const elements = new Map(model.elements.map((element) => [element.id, element]));
  const sameNames = new Map<string, number>();
  for (const { name } of model.elements) {
    const key = name.trim().toLowerCase();
    sameNames.set(key, (sameNames.get(key) ?? 0) + 1);
  }
  const parentLinks = new Map<string, { parent: string; owner: string }>();
  for (const view of model.diagrams) {
    const scope = resolveDrawingScope(model, view);
    if (scope) parentLinks.set(view.id, { parent: scope.parent.id, owner: scope.owner.id });
  }
  // Legacy files can contain a cycle. Keep every unrooted drawing reachable
  // as a flat entry instead of hiding it or recursing through the cycle.
  const rooted = new Map<string, boolean>();
  function reachesRoot(id: string): boolean {
    const visited = new Set<string>();
    let cursor: string | undefined = id;
    while (cursor && !visited.has(cursor) && !rooted.has(cursor)) {
      visited.add(cursor);
      cursor = parentLinks.get(cursor)?.parent;
    }
    const connected = cursor === undefined || rooted.get(cursor) === true;
    for (const member of visited) rooted.set(member, connected);
    return connected;
  }
  const childrenByParent = new Map<string, Map<string, Diagram>>();
  const roots: Diagram[] = [];
  for (const view of model.diagrams) {
    const link = parentLinks.get(view.id);
    if (!link || !reachesRoot(view.id)) {
      roots.push(view);
      continue;
    }
    const children = childrenByParent.get(link.parent) ?? new Map<string, Diagram>();
    children.set(link.owner, view);
    childrenByParent.set(link.parent, children);
  }

  function toggle(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const scopedLabels: Partial<Record<Diagram["kind"], string>> = {
    container: "Containers",
    component: "Components",
    code: "Code",
  };

  const isOwnershipView = (view: Diagram) =>
    view.kind === "container" || view.kind === "component" || view.kind === "code";
  const displayedPlacements = (view: Diagram) =>
    isOwnershipView(view)
      ? view.placements.filter(({ element, reference }) => {
          const item = elements.get(element);
          return !!item && !reference && placementHomeId(model, element, item.kind) === view.id;
        })
      : view.placements;
  const missing = new Set(elements.keys());
  for (const view of model.diagrams) {
    if (view.kind === "dynamic" || view.kind === "landscape") continue;
    for (const depiction of displayedPlacements(view)) missing.delete(depiction.element);
  }

  const currentEntry = model.diagrams.find((view) => view.id === currentDiagramId);
  const currentRows =
    currentEntry && currentEntry.kind !== "dynamic" && currentEntry.kind !== "landscape"
      ? new Set(currentEntry.placements.map((placement) => placement.element))
      : new Set<string>();

  function elementRow(id: string, view?: Diagram, child?: Diagram, isReference = false) {
    const element = elements.get(id);
    if (!element) return null;
    const name = elementCaption(element);
    const distinctName =
      element.name.trim() && (sameNames.get(name.toLowerCase()) ?? 0) > 1
        ? `${name} (${id})`
        : name;
    const label = isReference ? `${distinctName} (reference)` : distinctName;
    const open = child ? expanded.has(id) : undefined;
    const selected =
      (view?.id === currentDiagramId || !currentRows.has(id)) &&
      (selectedElementId === id || selectedGroup.includes(id));
    const route = placement?.canPlace(id) ? placement : undefined;
    const hasPlacementMenu = route?.canShowMenu(id) === true;
    const canOpenMenu = hasPlacementMenu || (!!child && !!onEntryMenu);
    function menuFrom(trigger: HTMLButtonElement, anchor = keyboardAnchor(trigger)) {
      if (hasPlacementMenu) route?.menu(id, anchor, trigger);
      else if (child) onEntryMenu?.(child.id, anchor, trigger, false);
    }
    return (
      <li key={id} className={child ? "nav-branch" : "nav-leaf"}>
        <div className="nav-element-row">
          {child && (
            <button
              type="button"
              className="nav-branch-toggle"
              aria-label={(open ? "Collapse " : "Expand ") + label}
              aria-expanded={open}
              onClick={() => toggle(id)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="m6 4 4 4-4 4" />
              </svg>
            </button>
          )}
          <button
            type="button"
            className="nav-row nav-element-label"
            data-nav-element={isReference ? undefined : id}
            data-nav-reference={isReference ? id : undefined}
            data-nav-view={view?.id}
            aria-pressed={selected}
            aria-keyshortcuts={canOpenMenu ? "Shift+Enter Shift+F10" : "Shift+Enter"}
            aria-description="Select on this drawing, or press Shift+Enter to open the parent drawing."
            title={label}
            draggable={!!route?.dragStart}
            onDragStart={route?.dragStart ? (event) => route.dragStart?.(id, event) : undefined}
            onDragEnd={route?.dragEnd}
            onClick={() => onSelectElement(id)}
            onDoubleClick={() => onOpenElement(id)}
            onContextMenu={
              canOpenMenu
                ? (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    menuFrom(event.currentTarget, { x: event.clientX, y: event.clientY });
                  }
                : undefined
            }
            onKeyDown={(event) => {
              if (event.shiftKey && event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) onOpenElement(id);
              } else if (child && event.key === (open ? "ArrowLeft" : "ArrowRight")) {
                event.preventDefault();
                event.stopPropagation();
                toggle(id);
              } else if (
                canOpenMenu &&
                (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
              ) {
                event.preventDefault();
                event.stopPropagation();
                menuFrom(event.currentTarget);
              }
            }}
          >
            <EntitySilhouette entity={element} />
            <span className="nav-row-label">{label}</span>
          </button>
          {hasPlacementMenu && (
            <button
              type="button"
              className={
                route?.dragStart
                  ? "nav-element-actions nav-element-actions-compact"
                  : "nav-element-actions"
              }
              aria-haspopup="menu"
              aria-label={`Actions for ${label}`}
              onClick={(event) => menuFrom(event.currentTarget)}
            >
              ⋯
            </button>
          )}
        </div>
        {child && open && (
          <ul role="list" className="nav-children">
            {entry(child)}
          </ul>
        )}
      </li>
    );
  }

  function entry(view: Diagram) {
    const current = view.id === currentDiagramId;
    const nested = childrenByParent.get(view.id);
    const label =
      parentLinks.has(view.id) && reachesRoot(view.id)
        ? (scopedLabels[view.kind] ?? drawingCaption(view))
        : drawingCaption(view);
    const depictions =
      view.kind !== "dynamic" && view.kind !== "landscape" ? displayedPlacements(view) : [];
    const owned = new Set(depictions.map((item) => item.element));
    const references =
      current && isOwnershipView(view)
        ? view.placements.filter((item) => !owned.has(item.element))
        : [];
    return (
      <li key={view.id} className="nav-entry">
        <button
          type="button"
          className="nav-row nav-entry-title"
          aria-current={current ? "page" : undefined}
          aria-keyshortcuts={onEntryMenu ? "Shift+F10" : undefined}
          aria-label={label === drawingCaption(view) ? undefined : drawingCaption(view)}
          title={drawingCaption(view)}
          onClick={() => onNavigate(view.id)}
          onKeyDown={(event) => {
            if (
              !onEntryMenu ||
              (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            onEntryMenu(view.id, keyboardAnchor(event.currentTarget), event.currentTarget);
          }}
          onContextMenu={(event) => {
            if (!onEntryMenu) return;
            event.preventDefault();
            event.stopPropagation();
            onEntryMenu(view.id, { x: event.clientX, y: event.clientY }, event.currentTarget);
          }}
        >
          <span className="nav-row-icon nav-drawing-icon" aria-hidden="true">
            <svg viewBox="0 0 16 16">
              <path d="M3 1.75h7l3 3v9.5H3zM10 1.75v3h3M6 7h4M6 10h4" />
            </svg>
          </span>
          <span className="nav-row-label">{label}</span>
        </button>
        {depictions.length > 0 && (
          <ul role="list" className="nav-children">
            {depictions.map(({ element: id }) => elementRow(id, view, nested?.get(id)))}
          </ul>
        )}
        {references.length > 0 && (
          <ul role="list" className="nav-children" aria-label="References">
            {references.map(({ element: id }) => elementRow(id, view, undefined, true))}
          </ul>
        )}
      </li>
    );
  }

  const context = roots.find((view) => view.kind === "context")!;
  return (
    <ul
      ref={tree}
      role="list"
      className="nav-tree"
      aria-label="Model drawings"
      onKeyDown={moveRowFocus}
    >
      {entry(context)}
      {roots.filter((view) => view !== context).map(entry)}
      {placement && [...missing].some(placement.canPlace) && (
        <li className="nav-entry">
          <span className="nav-other-label">Other elements</span>
          <ul role="list" className="nav-children">
            {[...missing].filter(placement.canPlace).map((id) => elementRow(id))}
          </ul>
        </li>
      )}
    </ul>
  );
}
