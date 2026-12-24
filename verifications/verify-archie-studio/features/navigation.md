# Navigation

## Sub-features

Drill badges, scoped child diagrams, navigator select or jump, breadcrumb return and selection.

## How to get to it (user POV)

Drill from a card, double-click a navigator element to locate it in its immediate parent, and use Breadcrumb to return. Single-click a navigator item to highlight it when present.

## Driving it with Playwright

In the Studio suite open Order platform containers. Drill into Storefront and confirm its heading and child cards. Return via Breadcrumb and check both viewport and highlight restoration. Compare the navigator's current view with the selected shape. In the shared #62/#68 runs, verify correct hierarchy and diagram-local placement.

## Gotchas

Double-click the body rather than the name when the intended action is navigation; the name is an inline editing target. Use a visible drill badge to avoid Playwright scrolling the current viewport before clicking.
