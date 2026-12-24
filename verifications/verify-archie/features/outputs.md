# Keys, lint, export and model size

## Sub-features

Diagram Properties, editable key, lint, SVG/PNG/PDF, multi-page model PDF, and large-model navigation or edit/save.

## How to get to it (user POV)

Use **Show diagram key** in Diagram properties; select the key to edit explanations and notes in **Properties**. Use **File → Export → Diagram…** or **Model PDF…**.

## Driving it with Playwright

Run shared projects `archie-27 archie-28 archie-29 archie-48`. In #29 use **Prepare export** and save the result; inspect files, page count and order, verify non-empty diagrams, clipping, fonts, key, title and spacing. In #48 compare active drawing size separately from model size and reopen edited bytes.

## Gotchas

Do not equate an enabled export button with rendered bytes. Treat actual browser print, OS fonts and signed package validation as distinct from Chromium automation.
