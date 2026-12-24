---
status: accepted
---

# Keep each model self-contained

A model is the top-level unit of ownership for its C4 architecture. The author creates and opens models directly. Each model contains the system context, container, component, and code levels, with navigation between levels inside the model. Separate models can document different architectures or alternatives independently.

Within a model, an author can create a new element or place an existing one on another diagram. Placing an existing element preserves its identity, so a rename appears in every diagram that uses it. Element duplication is outside v1, including duplication of a parent and its contents.

## Consequences

An edit to one model leaves other models independent. If two alternatives contain the same system, they maintain their own copies of its description. Navigation between C4 levels stays within the model.
