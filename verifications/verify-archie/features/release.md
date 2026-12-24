# Full release journeys

## Sub-features

The [six release exercises](../../../docs/specs/archie-v1.md#end-to-end-release-acceptance) test the combination of workflows, not another version of the individual suites. Record candidate, target, model digest and status for each row:

| ID | User entry point | Observable proof |
| --- | --- | --- |
| REL-1 | Blank desktop model, live stdio MCP and human editor | Context to code; correct related shapes; intentionally blocked content is visible after rearrangement and still editable on reopen. |
| REL-2 | Navigator creates supporting views on that model | Two landscapes, both dynamic styles, two deployment environments. One rename propagates while local labels, colours, order and positions survive. |
| REL-3 | Desktop agent panel, navigator and Edit menu | Switching active drawing blocks the old pending edit; no unrelated write. Disconnect, continue editing manually, Undo/Redo returns the expected model bytes or semantic state. |
| REL-4 | Canvas, diagrams and navigator deletion controls | Align, expand/collapse, move a component and its code, inspect and confirm deletion; Undo restores identities, relationships and geometry. |
| REL-5 | File menus on desktop and hosted web | Same editable model goes there and back; a copy edit does not mutate the source. Inspect SVG, PNG and PDF including intentionally retained lint finding. Whole-model PDF has one page for each independently counted populated diagram and excludes editor-only controls. |
| REL-6 | External file update, Save As and browser offline/reconnect | Both desktop versions survive; browser retains and can export or reconcile pending work without replacing the other writer’s changes. |

## How to get to it (user POV)

Start from an approved brief in a clean installed app. Pass the model authored in each exercise into the next; take a disposable clone if a destructive check needs an independent branch. Open that editable model through the supported hosted browser during handoff and recovery.

## Driving it with the release checklist

Use the linked product spec for the full scenario details and the [qualification matrix](../../../docs/release/v1-qualification-matrix.md) for named targets. Record installed OS actions and actual deployed checks separately from local runs. Evidence must include both persisted and visible results.

### Isolated preflight

Build the candidate as described in [Verify Archie](../SKILL.md). The hosted fixtures require Docker and use a disposable PostgreSQL database and loopback identity provider. Run these suites from the repository root. They cover parts of the release journey in isolation.

```sh
mkdir -p .scratch/release-roundtrip
export ARCHIE_46_NATIVE_INPUT="$PWD/.scratch/release-roundtrip/diagram-native.archie.yaml"
export ARCHIE_46_WEB_OUTPUT="$PWD/.scratch/release-roundtrip/diagram-returned.archie.yaml"
pw=node_modules/.bin/playwright
"$pw" test --config tests/acceptance/playwright.portable-roundtrip-desktop.config.ts --grep 'native Save As'
"$pw" test --config tests/acceptance/playwright.portable-roundtrip-hosted.config.ts
"$pw" test --config tests/acceptance/playwright.portable-roundtrip-desktop.config.ts --grep 'fresh offline desktop'
shasum -a 256 "$ARCHIE_46_NATIVE_INPUT" "$ARCHIE_46_WEB_OUTPUT"

for suite in external-file-desktop save-recovery-desktop agent-session-desktop agent-order-desktop structural-mcp-desktop supporting-mcp-desktop arrange-mcp-desktop; do
  "$pw" test --config "tests/acceptance/playwright.${suite}.config.ts"
done
for suite in hosted-offline-recovery hosted-reconnect-copy; do
  "$pw" test --config "tests/acceptance/playwright.${suite}.config.ts"
done
pnpm run verify:web component-relocation remove-depiction selection-layout appearance diagram-key diagram-lint diagram-export model-tree navigator-placement ancestor-context
```

## Gotchas

Record a failed, blocked or unrun row even when adjacent tests pass. Independent fixtures establish individual behaviours but do not prove the continuous run. Do not treat local smoke timings as accepted load, cost, recovery or accessibility evidence.
