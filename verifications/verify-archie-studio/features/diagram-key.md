# Diagram key

## Sub-features

Visibility, per-kind symbols, explanatory text, draggable position and export parity.

## How to get to it (user POV)

Select a blank area for Diagram properties and toggle Show diagram key. Select the key to edit its explanations and notes in Properties. Changes commit on blur. Drag it on the diagram and use File → Export to check output.

## Driving it with Playwright

Run the Studio key case and shared #27/#29 suites. Check the Diagram key region and current-view symbols, including Relationship. Check the key moves when the diagram pans, keeps a user-set position on reopen, and is present in exported output only when shown. Compare layout against the canvas.

## Gotchas

The editor no longer has an Edit Diagram Key button. Assert position relative to drawing content, not to the browser viewport.
