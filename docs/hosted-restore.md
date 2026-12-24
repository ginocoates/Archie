# Hosted model restore and rollback rehearsal

**TL;DR:** Restore to a separate PostgreSQL database and compare an owner’s model with the saved snapshot and receipt. Check another account and a signed-out visitor cannot reach it. Keep the restored database out of writable service until the commit-epoch gate and rollback compatibility are verified.

## Run the rehearsal

From the Archie root, with Docker running, `postgres:16-alpine` already loaded, and Playwright Chromium installed:

```sh
pnpm install --frozen-lockfile
pnpm --filter @archie/web run build
pnpm exec playwright test --config tests/acceptance/playwright.hosted-database-restore.config.ts
```

The fixture starts a disposable loopback identity provider and PostgreSQL container. It seeds synthetic private accounts, saves a model edit, uses `pg_dump` and transactional `pg_restore` into a second database, and starts the same web build against that database. It checks:

- The backup restores the exact owner-readable model at revision 1. A later edit remains in the source at revision 2 and is absent from the restore.
- The second authenticated account cannot read or write that model. A signed-out read returns the same not-found response.
- Rechecking a saved request returns its original receipt without changing the restored revision or model.

Use the same command with `ARCHIE_49_CHECK_CUTOVER=1` to include the fail-closed cutover gate. It checks a pending edit from before the restore against the restored base revision using a fresh recovery grant. This gate is expected to fail while the commit epoch is missing; a routine restore pass does not clear it.

The database container and dump are removed by the test fixture. No real backup, account, database connection or deployment is involved. Record the exact candidate and previous artifact IDs, PostgreSQL version, backup time, verification time, and outcomes on the release record. Do not attach the dump or private model contents to the release record.

## Before switching traffic

1. Restore into an isolated database and keep application writes **off**. Check schema and ownership, exact representative snapshots, receipts, and runtime grants. Confirm there’s no active writer against that restored database.
2. Obtain approval for the recovery point, expected loss since that point, retention, and maximum outage. Preserve the original database and take a fresh recovery point before switching.
3. Verify the restored service issues a fresh commit epoch. A pre-restore pending edit must produce a conflict even when its base revision equals the restored revision. The browser draft must remain available for editable export or an independent copy. An existing saved receipt is not proof that an uncommitted request will be fenced.
4. Verify the exact previous web artifact against a clone at the candidate’s schema and with candidate-authored models. Open and resave representative models and compare snapshots, including fields introduced by the candidate; verify pending browser journals remain recoverable. If the prior artifact loses data or cannot read the schema, keep writes off and roll forward with a compatible fix. Do not downgrade the live database in place.
5. An authorised operator may switch traffic only after both gates pass. First verify recovery, owner separation, and a fresh write against the intended database. Keep the original database isolated from new writers so there is one write authority.

**Current blockers:** The hosted model contract and save store do not implement the restore commit-epoch gate from [architecture](architecture.md#returning-a-restored-hosted-database-to-service). A matching base revision alone does not distinguish a stale request from a new one after restoration. No exact previous production artifact or approved RPO, RTO, retention, source backup or authorised release operator was provided for this rehearsal. Do not use this test as approval to serve writes or deploy a rollback.
