# Panels

## Sub-features

Dock visibility, resizing, focus mode, context-menu dismissal and the narrow layout.

## How to get to it (user POV)

Use the View menu. Drag a dock edge to resize. Click a shape to inspect Properties; click a blank area to inspect Diagram properties. Right-click a shape or in the navigator to open its actions; click outside to dismiss.

## Driving it with Playwright

Run the Studio suite and shared menu suites from the skill. Use the Shape palette and Model navigator aside labels and Drawing canvas label. Verify each dock can hide independently, focus mode restores the prior combination, resize stays constrained and remembered, and the canvas takes the remaining viewport. Check click-away and Escape without an outstanding gesture.

## Gotchas

At narrow widths use the narrow suite's controls. Dragging the dock is not the same as zooming the page. Record the CSS viewport and before/after width.
