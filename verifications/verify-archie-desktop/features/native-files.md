# Native files, library and quit

## Sub-features

First launch, New/Open, Open Recent, Save/Save As, autosave, external file updates, failed save, dirty quit and cold reopen.

## How to get to it (user POV)

Open macOS/Windows/Linux Archie from the installed package; use **Create model**, **Open local file** and the **File** menu. Use an isolated test path with spaces and Unicode.

## Driving it with Electron and OS UI

Run `test:desktop-files`, #6 desktop files, #6 paired library, desktop quit and desktop #30/#31. Then use the installed checklist: actual native picker and OS Open With, confirm true process exit then reopen stable editable contents.

## Gotchas

Injected picker replies and an app-level offline toggle are not whole-OS offline or physical picker evidence; record exactly what occurred.
