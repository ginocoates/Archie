---
status: accepted (amended by 0014-in-place-expansion-presentation-returns.md — presentation)
---

# Docked Studio replaces in-place expansion

The production editor adopts the Docked Studio presentation (see `design.md`, approved): a shape palette docks left, the model navigator docks right, and the diagram canvas sits between them. Either panel hides independently and the canvas takes back the space; Focus mode hides both and restores the previous combination; a compact View menu carries the panel toggles, Focus and the diagram key (zoom deferred). Three themes — Charcoal & Amber default — recolour the editor without changing symbol meaning.

This amends [Expand the C4 hierarchy in place](0003-expand-the-c4-hierarchy-in-place.md). ADR 0003's presentation — double-click expand, surrounding elements staying visible on the same canvas — is replaced by scoped-view navigation: each diagram is a specific, stable view (context, container, component), reached through labelled canvas drill actions, navigator entries and breadcrumbs, with the parent viewport restored and the drilled element highlighted on return. Navigation resolves actual view IDs; it never infers a view merely from an element's kind.

ADR 0003's model shape is kept: one container diagram per software system, one component diagram per container, each with a distinct stable ID. The self-contained-model rule of [Keep each model self-contained](0001-keep-each-diagram-self-contained.md) is also kept: views are units inside a model, and models remain the top-level unit of ownership.