# Desktop authoring parity

## Sub-features

Views, connectors, appearances, notes, geometry, exports, keyboard and large models.

## How to get to it (user POV)

In the installed desktop UI, author via palette, canvas, navigator, Properties, and File → Export. Move and edit real shapes with pointer and keyboard.

## Driving it with Electron and Playwright

Run desktop shapes, history, hierarchy, code/components, #18 through #29 and #48 configs, then spot-check exact packaged rendering and download bytes. Compare with the same feature on the browser using the same fixture.

## Gotchas

A shared React component does not prove the Electron user path. Record focus return at actual native dialogs, text input composition, 200% zoom, and assistive technology separately.
