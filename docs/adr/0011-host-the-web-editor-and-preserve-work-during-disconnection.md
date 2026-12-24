---
status: accepted
---

# Host the web editor and preserve work during a disconnection

## Context

Archie offers a local desktop app for offline work and a web editor that stores models in an individual account. A connection can drop while a web author is working on an open model.

## Decision

Archie operates the web service for v1. Customer-operated web deployments are outside this release.

An engineer can sign up independently, sign in, create a private model, and begin drawing. An account holder can recover access to their account.

An author can continue editing in the open browser tab during a disconnection. The editor distinguishes pending edits from edits saved to the account. When the connection returns, Archie saves the pending work if the stored model is still at the revision on which the author was working.

If the author closes the tab before connectivity returns, reopening Archie in the same browser recovers the pending edits and identifies what still needs to reach the account. Undo and Redo start fresh for the new session.

## Consequences

If the stored model has changed, the author can preserve the work in the open tab as a separate model. The stored version and the author's pending work both remain available when resolving the conflict. The desktop app continues to support starting and completing a session entirely offline.
