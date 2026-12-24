---
name: verify-archie-studio
description: "Verify Archie’s Docked Studio: palette, navigator and Properties docks, menus, navigation, theme, focus, zoom and diagram key. Use for keyboard, pointer and layout regression checks."
---

# Verify Archie Studio

## Launch

Use the isolated setup in [Verify Archie](../verify-archie/SKILL.md). Run `pnpm run test:rendered:studio` from the repo root. The pretest hook builds the production editor; Playwright starts it at 32192 and launches the order-platform fixture at 32193. For a repeat after that build, run `./node_modules/.bin/playwright test --config tests/acceptance/playwright.studio.config.ts`. Also use `pnpm run test:rendered` for the 525-pixel narrow layout. For Electron parity, use [Verify Archie Desktop](../verify-archie-desktop/SKILL.md).

## Doctor

Confirm 32192 and 32193 are unused before starting. The Studio suite's first assertion must find the System context heading and the seeded order platform card. A missing dock below the responsive cutoff does not prove a regression; record the CSS viewport.

## Drive

Start with the [feature map](features/README.md). Use **View** to access dock, zoom, font, theme and focus controls. Verify keyboard navigation and real pointer clicks; don't substitute one for the other. Use the canvas drill badge and Breadcrumb, then repeat the navigation through the Model navigator. Select the database card; fill `Technology` in Properties and Tab out, then check the updated label on the canvas. Changes do not require Apply. Run the shared browser suite projects `archie-27 archie-70 archie-71 archie-81` for the key and context-menu regressions.

## Evidence

Record start and end geometry for dock resize, canvas fill, menu anchoring, zoom and pan. Check the position and visibility of the diagram key and title before and after pan, navigation and export. Separate a persisted theme from model-wide drawing style and font. Check pointer and keyboard focus, active drawing and selected card separately. Studio failures write screenshots and traces to `.scratch/verification/archie-57/rendered/`; copy them to a run-specific directory before another test overwrites them.

## Cleanup

Use Playwright's owned-server teardown. Never restart or stop the user's editor to release a verification port. Verify that the evidence remains after teardown.
