---
name: verify-archie-hosted
description: Verify Archie's private hosted library, browser offline/reconnect, portable copies and isolated restore with the app's real web server and a disposable database.
---

# Verify Archie Hosted

## Launch

Build the pinned candidate with `pnpm --filter @archie/web run build`. Use Docker with the `postgres:16-alpine` image present locally. Do not supply production credentials. The Playwright global setup starts a fresh loopback identity provider, Next server and uniquely named disposable Postgres, applies repo migrations and grants, and seeds a private model. The offline-shell suite starts its own local server. No upstream identity service is contacted in this harness.

## Doctor

Check `docker info`, `docker image inspect postgres:16-alpine --format '{{.Id}}'` and `test -s apps/web/.next/BUILD_ID`. The first cases in #39 must reach the signed-out landing page and then the expected private library after fixture sign-in. The setup also waits for “Your architecture models” on the configured origin and “Private accounts are unavailable” on the incomplete test origin. Do not run against an arbitrary `localhost:3000` or an existing browser profile.

## Drive

Pick a journey from the [feature map](features/README.md). For local functional coverage, from the repo root:

```sh
for suite in private-accounts hosted-models hosted-deletion hosted-offline-recovery hosted-reconnect-copy portable-handoff-hosted portable-roundtrip-hosted browser-storage-recovery; do
  ./node_modules/.bin/playwright test --config "tests/acceptance/playwright.${suite}.config.ts"
  printf '%s exit=%s\n' "$suite" "$?"
done
./node_modules/.bin/playwright test --config tests/acceptance/playwright.offline-shell-build.config.ts
./node_modules/.bin/playwright test --config tests/acceptance/playwright.hosted-database-restore.config.ts -g 'restore a consistent private model'
```

The last command proves restoring consistent disposable data, not safe return to service. Prove release cutover, rollback, operational alerting, load and provider integration only under a separately authorised release exercise. Use the [restore runbook](../../docs/hosted-restore.md) and [qualification matrix](../../docs/release/v1-qualification-matrix.md). Do not change live data or release gates while verifying.

## Evidence

Record browser/build, local vs deployed, test-provider boundary, Postgres/image version and whether the browser really went offline. For recovery record persisted revision, visible recovery state and exact editable copy bytes. Verify side effects, not screenshots alone. Use sanitized local artifacts; omit session cookies, DSNs, account secrets, private model content and real user paths from published evidence.

## Cleanup

Use the suite's finalizer to stop only its app processes and dispose of its own container and profiles. Keep the run ledger and sanitized artifacts under `.scratch/verification/<run-id>/`; confirm that evidence survived teardown.
