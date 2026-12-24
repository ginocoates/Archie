# Archie portable model files (v1)

Use MCP for a live model. Use this reference only for authorised edits to a portable `.archie.yaml` copy. This is authored model data, not a rendered diagram or an autosave journal.

## Offline editing

1. Save the model in Archie, then use **Save As** or copy the saved file to a new path. Work on a copy that isn't open in Archie. Never edit a file bound to a live session or edit browser, hosted, or recovery storage directly.
2. Make a minimal edit. Keep stable IDs, array order and unrelated fields. A display-name change does not need an ID change. If changing an ID, update every reference in the document.
3. From the repo root after `pnpm install`, validate with the portable decoder. It checks hierarchy and references as well as syntax:

   ```sh
   node --import tsx --input-type=module - ./copy.archie.yaml <<'JS'
   import { readFileSync } from "node:fs";
   import { decodeModel } from "@archie/model/portable";
   const model = decodeModel(readFileSync(process.argv[2]));
   console.log(model.name, model.diagrams.length, "diagrams");
   JS
   ```

4. Open the copy and verify the affected diagrams, including parent views and arrows. Report the copy's path and say whether you opened it. Leave the original alone unless the user approves replacing it after closing it.

## File map

| Location | What goes there |
| --- | --- |
| Root | `format: archie-model`, `version: 1`, `name`, `theme`, `focalSystem` (system ID or `null`), `elements`, `relationships`, `diagrams`. Exactly one context view. Optional `presentation` controls drawing style, font and font size model-wide. |
| `elements[]` | Shared identity: `id`, `kind`, `name`, `responsibility`, optional `technology` and `shape`. Only containers use specialised shapes (`browser`, `shell`, `cylinder`, `folder`, `bucket`); other elements are `box`. |
| `relationships[]` | `id`, `source` and `target` element IDs, `label`, optional `protocol` (no brackets; Archie adds them). A child may have `parent: { arrow: summary-id }`: use a matching summary on the immediate parent drawing, with endpoints and direction that match at the parent level. Don't duplicate the summary on the child view or make a parent cycle. |
| `diagrams[]` | `id`, `kind`, `title`, `placements`, and `relationships` (arrow IDs). `scope: { element: owner-id }` attaches container views to a system, component views to a container, and code views to a component. Place each owner on its parent view. Landscape and root deployment views have no owner; a nested deployment is scoped to its node. Optional `scopeText`, `titleBlockVisible`, `titleBlockPosition: { x, y }`, `keyVisible`, `keyPosition: { x, y }`, `key: { explanations, notes }`; set `customTitle: true` for a title that should survive owner renames. |
| `placements[]` | `element` ID and centre `x`, `y` in canvas coordinates. Mark borrowed depictions with `reference: true` rather than giving them a new identity. Optional `size: { width, height }` for resizable containers, `alignment`, `fill`, `border`, `icon`. |
| `arrowLayouts[]` | `arrow` ID listed on the same diagram; optional `route` (straight, angled, curved), `label` centre, `curve` control point, `bends.first`/`second` as `{ x, y, free: true }`, `anchors.start`/`end` as `{ side, offset }` with offset 0–1. Omit an anchor for automatic docking. For an angled arrow converted from Straight, Archie records `elbowBase: straight` to keep the line straight until an elbow is moved. `elbowBase: curved` keeps the original curve as a guide for the angled path. Optional `colour` and `lineStyle` (solid, dashed, dotted). Omit missing overrides rather than using `null`. |
| Diagram extras | `notes`: `{ id, text, x, y }` with optional `alignment`, `fill`, `icon`. `visualGroups`: `{ id, label, members: [element-id, …] }` with placed members. Quote six-digit hex colours. |
| Dynamic and deployment | Dynamic requires `style: numbered` or `sequence` and uses ordered `steps: [{ id, from, to, label }]` with participants placed on that drawing. No arrow layouts or visual groups on dynamic drawings. Deployment can use `instances: [{ id, element, count, x, y }]`; arrows use element IDs, not instance IDs. |

Element, relationship and diagram IDs share a namespace. Each view lists an element placement or relationship at most once. An eligible contextual endpoint may live on a structural view's parent; do not invent a duplicate. The reader accepts one UTF-8 YAML 1.2 document, at most 4 MiB and 32 levels deep, with no duplicate keys, aliases, anchors or custom tags. Quote strings that look like dates, booleans or numbers.

New models record Inked, Script and 14 px as `presentation: { style: hand-drawn, font: draw, fontSize: 14 }`. Other styles: `clean`; other fonts: `sans`, `serif`, `mono`; sizes: 12, 14, 16, 18, 20. Preserve existing choices and legacy fallbacks. For unsupported or uncertain fields, read `packages/model/src/schema.ts` and `packages/model/src/portable.ts` before editing.

## Valid example

```yaml
format: archie-model
version: 1
name: Ordering example
theme: archie-charcoal-amber-1
presentation: { style: hand-drawn, font: draw, fontSize: 14 }
focalSystem: ordering
elements:
  - { id: customer, kind: person, name: Customer, responsibility: Places orders }
  - { id: ordering, kind: system, name: Ordering, responsibility: Accepts orders }
  - { id: web, kind: container, name: Storefront, technology: TypeScript, responsibility: Captures orders, shape: browser }
relationships:
  - { id: places-order, source: customer, target: ordering, label: Places an order }
  - id: submits-form
    source: customer
    target: web
    label: Submits the checkout form
    protocol: HTTPS
    parent: { arrow: places-order }
diagrams:
  - id: context
    kind: context
    title: System context
    placements:
      - { element: customer, x: 100, y: 180 }
      - { element: ordering, x: 470, y: 180 }
    relationships: [places-order]
  - id: ordering-containers
    kind: container
    title: Ordering containers
    scope: { element: ordering }
    placements:
      - { element: web, x: 470, y: 180 }
    relationships: [submits-form]
    arrowLayouts:
      - { arrow: submits-form, route: straight }
```
