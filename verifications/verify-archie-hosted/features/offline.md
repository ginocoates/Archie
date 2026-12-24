# Offline editor, tab ownership and reconnect

## Sub-features

Cold offline shell, saved checkpoint and unsynced edits, reconnect, independent recovered copy, browser storage lifecycle and shell update.

## How to get to it (user POV)

Open a disposable hosted model, disconnect the test context, author and reload, then reconnect through the existing editor.

## Driving it with Chromium and IndexedDB

Use hosted #42/#43/#90 and `playwright.offline-shell-build.config.ts`. Check actual worker/cache state, visible branch and saved revision. Export the recovered copy when the app offers it.

## Gotchas

Draft recovery assumes the browser retains its data. A test provider or controlled network response is not proof of a live service.
