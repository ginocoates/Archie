---
status: accepted
---

# In-place expansion presentation returns

The expanded scoped view draws inside its scope's labelled boundary with one level of read-only parent context visible: the parent elements render as dim ghosts inside the boundary so the author can follow relationships while working at a deeper level. This restores the in-place presentation of [Expand the C4 hierarchy in place](0003-expand-the-c4-hierarchy-in-place.md).

This amends the presentation of [Docked Studio replaces in-place expansion](0013-docked-studio-replaces-in-place-expansion.md) while keeping what it decided. ADR 0013's navigation skeleton stays: stable scoped-view IDs, breadcrumb ancestors, navigator entries and the docked-studio panels. ADR 0003's model shape stays: one container diagram per software system, one component diagram per container, one code diagram per component, each with a distinct stable ID, and drilling down to an empty level lets the author begin drawing there. The self-contained-model rule of [Keep each model self-contained](0001-keep-each-diagram-self-contained.md) is also kept.

Authoring the hierarchy follows the editor's direct-manipulation model. Clicking a palette shape places the element immediately with a kind-based default name and no add dialog; adding an expandable element creates its child view in the same undoable change. Double-click navigates into a child view, and creates one for a legacy element that lacks it, rather than opening a form. The Arrow tool commits a relationship immediately; its label, protocol and identifier are edited afterwards. Code views are the hierarchy floor and ship empty in this change; authoring them lands with a later ticket.