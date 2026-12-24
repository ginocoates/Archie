# Theme and drawing style

## Sub-features

Default Charcoal & Amber, switching/reload, model-wide font size/style and Inked drawing, shape and note overrides.

## How to get to it (user POV)

Use View → Theme, View → Font → Style/Font Size and View → Drawing style. Change a selected shape or note's appearance in Properties.

## Driving it with Playwright

Use the Studio theme case and shared #26/#29 suites. Assert the changed theme on reload, then drill to another diagram and reopen the same model to prove the drawing style and font. Check custom colour after theme change and verify PDF/PNG side effects rather than relying on a menu checkmark.

## Gotchas

A saved appearance override is model data; the editor theme selection is a UI preference. Keep the browser profile constant when proof requires persistence, not when proving the fresh default.
