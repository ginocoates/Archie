# Canvas editing, connectors and notes

## Sub-features

Pointer and keyboard authoring, group movement, property blur, note editing, shapes and arrow labels/routes, Undo and Redo, appearance and fonts.

## How to get to it (user POV)

Use **Shape palette** and **Properties**. Select a shape, arm Arrow, choose the target, then change the route in Properties. Add **Sticky note** from the palette; edit it inline or in Properties.

## Driving it with Playwright

Run shared projects `archie-22 archie-23 archie-24 archie-25 archie-26 archie-58 archie-70 archie-71 archie-77 archie-78 archie-81 archie-202`, plus the rendered shapes and history configs. Assert the labelled path and correct endpoints after movements; prove saved/reopened positions and one Undo per committed edit where available.

## Gotchas

Do not infer diagram correctness from path counts. Test free endpoints and docking, route controls, label movement on shape drag, overlap and hit targets. Use a fresh model for each mutation test.
