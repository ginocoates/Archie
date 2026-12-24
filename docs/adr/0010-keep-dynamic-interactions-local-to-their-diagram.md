---
status: accepted
---

# Keep dynamic interactions local to their diagram

## Context

The same two participants can appear in a structural diagram and a dynamic diagram. A dynamic diagram can show several steps between those participants, each with its own label and position in the interaction order.

## Decision

Participants can refer to shared architectural elements. Each dynamic diagram owns the interactions its author draws. An author can add, label, order, or remove a step independently of any arrow on a higher-level diagram.

## Consequences

An author can draw distinct interaction steps even when the structural diagram has no arrow between their participants. Editing either step affects that dynamic diagram. Renaming a shared participant still updates its name wherever it appears.
