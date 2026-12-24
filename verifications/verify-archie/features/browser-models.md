# Standalone browser models

## Sub-features

Create, open local, save/reopen, IndexedDB refresh, recovery and portable handoff.

## How to get to it (user POV)

Start with **Create model** or **Open local file**. Use **File → New Model**, **Browser models…** and **Export → Editable model…**; exercise the unsaved-changes decision as well.

## Driving it with Playwright

Run `pnpm run verify:web browser-models portable-open web-file-save-target web-file-open`. Confirm the reopened model title, contents and editability; check downloaded/imported YAML and the restored browser model in the same profile.

## Gotchas

A successful fixture inject is not a real File Open. Same-profile refresh and cold reopen are different; permissions and IndexedDB may differ across browser profiles.
