# C4 model and supporting views

## Sub-features

Context, landscape, containers, components, code, dynamic, sequence, deployment and instances; shared facts; relocate, remove from drawing and delete from model.

## How to get to it (user POV)

Use the Shape palette, drill badges and Breadcrumb. Open the relevant **New …** command from the model navigator context menu, then edit shapes and supporting views.

## Driving it with Playwright

Run the shared runner projects `hierarchy hierarchy-nav archie-18 archie-19 archie-20 archie-21 archie-62 archie-65 archie-66 archie-67 archie-68 archie-79 archie-80`. Also run rendered `components`, `code`, `archie-12` through `archie-17` using the corresponding configs under `tests/acceptance/`. Check active drawing, scope, shared identity, view-local placements and resulting references.

## Gotchas

Use deliberate drill handles or a card body; double-clicking a name can be inline editing. Adding an inherited depiction must not change element ownership.
