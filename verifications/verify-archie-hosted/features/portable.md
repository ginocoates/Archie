# Editable handoff

## Sub-features

YAML import and duplicate independence, offline export, desktop → hosted → desktop handoff.

## How to get to it (user POV)

Use hosted import/copy controls and desktop Save As/open on the same synthetic model. Keep original and imported copies separate.

## Driving it with Chromium and Electron

Use hosted #44/#46, desktop #44/#46 and local #45. Compare the persisted file or editable snapshot, including nested and supporting diagrams.

## Gotchas

A similar PDF or image does not prove an editable YAML round trip. Include old and invalid-file behavior in the relevant local/desktop runs.
