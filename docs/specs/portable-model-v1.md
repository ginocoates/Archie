# Archie portable model, version 1

An Archie model is one editable UTF-8 YAML 1.2 document. It contains shared elements and relationships, structural ownership, and each drawing’s authored layout. A reader rejects unknown content-bearing fields and unsupported versions before changing the open drawing.

```yaml
%YAML 1.2
---
format: archie-model
version: 1
name: Model A
theme: archie-light-1
focalSystem: system-a
elements:
  - {id: person-a, kind: person, name: Person A, responsibility: Submits requests}
  - {id: system-a, kind: system, name: System A, responsibility: Handles requests}
relationships:
  - {id: uses, source: person-a, target: system-a, label: Uses the system}
diagrams:
  - id: context
    kind: context
    title: System context
    placements:
      - {element: person-a, x: 150, y: 200}
      - {element: system-a, x: 500, y: 200}
    relationships: [uses]
```

IDs are unique throughout the model. The optional focal reference uses null when unset. The diagram owns its placements, measured in logical CSS pixels at 100% zoom with positive X right and Y down. A placement gives the centre of a card, with optional width and height in logical units. Sources and targets are ordered. A container drawing’s scope names its owning system; a deployment instance refers to a shared element by ID, without defining a second element. IDs and names that resemble dates, booleans or numbers are quoted so readers keep them as text. The bundled theme determines default colours and line patterns, without replacing authored paths or label positions. A landscape drawing can reference the same definitions in its own coordinates. New-model creation makes exactly one context. Unfinished element names, responsibilities, diagram titles, and arrow labels can be empty strings. Required fields and structural references must still be present and valid.

An angled arrow's drawing-local `arrowLayouts` can set `bends.first` and `bends.second` independently. A bend with `free: true` uses both its `x` and `y` coordinates as an exact waypoint. A bend without that marker keeps the historical axis-constrained behavior. Omitted bends use automatic positions.

A diagram may store a `keyPosition` with the top-left `x` and `y` of its diagram key in drawing coordinates. If omitted, Archie places the key below the drawing, aligned to the right. Moving the key does not change its content or visibility.

### Bundled appearance

New models record one versioned theme: `archie-charcoal-amber-1`, `archie-slate-blue-1`, or `archie-paper-plum-1`. These versions use Archie's bundled icon set and the repository's licensed BIZ UDGothic Regular font. The older `archie-light-1` value stays readable: its palette follows the device preference at session open until a supplied theme is explicitly selected. Unknown theme versions are rejected.

A placement can specify optional `fill` (six-digit hex), `border` (solid, dashed, dotted), and `icon` (external-link, shield, cloud). An arrow can specify a `colour` (six-digit hex) in its drawing's `arrowLayouts` record, independently of `route` and `label`. Omitted appearance fields inherit the theme. The overrides change neither the shared definitions nor the same depiction on another drawing.

### Diagram details and key

Optional `scopeText` describes a drawing for readers without changing its structural `scope` reference. An authored drawing title is stored in `title`; `customTitle: true` protects it from renames of the owner. A relationship's local `arrowLayouts` record may also specify `lineStyle` (solid, dashed, dotted). Without it the relationship uses the active theme's style.

An optional `key` contains drawing-local `explanations` by stable notation identifier and a list of `notes`. The display derives samples from the whole rendered drawing. An explanation is retained even when its symbol is absent, so it reappears if that notation is used again. Explicit fill colours used on the drawing appear as swatches identified by `fill-` and six lowercase hex digits; their explanations are equally portable. Notes are shown separately from generated samples. User wording is plain text.

Current reader limits are 4 MiB UTF-8, 32 YAML nesting levels, coordinates within one million logical units of the origin, IDs of 1–128 characters, names of 1–4,096 characters and descriptions/labels of up to 16,384. Bytes beyond the size limit are rejected before YAML parsing. Duplicate mapping keys, non-unique IDs, broken references, aliases, anchors, explicit tags and invalid numeric coordinates produce a validation error. A saved document includes no filesystem paths, account state, selection, capabilities, history or session counters.


## Opening an existing file

Earlier version-1 files with the legacy bundled theme and omitted optional fields still open without rewriting the source. If the file is malformed, needs a newer model or theme version, or contains a broken reference, Archie leaves the current drawing open. If a candidate changes while a save or replacement decision is pending, Archie checks again before saving or switching.
