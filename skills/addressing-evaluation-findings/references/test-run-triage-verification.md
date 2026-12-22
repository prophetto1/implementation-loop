# Test-Run Failure Triage Verification

Use this when another agent or session hands over a completed test run's failure list,
count table, or readiness-gate summary and asks you to confirm it, judge what is
actionable, or take part of the follow-up work. The summary is a claim set, not truth.

## 1. Recompute counts from the run artifacts

- Read the run's `run-status.json` or manifest first: confirm exactly one admitted run,
  finishing state, unchanged source/HEAD fingerprints, and cleanup proof (for example,
  the disposable database is absent).
- Parse the JUnit XML directly. Count testcases by child tag `failure`, `error`, `skipped`;
  compare totals against collected, passed, skipped, and the prose's declared counts.
- Reconstruct repo node IDs from the XML so failures can be compared with reports:

```python
import xml.etree.ElementTree as ET

root = ET.parse(xml_path).getroot()
for tc in root.iter("testcase"):
    status = next(
        (c.tag for c in tc if c.tag in ("failure", "error", "skipped")),
        "passed",
    )
    cls, name = tc.get("classname", ""), tc.get("name", "")
    parts = cls.split(".")
    if parts[:1] == ["tests"]:
        node = f"tests/{parts[1]}.py"
        if len(parts) > 2:
            node += "::" + "::".join(parts[2:])
        node += "::" + name
    else:
        node = cls + "::" + name
```

- If a historical failure manifest exists, set-diff historical bad node IDs against the
  current bad set. Report still-failing and now-passing items separately; do not assume
  the new run replaces every historical item.
- Verify the triage group counts sum to the recomputed failures + errors. Group labels
  are useful only after the total reconciles.

## 2. Verify each non-obvious root cause at the failing stage

- Read the full traceback tail in the XML; identify the failing assertion and fixture
  setup line. The exception message is often a symptom of an earlier override.
- For environment/DSN failures, inspect the runner harness for monkeypatches that replace
  stock validation. A process-only override that returns a raw value can bypass stock
  normalization and create a mismatch that exists only in this lane; check what the
  stock validator returns versus what the override returns.
- Do not accept a proposed fix that changes encoding/formatting without checking side
  effects. A URL builder that percent-encodes a query value can break a later parser
  (for example, Alembic ConfigParser rejects percent-encoded paths); restoring the stock
  normalization path is usually the cleaner harness fix.
- For fixture/database admin failures, call the pure validator/resolver functions with the
  proposed admin/base URL before accepting a one-line env fix. Host, scheme, role,
  canonical-base-database, and derived-database-name guards can all reject later in the
  same flow even after the missing-env error is gone.
- For a "file missing" assertion, inspect the run's basetemp directory. If the app wrote
  the expected records under a different filename, the test assertion is stale and the
  fix is a test path update, not a platform investigation.
- A fix proven only in a one-off external runner (monkeypatches outside the repo) is
  harness-only evidence: a normal repo test command or a fresh gate still reproduces the
  original failure until the checked-in validators/managers carry the same lane support.
  Name that durable piece explicitly before calling the group fixed.
- For a claimed OS/library/runtime defect, follow `platform-runtime-defect-verification.md`:
  distinguish reproduction, observed state, and source mechanism instead of assigning an
  effort label from the exception alone.
- For a claimed runtime/platform defect, locate the library code path before assigning an
  unknown effort estimate. For example, an accept loop that closes its listener socket on
  an accept OSError is a real library defect requiring a custom loop subclass; a stale
  expected filename is not.
- Check whether the failure is actually caused by the feature under review. Failed
  route-contract governance gates over another lane's new routes are not behavior-test
  failures of the feature being qualified.
- Distinguish a stale expectation from an invariant guard before proposing a fix.
  A test asserting a removed path/export/label, a deleted visual story, or content that
  was intentionally updated is stale: update it to the surviving contract, or remove
  only the obsolete assertion when the referenced fixture is intentionally gone, then
  rerun. A guard such as a style/contract scan that reports real live violations must
  not be deleted, skipped, or have its snapshot rewritten to force green; report the
  actual violation count, the affected files, and the source or status-document action
  needed. Never present all failures as "pre-existing" without that distinction.

## 3. Check concurrent work before touching anything

- Run `git status --short`, inspect `git diff` on the files the triage says need edits,
  and check mtimes. Another session may already be fixing those files while you review.
- Verify their targeted test nodes read-only if useful, but do not edit the same files
  concurrently. Report which files are in flight and which issues you can take without
  conflict.

## 4. Advisory output shape

- Give a verdict per finding/item: confirmed, partially accurate, or contradicted, with
  the evidence anchor (XML line, source line, command output).
- Report every suite's passed/total and each failing test name, with its cause and the
  recommended fix; after updating a stale test, report the new passed/total separately.
  Do not summarize a red run as "a couple failures" or "known gaps" without the exact
  failing suites, assertions, and next action.
- Correct the triage's effort/classification claims explicitly; owner-facing effort
  estimates must not survive as "quick" or "hours" when the code path says otherwise.
- State what the owner actually needs: a classified readiness ruling, a clean full rerun
  on a frozen tree, or a product-code fix. Separate blockers from documented deferred
  gates and test-lane hygiene.
- Name concrete non-overlapping work you can take. Do not start edits in advisory mode.
- In project scope, record the verified finding through the decision-memory service and cite
  its hash and provenance.
- When the verified correction changes what another active session is about to do (for
  example, its next planned fix will fail), send the correction directly to that session
  through the notification channel and report the admission id/state to the owner; do not wait
  for the owner to relay it.
