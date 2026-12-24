---
status: accepted
---

# Give view removal and architecture deletion distinct scopes

## Context

An author can use the same container in a dynamic diagram and in deployment diagrams for two environments. Simplifying the dynamic drawing and retiring the container have different effects on the architecture.

## Decision

People on the canvas and agents using MCP can explicitly choose the scope of removal. Removing the container from the dynamic diagram removes its participation in that drawing. Its definition, appearances in other views, and deployment instances remain available.

Deleting the container from the model presents the affected diagrams, relationships, dynamic interactions, and deployment instances for review. On desktop, an agent asked to delete the element can review that impact and confirm through MCP. On confirmation, Archie removes the element and its affected references together. One undo restores the entire change.

For a system or container, the review includes all owned descendants, their structural diagrams, and references affected by removing them. Deleting an element from a supporting diagram leaves the other participants in that diagram intact. Undo of a confirmed model-wide element deletion restores the hierarchy, diagrams, references, and layouts as one edit.

Deleting a parent arrow alone removes its grouping. Its surviving child arrows become independent relationships and retain their endpoints, labels, layouts, and any detail of their own. Undo restores the parent arrow and its grouping.

## Consequences

Authors can simplify a drawing while other views continue to describe the same architecture. An architecture-wide deletion can change several drawings at once, so its impact must be visible before confirmation. Undo must recover the affected content across those drawings, including its authored layout.
