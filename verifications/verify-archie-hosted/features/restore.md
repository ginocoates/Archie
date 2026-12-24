# Backup and service recovery

## Sub-features

Disposable consistent restore, snapshots and receipts, rollback and operational qualification.

## How to get to it (user POV)

Use the hosted restore runbook; this is an operator flow, not a UI action. Keep restored data isolated until release checks pass.

## Driving it with disposable Postgres and Chromium

Run the #49 consistent-data case documented in the skill. Inspect the restored owner, model, revision and receipt. Record cutover, rollback, alerts, RPO/RTO and workload separately as release gates.

## Gotchas

A passing database restore does not approve reopening writes. No production restore or release action is part of local verification.
