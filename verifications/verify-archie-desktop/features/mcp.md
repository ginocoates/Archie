# Local MCP and live authoring

## Sub-features

Explicit choice of model, inspection, sequential edits, live updates, Undo, structural and supporting diagrams, arrange and detach.

## How to get to it (user POV)

Use the desktop agent authorization flow on a disposable model. Launch the stdio agent through the desktop fixture; watch the canvas while it works. For an actual authoring task follow [Archie modelling](../../../skills/archie-modelling/SKILL.md).

## Driving it with real stdio MCP and Electron

Run desktop #33 to #38 configs. Verify the chosen model, first-save flow, visible action before the next command, saved result and operation order. Compare shared mutations such as label/shape movement with pointer editing.

## Gotchas

Use the app-mediated session, not a direct edit to YAML or a reducer call. Do not connect untrusted agent inputs to a real model.
