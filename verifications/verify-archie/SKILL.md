---
name: verify-archie
description: Verify Archie across the browser editor, desktop, MCP and private hosting. Use for a full-app sweep, release evidence, or choosing a user-path check for a feature.
---

# Verify Archie

## Launch

Pin the candidate with `git rev-parse HEAD` in a separate worktree. Use the Node version in `.nvmrc`, pnpm 11.1.1 and a native C compiler. At the repo root, run `pnpm install --frozen-lockfile` and, if Chromium is not installed, `pnpm exec playwright install --only-shell chromium`. Use the harness for each surface; it provisions the required fixtures and starts the actual app instead of reusing a developer server.

## Doctor

Run `node --version`, `pnpm --version`, `git status --short` and `pnpm run verify:web --help`. Record the surface, candidate, OS and browser/Electron version. For rendered cases, the editor and expected fixture must appear on the canvas before input. Treat failure before that assertion as a setup failure until diagnosed. Do not infer that an HTTP 200 means the editor is ready.

## Drive

| Surface | Proof path |
| --- | --- |
| Shared browser editor and local browser models | [Editor feature map](features/README.md) |
| Docked Studio, menus, keyboard and narrow layout | [Verify Archie Studio](../verify-archie-studio/SKILL.md) |
| Desktop, file authority and real stdio MCP | [Verify Archie Desktop](../verify-archie-desktop/SKILL.md) |
| Private hosted models, reconnect and recovery | [Verify Archie Hosted](../verify-archie-hosted/SKILL.md) |

For a full sweep, use every row and run the following independently so a failure does not skip later checks:

```sh
pnpm run lint
pnpm run format:check
pnpm run typecheck
pnpm run test:pre-commit
node --import tsx --test packages/model/test/*.test.ts apps/web/test/*.test.ts
node --import tsx --test $(find tests/acceptance -maxdepth 1 -name '*.test.ts' ! -name desktop-quit.test.ts ! -name desktop-library-persistence.test.ts | sort)
```

Desktop quit and cold-file tests are in the desktop skill. Run core checks on the exact candidate; distinguish unit evidence from a user's journey. For release acceptance, drive all six exercises on one authored model using the [release journey map](features/release.md). Separate a local functional pass from acceptance of release targets, target-platform packages and a deployed service.

## Evidence

Keep a ledger under `.scratch/verification/<run-id>/` with case, surface, build, OS, command, outcome and artifact. Use PASS / FAIL / BLOCKED / NOT RUN, and list all applicable skipped cases. Capture exact before and after positions or persisted values, alongside screenshots/traces for visual issues. Do not close a ticket unless its checks and signoffs pass at its stated scope. Do not count a probe, a rerun with weakened assertions, or a mock as proof for a real target.

## Cleanup

Use the owning runner's teardown. Stop only resources started by this run. Copy screenshots, reports and logs to the run's evidence directory before removing scratch worktrees or rerunning a suite that overwrites them. Check evidence still exists afterward.
