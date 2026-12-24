---
status: accepted
---

# Use one undo history per model

For the first release, each model has one undo history in save order. One completed canvas action, such as dragging a container, adds one item. Undo reverses the latest saved edit by either author. The action label describes the edit that will be reversed.

Each MCP call that successfully changes a model adds one item to its undo history. This lets the author keep part of an agent's work. For example, when one call adds a container and a second connects it to another container, the first Undo removes the connection and the second removes the container.

Reading a model, rejecting a stale edit, or rejecting an edit aimed at an inactive diagram leaves the undo history unchanged.

Redo reapplies an undone edit from either author. A new edit clears the remaining redo history. Both histories live in memory while the app is open. Closing the app discards them. Reopening shows the saved model and starts fresh undo and redo histories on both web and desktop.
