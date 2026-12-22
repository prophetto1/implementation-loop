# Shared Cutover and Transport Plan Review

Use this checklist when a plan changes a shared management config/catalog, adds a scoped override, adds an operator-owned forward/transport, or layers a new pilot on a cutover another lane already completed.

## Live operational baseline

1. Read the current selected config and catalog pointer, compute the selected catalog hash, inspect the current catalog's project/environment overrides and rows, and note the current process tree/listening PIDs, lock state, helper/forward PIDs, and latest cutover receipt. Do this read-only before trusting a plan's "current state" section.
2. If the plan is layered on an accepted base plan, check whether that base cutover already completed. When it did, treat the historical pair as backup evidence only; the new plan's pre-adoption rollback target, stop target, hash checks, and post-rollback UI proof must refer to the current pair and current authorized process tree. A candidate hash-rebase clause does not fix hardcoded old-hash/old-PID/old-pair steps.
3. Recheck the plan's named backup/custody paths and receipts rather than inferring that the normal state still matches its original approval baseline.

## Extending shared publisher/project maps

- Trace the publisher loop end to end. If the map holds an explicit override table, adding one override without carrying every existing override makes the publisher emit the base project for omitted routes, drop existing rows, or fail strict uniqueness/management checks. Require the complete map, validate every current override against protected management grants, and assert unchanged existing effective IDs/rows in candidate and post-activation UI checks.
- Preserve fallback semantics: names-only output must match the effective grant project ID for every project/environment, and stale cached rows must be suppressed rather than carried forward.

## Startup verification hooks

- Read the actual application entrypoint and configure/startup body. If configure() creates stores, runs recovery writes, or otherwise opens a DB connection before the proposed verification hook, the hook is not the first controlled client check. With an invalid CA/hostname, configure fails first and the planned scrubbed failure receipt/classification never runs.
- Require the verifier before the earliest DB-touching startup step (or a configure split with an explicit ordering contract). Keep the positive path on the real application client engine path and exercise wrong-CA/hostname with the same driver.

## Operator-owned transports and recovery proofs

- Scope absence/compatibility probes to the executor-owned helper/port. A live forward owned by another operator (shared management or another repository) is not the reviewer's or worker's resource to stop; the shared step that removes it belongs to that owner's coordinated cutover.
- Verify pinned transport profiles by comparing actual host-key fingerprints, CA fingerprint normalization, exact local/remote ports, dynamic proxy resolution, and owned state/listener cleanup to the reviewed profile. Test the canonical port with a sentinel only while the owner helper is absent, or provide a reviewed test-only validator override; a temporary port that the validator rejects is not a valid test.

## Staged verdicts

Report source/design completeness separately from early repo-only preparation safety, fixture/live proof eligibility, and shared-cutover authorization. Keep non-owned shared work with its named operator and do not turn a stale shared baseline into either a worker scope expansion or an invented owner approval gate.
