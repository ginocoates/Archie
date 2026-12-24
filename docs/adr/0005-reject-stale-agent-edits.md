---
status: accepted
---

# Reject stale edits to a model

Canvas edits on both platforms and MCP edits on desktop refer to the revision of the model their author read. Archie checks that revision and applies the edit in one atomic operation. Every saved model change advances the revision. If two edits use the same base revision, the first save succeeds. Archie rejects the stale edit and reports a conflict so its author can review the current model before trying again.

The check covers the whole model. A saved change to one element can therefore invalidate a pending edit to a different element. The choice of version identifier remains open.
