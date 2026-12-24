---
name: verify-archie-desktop
description: Verify Archie's Electron editor, offline desktop files and OS integration, and desktop stdio MCP authoring against an isolated candidate.
---

# Verify Archie Desktop

## Launch

Use the clean candidate and setup in [Verify Archie](../verify-archie/SKILL.md). Run `pnpm --filter @archie/desktop run build`. For the paired #6 library suite also build `@archie/web`. Desktop fixtures launch the built Electron main with a fresh user-data directory and throwaway files. For an installed run, use the exact candidate installer on each authorised OS and the [installed operator record](../../tests/acceptance/installed-desktop-verification.md).

## Doctor

Run `test -s apps/desktop/dist/main.cjs`, check `node -p "require('electron/package.json').version"`, and list a desktop config's cases with `./node_modules/.bin/playwright test --config tests/acceptance/playwright.agent-session-desktop.config.ts --list`. Verify that the opened model is the test copy. For a package, record SHA-256, OS, architecture, filesystem, signature/installer identity and whether the Electron process or an actual OS dialog is being driven.

## Drive

Use the [feature map](features/README.md). For the broad automation pass:

```sh
node --import tsx --test apps/desktop/test/*.test.ts tests/acceptance/authoring-authority.spec.ts
node --import tsx --test tests/acceptance/desktop-quit.test.ts tests/acceptance/desktop-library-persistence.test.ts
for config in tests/acceptance/playwright.*desktop*.config.ts tests/acceptance/playwright.desktop-and-browser-library.config.ts; do
  ./node_modules/.bin/playwright test --config "$config"
  printf '%s exit=%s\n' "$config" "$?"
done
```

Keep all outputs, not just the last exit code. The desktop config glob includes shared rendering, native file workflows, roundtrips and actual stdio MCP. Run the graphical installed checklist separately; headless Electron does not verify native pickers, file associations, screen-reader or OS high contrast. Do not substitute a real user's current profile.

## Evidence

Record per-case command, exact build/version and before/after YAML or file bytes, plus screenshots of relevant rendered state. For MCP prove the expected canvas mutation and Undo behavior, not just a successful tool reply. Record whether picker responses, app internet status or OS entry points were injected or real. Keep test logs and `.scratch/verification` artifacts by run; record inaccessible OS/volume combinations as BLOCKED.

## Cleanup

Let fixtures quit Electron and remove their temporary profiles; verify only their processes exited. Preserve evidence folders and copied manifests. For a packaged run remove only packages, mounts and profiles created for the check.
