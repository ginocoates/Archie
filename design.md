# Archie editor design

## Decision

Use **Docked Studio**. The shape palette docks left, the model navigator docks right, and the diagram sits between them. Either panel can be hidden independently; the canvas takes back the space without being covered by a panel. Focus mode temporarily hides both and restores their previous state. The production editor does not need a layout picker.

**Charcoal & Amber is the default** for someone who has not chosen a theme. Keep Slate & Blue and Paper & Plum available through the theme switcher. In production, remember the user’s choice on that device so a reload does not reset it.

See the [production architecture](docs/architecture.md) for the current editor design.

## Editor controls

- Group shape palette, model navigator, Focus, zoom and diagram key under a compact **View** menu. Show each toggle's state in the menu; keep independent panel close controls.
- Let the canvas and model navigator show selection. Do not repeat it in a floating “Selected” badge. Do not repeat panel state, zoom or shortcuts in a footer.
- Show one breadcrumb for the open diagram's scope. No global Context / Containers / Components tab row.
- Show the open diagram's title as a heading fixed to the canvas's bottom-left; the strip above the canvas carries only the breadcrumb.
- Carry File, Edit and View menus in the menu bar. Open, Save and Save As live in the File menu; Undo and Redo live in the Edit menu. There is no separate file or history toolbar.
- Keep Properties inside the docked navigator window: it is visible whenever the navigator is visible, showing a nothing-selected state when nothing is selected, and hides when the navigator closes or Focus mode is on.
- Keep the active diagram, selection and viewport stable when changing panel visibility, Focus or theme. Respect existing editor behaviour outside these changes.

## Model navigation

Treat the diagram as a specific view, not a global C4 level. Use existing stable view IDs (or introduce stable identities if missing). A software system can own a container view; a container can own a component view; a component can own a code view. Navigate to an actual view, never infer one merely from the element type.

- Double-click a canvas node with an available child view to open it; normal node selection stays separate from opening its diagram. There is no on-canvas drill or expand affordance — the model navigator is the pointer and keyboard path to every view.
- The model navigator shows the same views under their owning system, container or component. The current diagram and selected element have distinct indicators. Both entry points open the same scoped view, and the navigator carries a single title.
- Breadcrumb ancestors return to the corresponding parent view. Restore the parent viewport and highlight the element the user drilled into when returning one level. When jumping multiple levels, highlight the ancestor on that level if present.
- A container without a component view expands on double-click, creating its component view. If the existing model allows multiple component views for one container, keep their IDs distinct; don't silently select an arbitrary one. Do not invent a picker unless the existing data requires it.
- Clicking a palette shape places the element immediately with a kind-based default name and blank responsibility; there is no add dialog. Adding an expandable element also creates its child view in the same undoable change.
- The Arrow tool arms on click, or on Alt-click of a shape, and commits the relationship immediately when the target is chosen; its label, protocol and identifier are edited afterwards in Properties. There is no arrow form.

## C4 rendering

Use the conventions shown in the prototype: people as silhouettes; systems and application containers as boxes; database containers as cylinders; components differentiated from containers; dashed scope boundaries; directional, labelled relationships. Preserve C4 types, technology labels for containers/components, diagram scope and a key. Theme changes alter the editor palette without changing the meaning of diagram symbols. [C4 notation](https://c4model.com/diagrams/notation) · [Structurizr notation examples](https://docs.structurizr.com/dsl/tutorial)

## Acceptance checks

| Try | Expect |
| --- | --- |
| Open Storefront from the container diagram canvas | Its own component diagram, with Cart view and Checkout client. |
| Return via the breadcrumb | The same container view and viewport, with Storefront highlighted. |
| Open Orders API from the navigator | A different component diagram, with Order controller and Order service. The canvas and navigator resolve the same view for Orders API. |
| Double-click Orders database, which has no child view in the prototype | It expands into a new empty component diagram. |
| Hide one panel, enable Focus, then exit Focus | Both panels hide; exiting restores the exact previous combination. The active view and selection stay unchanged. |
| Open the editor without an existing theme preference | Charcoal & Amber is active. |
| Switch themes while a component diagram is open | All three themes are selectable. The same diagram, viewport, selection and panel state remain. The chosen theme survives a reload. |
| Navigate with the keyboard | View controls, navigator entries and breadcrumb ancestors are focusable and usable; views are reached through the navigator rather than canvas drill actions. |

Use the sample names as a walkthrough; production tests may use equivalent fixtures. Match the repo's current storage and rendering architecture. The approved design is Docked Studio with a switchable theme; implementation and release still require review.
