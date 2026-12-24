---
status: accepted
---

# Transfer models between desktop and SaaS by export and import

For the first version, an author can export a model from desktop Archie and import it into their SaaS account, or transfer it in the other direction. The export preserves the C4 hierarchy, relationships including parent and child arrows, and the authored layout.

Import creates an independent model at the destination. Later edits apply only to the copy being edited. This keeps transfer simple and lets the author decide when to share another snapshot.

On desktop, the author chooses a file location on first save. Once a model has a file, each completed canvas or MCP edit automatically saves to that file. Opening an existing file uses its current location. Save As writes a separate copy.

If another program changes the open file on disk, Archie pauses autosave. The author can load the disk version or save the work currently open in Archie as a separate file. Both versions remain available until the author chooses.

A newer release can open supported older files with their diagrams and authored layouts intact. If the current release cannot preserve all the content in a file, Archie explains the incompatibility before any write and leaves the original file untouched. This also applies when autosave is enabled.

Removing a model from the desktop local library forgets its entry and preserves the file at its existing path. On the web, deleting a hosted model requires confirmation identifying the model and the diagrams that will be removed from the account.
