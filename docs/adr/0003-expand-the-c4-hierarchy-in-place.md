---
status: accepted (amended by 0013-docked-studio-replaces-in-place-expansion.md; presentation restored by 0014-in-place-expansion-presentation-returns.md)
---

# Expand the C4 hierarchy in place

A new model opens in the system context view. The author drags context elements onto the canvas and can expand any software system in place to define its containers. Expanding a container reveals its components for editing. The surrounding elements stay visible so the author can follow relationships while moving between levels of detail.

From a single context diagram that includes two software systems, the author can double-click either software system and model its internals. Each software system has one container diagram, each container has one component diagram, and each component has one code diagram. Drilling down to an empty level lets the author begin drawing there.

Expansion also supports authoring an incomplete design. The author can expand a newly placed system and start adding the containers they already have in mind.

On expansion, the system appears as a labelled boundary around its containers. The author continues editing on this canvas with the surrounding system context visible. This also applies when the author adds detail to a relationship. For example, a person’s interaction with a system can be detailed by a connection to a container inside it. Each authored relationship keeps its own endpoints and description across expansion and collapse.

When expansion temporarily moves surrounding elements, collapsing the boundary restores their prior positions. If the author deliberately repositions an element while expanded, collapse preserves that edit.

## Presentation to explore

Moving nearby elements aside is the preferred approach to try when expansion needs more room. For relationship display and authoring, see [Group child arrows under a parent arrow](0004-group-child-arrows-under-a-parent-arrow.md).
