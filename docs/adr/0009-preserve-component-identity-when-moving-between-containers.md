---
status: accepted
---

# Preserve a component’s identity when moving it between containers

## Context

An architect may move responsibility for part of an application from a web app to a background worker. The component may already have a code view, appear in dynamic diagrams, and participate in relationships detailed by parent and child arrows.

## Decision

An architect or an agent can move an existing component to another container in the same model. Its identity, code view, and relationships survive the move. Drawings that reference the component continue to reference it under its new container.

## Consequences

The author can reorganise the design without recreating the component or reconnecting its relationships. A move can change which container boundaries a relationship crosses. Archie identifies any relationship detail that needs the author’s review as a result.
