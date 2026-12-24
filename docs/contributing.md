# Contributing to Archie

Pull requests are welcome. Describe the behaviour you changed and how you verified it. Include a screenshot when the change affects the editor's appearance. Read the [repository instructions](../AGENTS.md) for the branch and commit conventions.

Follow the [setup instructions](../README.md#build-and-run-locally) for Node.js, pnpm, and build prerequisites. From the repository root, run the checks that cover your change.

```sh
pnpm run check
pnpm run test:model
pnpm run test:desktop-files
pnpm run test:desktop-quit
pnpm run test:authoring
```

The authoring tests cover the shared editor, desktop and web model handling, and portable-file transfer. Use the [verification guide](../verifications/verify-archie/SKILL.md) to choose browser, desktop, MCP, or hosted checks. Use the [installed desktop checklist](../tests/acceptance/installed-desktop-verification.md) to test a packaged build.

## Verify a web ticket

Run the ticket-specific checks and relevant regressions together:

```sh
pnpm run verify:web new-shape-drag canvas-gestures hierarchy
```

The runner rebuilds the current worktree once, starts one production web server and the required fixture servers, runs headless Chromium, and reports pass/fail and elapsed time per suite. It stops its servers on exit. Run it again after changes to rebuild and restart. Use a separate worktree from the live development server. Set `ARCHIE_VERIFY_PORT` to a free starting port if another isolated run is using the default. The runner will not use an existing process that might be serving a different revision.

Use `--help` to list suites. For a failing test, add `--grep "<test name>" --max-failures 1`; remove both flags for the final regression pass. Screenshots and traces are saved on failure under `.scratch/verification/shared-web/`. Capture success screenshots separately for tickets that change visuals. Run applicable desktop, model and quality checks separately; this command covers rendered web suites.

To add a suite, register its spec and optional YAML fixture in [web-suites.mjs](../tests/acceptance/support/web-suites.mjs). For worker-backed tests, use [the shared wire helper](../tests/acceptance/support/model-wire.ts): install it before navigation, capture `wireBaseline` before the click or drag, then wait for the matching worker reply with `editSettled` or `placementSettled`. Use `attachWireOnFailure` to capture the log without adding output to passing tests.

## Check a change

From the repository root, use Node.js 22.23.1 (`.nvmrc`) and pnpm 11.1.1. Install the locked dependencies and run the full check.

```sh
pnpm install --frozen-lockfile
pnpm run check
```

| Command | What it does |
| --- | --- |
| `pnpm run lint` | Checks JavaScript, TypeScript, React hooks and tests with ESLint. Warnings fail the check. |
| `pnpm run format:check` | Reports production source and configuration files that need Prettier. |
| `pnpm run format:write` | Applies Prettier. Review the resulting diff before staging. |
| `pnpm run typecheck` | Checks the production TypeScript workspace. |
| `pnpm run check` | Runs lint, format verification and type checking in order. |
| `pnpm run check:staged` | Formats staged files, then runs ESLint on staged source. |
| `pnpm run test:pre-commit` | Exercises the hook in disposable Git repositories. |

A normal `pnpm install --frozen-lockfile` installs the Husky pre-commit hook. Prettier rewrites staged JavaScript, TypeScript, CSS, JSON and YAML and includes those fixes in the commit. ESLint still blocks JavaScript and TypeScript violations and reports the file and rule. The hook keeps unstaged edits out of the commit, including edits in partly staged files. For automation, set `HUSKY=0` during installation and run `pnpm run check` separately. After installation the checks run offline.

Prettier covers maintained JavaScript, TypeScript (including JSX and TSX), CSS, JSON and YAML. Portable fixtures, approved records under `docs/` and `features/`, and dependency lockfiles are excluded from formatting. Both tools skip generated declarations, dependencies, caches, vendor directories and build outputs.
