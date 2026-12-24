# Feature map

This map covers the shared editor and standalone browser. For the installed app or a signed-in hosted library, use the matching surface skill. For feature-level expected outcomes and all scenario rows, use the [acceptance index](../../../features/README.md).

- [Standalone browser models](browser-models.md)
- [C4 model and supporting views](c4-model.md)
- [Canvas editing, connectors and notes](editing.md)
- [Keys, lint, export and model size](outputs.md)
- [Full release journeys](release.md)

## Run the browser inventory

From the repository root, set a fresh evidence directory and choose a vacant loopback range. Bash or Zsh:

```sh
pnpm run verify:web --help
suites=$(node --input-type=module -e "import { webSuites } from './tests/acceptance/support/web-suites.mjs'; console.log(Object.keys(webSuites).join(' '))")
ARCHIE_VERIFY_PORT=33686 pnpm run verify:web $(printf '%s\n' "$suites" | tr ' ' '\n')
```

The runner builds once. Afterwards invoke Playwright directly for the older configs not included in the inventory: `playwright.config.ts`, `playwright.studio.config.ts`, `playwright.shapes.config.ts`, `playwright.history.config.ts`, `playwright.components.config.ts`, `playwright.code.config.ts` and `playwright.{relationship-tracing,landscape-diagrams,numbered-dynamic-diagrams,sequence-diagrams,deployment-diagrams,deployment-instances}.config.ts`. Use one `./node_modules/.bin/playwright test --config tests/acceptance/<config>` per suite; preserve the exit code and output for each. Do not run fixed-port configs concurrently. The paired browser/Electron library config belongs to the desktop skill. Old screenshots and probes are diagnostic only; label them separately if run. Check live menus and new features against the feature map even when an older suite is green.
