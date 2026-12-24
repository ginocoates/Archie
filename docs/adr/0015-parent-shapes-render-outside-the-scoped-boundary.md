---
status: accepted
---

# Parent shapes render outside the scoped boundary

When an author drills into a scoped view, the parent shapes render entirely outside its labelled boundary: a parent shape whose card would overlap the boundary is displaced along the axis of least penetration until it clears with a small gap, so the nested view reads as "this level's parts inside, the parent context outside." The hierarchy scenarios already require the outside reading ("Data Store A is visible outside that boundary"); this amends the "ghosts inside the boundary" sentence of [In-place expansion presentation returns](0014-in-place-expansion-presentation-returns.md) and retires the #8 plan's tolerated-overlap rule. The displacement is presentation-only — the model keeps each element's authored placement, so going up and back in never drifts positions.