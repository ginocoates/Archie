---
status: accepted
---

# Group child arrows under a parent arrow

A system-to-system relationship can describe several container connections. Archie records the parent arrow of each child arrow explicitly, so the diagram can recover the author's grouping even when the arrows have different labels.

In the system context view, the parent arrow represents the interaction. Expanding a system subdues the parent arrow and reveals its connected child arrows. Selecting the subdued arrow offers **Connect to container**, which lets the author add multiple child arrows to different containers in that system. Collapsing back to the system context view shows the parent arrow again and retains the child connections for the next expansion.

The rule applies at each successive level of the C4 hierarchy. For example, a container-level child arrow can be the parent of an arrow from the component that performs the interaction.
