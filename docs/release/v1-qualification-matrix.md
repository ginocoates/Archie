# Archie v1 release verification targets

**Decision required from Gino.** The stack is approved. The supported versions, launch platforms and recovery targets below are proposals, not release sign-off.

## Environment matrix

These are proposed qualification targets. Record results against the exact candidate and platform tested.

| Surface | Proposed qualification target |
| --- | --- |
| Hosted browser | Stable desktop Chrome and Edge on macOS and Windows, using a dedicated account profile |
| macOS desktop | Apple Silicon and macOS 26.6.2 on local APFS |
| Windows desktop | Windows 11 x64 on local NTFS |
| Linux desktop | A named Debian-based x64 desktop distribution on local ext4 |
| Other volumes and profiles | Separate qualification for network, removable, and synchronized volumes, managed browser profiles, and private browsing |

The [installed verification procedure](../../tests/acceptance/installed-desktop-verification.md) and [release journeys](../../verifications/verify-archie/features/release.md) define what to exercise.

## Workloads and proposed decision thresholds

| Decision | Proposed target | Evidence required |
| --- | --- | --- |
| Interactive drawing | At a 2 MiB model, p95 time from completed local edit to visible result ≤150 ms. Measure at least 30 actions each for navigation, placement and multi-select drag, with cold open measured separately. Probe the 4 MiB portable limit without promising the same speed there. | Measure on each agreed desktop/browser combination. Use the same realistic fixture, machine class and gestures. Record failures and raw samples, not just medians. |
| Hosted save | 50 active accounts with 2 MiB models and one edit per account every 10 seconds (5 writes/s). p95 committed acknowledgement ≤1 s over 15 minutes; no duplicate or lost confirmed edit. | Disposable hosted app, managed-identity equivalent and PostgreSQL; measure end-to-end time, errors and database writes. This is a reference workload, not a traffic forecast. |
| Package and memory | Measure first. Approve or waive a numeric ceiling after seeing signed package size, install size, and process-tree memory at idle and after loading the reference model. | Record per OS/architecture, exact installer and runtime, three fresh runs, and working-memory measurement method. |
| Browser retention and offline recovery | Commit to owner-bound recovery in the same unlocked profile while site data remains. No minimum offline retention promise. Treat browser data as recoverable work, not a backup. | Test cold offline reopen, another account denied, expiry/sign-out, quota failure with editable export, and evicted storage reported honestly. |
| Hosted backup retention | 7 days of point-in-time recovery; daily snapshots retained 30 days. Product Owner approval pending. | Operations records provider configuration and sample backup ages. Restore a disposable account set with snapshots, ownership and write receipts intact. |
| Hosted disaster recovery | Lose no more than 15 minutes of committed work (RPO); restore service within 4 hours (RTO). Product Owner approval pending. | Time an isolated restore from incident declaration to verified ready. Check latest restored commit, account isolation and prior-epoch replay refusal before traffic. This is separate from zero loss of acknowledged edits on an ordinary restart. |

The existing architecture’s workload is illustrative, and it leaves numerical performance, retention and recovery targets open ([capacity assumptions](../architecture.md#capacity-and-operating-cost), [recovery](../architecture.md#security-observability-and-recovery)). QA and Engineering own measurement. Gino owns the launch scope and each target or waiver; none has a recorded approval yet.

## Before qualifying a package or service

For a full release qualification, run the six linked journeys on a common model and verify hosted recovery in isolation. Use the [restore rehearsal](../hosted-restore.md) for the writable cutover gate.

Record the approved matrix and targets, then identify the exact commit, package or deployment digest, runtime/browser builds, OS versions, filesystem, profile, test fixtures and operator. Use a disposable restore and a fresh installed profile. For every required cell, record pass, fail or not run. Every new installer needs its own identity, launch, offline and reopen smoke checks. For another cell, carry forward only dated evidence with an explicit QA record of why the artifact inputs and tested behavior did not change; otherwise re-run it.

**Decision for Gino:** confirm the proposed browser and filesystem rows, choose whether Windows and Linux can follow the first Mac release, and approve or revise the interaction/save and backup/restore thresholds. Approve the package and memory ceilings after the baseline, or explicitly waive them.
