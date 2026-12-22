---
name: executing-approved-plans
description: >
  Use when you have an approved implementation plan ready for execution — especially when
  the plan has locked functional contracts, locked decisions, or an acceptance contract
  that must be tracked during the build. Trigger when the plan has passed evaluation and
  received approval, and you are about to start writing code against it.
---

# Executing Approved Plans

## Overview

Contract-aware plan execution. Load the approved plan, internalize its contract, execute tasks precisely as written, track functional contract compliance throughout, and collect evidence for the post-implementation audit.

**Core principle:** The plan is not a task list — it is a contract. Execute the substantive functional and technical contract, not document formatting, counts, inventories, or presentation conventions.

**Announce at start:** "I'm using the executing-approved-plans skill to implement this approved plan with contract tracking."

**REQUIRED READ:** Read this file in full before starting execution. Do not treat this as a simple task runner.

## The Rules

### Scope Discipline

Implement precisely as planned. The implementation plan is the single source of truth for what you build.

- Follow the plan exactly on every substantive task, functionally significant path, endpoint shape, and locked decision. A different internal file or component organization is not a violation unless it changes scope, ownership, integration, deployment, compatibility, verification, or observable behavior.
- **Never extend the implementation beyond the scope of what the plan assigns.** Do not refactor unrelated code or add undeclared functionality or "improvements." Internal helpers or decomposition may differ when needed to implement the approved behavior and they do not change scope, ownership, integration, deployment, compatibility, verification, or observable behavior.
- **The only exception:** low-level verification confirms something drastically different from what the plan expected — a file doesn't exist, an API shape is wrong, a table is missing. Even then, you do not silently fix it.
- **If you discover something that needs modification outside the plan's scope,** you MUST introduce the issue to your human partner and receive confirmation before modifying it. No exceptions.
- **If the plan says to do X, do X.** Not X-plus-a-little-cleanup. Not X-but-I-also-noticed-Y. Just X.

### Porting a Snapshot Into a Later Tree

When the plan's source is a PR or commit rather than a patch written against current HEAD, reconcile it against the current tree before accepting any hunk:

- Diff the source against current HEAD path by path, and audit **deletions** as carefully as additions. A source branch older than HEAD can remove newer features (router registrations, auth middleware, settings fields, runtime lifecycle wiring) even when the patch is nominally about the requested feature.
- Prefer restoring the current-HEAD file and applying only the intended hunks over accepting a wholesale file replacement. If a diff removes an unrelated import, route registration, middleware, or settings block, restore it before continuing.
- After applying, inspect removed lines in `git diff <base> -- <changed-paths>`. Then run the checks that expose registration loss: import the app, export OpenAPI, exercise the relevant readiness/route probe, and run the scoped tests. An OpenAPI “contract lacks published operation” error can mean a router was removed, not that the contract is wrong.
- Port tests against the current tree's helpers and migration graph. If a test imports a helper that only exists in the source branch, adapt the test locally to the current helper and walk the current single-head ancestry; do not add a parallel shared helper or rewrite the migration chain just to make collection pass.
- Stage explicit paths and inspect the staged list before committing. Never use a blanket stage when unrelated dirty files are present; the commit must contain only the declared source paths.

### Exact-path source slices in a dirty shared checkout

When approval names an exact allowed write set (often only new tracked files) in a checkout that already has other writers' staged or dirty changes:

1. **Preflight ownership before the first write.** Record the baseline branch/HEAD, confirm every allowed path is absent or clean (`git status --short -- <exact paths>` and `git ls-files -- <exact paths>`), and confirm no competing file appeared. Also run `git check-ignore -v <new paths>` for every new path: ignore rules such as `**/*secret*` silently hide untracked files from `git status`, so choose a non-ignored name inside the released ownership boundary and report it; never edit `.gitignore` or force-add an out-of-scope path. If an allowed path exists or another lane owns it, stop and report instead of overwriting.
2. **Write only the allowed paths.** Do not touch package manifests, entrypoints, operator helpers, ignored local files, generated assets, or sibling lanes, even when adjacent code looks wrong; report those as out of scope. When a later approved addendum narrows the write set and supersedes an older task's file list, leave ignored/untracked legacy artifacts in place rather than resurrecting or rewriting them.
3. **Keep commits path-exact.** Stage files individually by path, commit with `git commit --only -m <msg> -- <paths>` rather than `git add -A` or a bare commit while unrelated changes are staged, and never amend with a shared index. Verify the full set with `git log --name-only --pretty=format: <baseline>..HEAD` against the allowed list. Do not push unless authorized.
4. **Run the focused tests from the real checkout** after each task and as a combined run; report exact pass/fail counts and any timeout dependency.
5. **An allowed test path is not an edit mandate.** A permitted test file can also contain pre-existing failures owned by another lane (a missing unmounted wrapper, stale theme config, or old layout assertion). Update only assertions whose behavior your approved scope intentionally changed; leave unrelated failing assertions unchanged and report them with their cause. Do not delete, weaken, or rewrite them just to make the focused run green, and do not edit their non-test source from an allowed test path.
6. **Fixture-only review corrections stay fixture-only.** When review narrows an already-approved candidate to fixture data (no product behavior change), edit only the allowed test path, keep the approved plan bytes untouched, re-run the required checks, and refresh any candidate handoff/hash record so every revised file hash is listed; do not leave stale hashes or fold the correction into product code.
7. **Use the plan's per-file SHA-256 baselines as the ownership boundary when authorized paths already carry inherited work.** Re-hash before editing, preserve the inherited bytes, and compare your work to those hashes rather than to `HEAD`. A `HEAD` diff on an authorized path can include earlier lanes' changes; never treat inherited changes as yours or revert them while isolating your hunk.
8. **Honor external write gates and phase splits.** When tests may change first but product edits wait for a handoff/readiness marker, edit and run the tests against untouched product code, record the red result, then re-check the marker immediately before the first product write. If the marker is absent, wait as authorized or report test-ready without touching product. When the approver owns receipts/reports, return summaries and hashes in the session and do not create report files.
9. **Preimage the entire approved write set before the first edit, including clean files and tests.** Copy every path you may modify (not only inherited-dirty files) to the external evidence directory with SHA-256, plus the full `git diff` of each inherited-dirty file. Record the protected hunk contents/checksums. After edits, verify those protected hunks and every originally added dirty line are still present before reporting hashes. When another lane supplies a reviewed test patch, verify the baseline hashes first and apply with `git -c core.autocrlf=false -c core.eol=lf apply --whitespace=nowarn` (or use only exact-byte candidates against matching preimages) so LF files and protected hunks are not normalized; if the slice is already implemented, treat the patch as reference only.

### Durable jobs, leases and evidence

When the plan touches schedulers, leases/fences, durable attempts, required inputs, or host continuation, read `references/durable-job-execution-pitfalls.md` before coding. Core rules: serialize competing mutations per canonical aggregate before conflicting row locks; make scheduler publication nonblocking and atomic; keep evidence bound to the durable attempt across fence reclaims; treat host 409 required-input responses as a nonterminal continuation path with turn-local proof; validate admission/deadline/actor checks in the claiming transaction.

### Shared-checkout qualification runs

A qualification run in a checkout that another writer can edit is only valid for the source bytes it actually sealed. Fingerprint repo-relative paths (never absolute paths), bind a nonempty evidence scope, scope status hashes to declared roots, and recompute the start/end source identity around the run. If any source digest changes mid-run, preserve the completed artifacts as diagnostic evidence, label the result incomplete/NO-GO rather than qualified, and wait for a coordinated stable window before rerunning. Never leave raw credential-bearing logs or JUnit behind: write redacted safe evidence, record the raw digest, seal interrupted/malformed artifacts with a diagnostic receipt, and keep identifiers needed for diagnosis.

### Acceptance fixture freeze and port handoff

When the owner or reviewer calls a source freeze for acceptance:

- Stop launching, retrying, or cleaning up browser fixture suites; finish only the source/test edit already underway, then treat the working tree as frozen. Do not edit product or test bytes while an acceptance run is active.
- Report the exact candidate SHA-256 for every modified product and test path, which suites actually ran (pass counts and evidence run path), which required suites remain NOT RUN, and the approved-plan hashes. Never imply a suite passed if it was not rerun after the latest edit.
- Show the fixture cleanup receipt and own helper state: `stoppedOwnedProcess`, `ownedPid` absent, `remainingListeners: 0`, and reserved-port listener state. If another PID later listens on the reserved port, do not stop or touch it; report it as external ownership.
- A runner preflight failure is not a product result. Report it separately, use the known-good PATH/runner route only when authorized, and do not keep retrying once freeze is requested.

### Synthetic dependency-injected verification

When a source-only slice restricts tests to synthetic dependencies (no live vault, SOPS, TLS listeners, hosts, or secret values), read `references/synthetic-verification-patterns.md` before writing tests. Core rules: inject I/O seams while keeping production defaults pinned; assert security invariants in source tests; explicitly test error redaction; never loosen production validation for fixtures; give real-deadline loop tests a cumulative timeout. For an env-gated read-only application probe, dispatch before normal config/app imports, guard the cached app engine before importing the existing readiness handler, and exercise that handler through in-process ASGI transport only; local PostgreSQL/psycopg2 TLS fixtures must answer the eight-byte SSLRequest preamble with `S` before wrapping TLS. For a shared dev launcher's read-only verification mode, make the mode explicit, skip listener/port checks and normal API/web/MCP/helper children, spawn one child in the app directory with the exact pinned command and receipt env var only, use a minimal-whitelist child env, strip the receipt variable from every regular child env, and require exit 0 plus the exact fixed receipt schema. Call injected factory seams with exactly their declared arity; expose extra command/cwd metadata through a pure spec helper instead of appending undocumented arguments. If an approved proof must pass through a shared component that intentionally blocks the target route or method, leave the shared component untouched: prove transport preservation through an already-allowed carrier path into an isolated fixture upstream, exercise the real policy helper directly for the negative matrix, and state exactly what the fixture does and does not prove.

### Behavior-first regression tests for approved UI state changes

When an approved plan corrects user-visible UI state (unsent drafts, composer text, selection, cross-surface continuity) rather than an API shape:

1. **Write the failing behavior test before product edits against the existing public component tree.** Import only pre-existing components and mock only external seams (auth/session, route context, data/query hooks, toast). Render through the real layout/provider ancestor that will own the state; reproduce transitions by rerendering conditional surfaces, remounting the inner provider, and mutating scope controls. Do not import a provider or hook you are about to add: the red run must fail on current behavior, not on a compile/import error.
2. **Capture both sides of the red baseline.** Expect failures for the reported defect, scope isolation, and stale async completion; keep passing tests for behavior that must not regress (ordinary failure preservation, legacy direct-caller fallback). Record exact red counts and state which guards already passed at baseline.
3. **Keep assertions aligned with derived UI state.** A controlled composer that clears after a successful send legitimately has an empty draft, so its submit button may be disabled by design. Assert the cleared text and released pending state, then type again before asserting submit is enabled; do not treat correct derived disabled state as a defect.
4. **Give shared state one owner above the common ancestor and keep only the minimum presentation-local fallback required by untouched direct callers.** Do not add a second store in each presentation or a fallback provider implementation that duplicates the reducer.
5. **Treat review-discovered edge cases as in-scope test additions only when they fit the approved contract.** Add one regression test per concrete gap (cached-error data, missing route/permission state, identity or participant mismatch, hidden surface, stale pending token) and implement the guard in the existing owner. If tests are added after the fix, say so; do not present them as part of the original red run. Refresh and report exact final file hashes.
6. **Source-contract tests need bounded slices.** For regex/string assertions on TSX, run them against untouched product first to capture the intended red, and end every extracted component/function slice at the next top-level declaration — never `slice(start)` to end of file. An unbounded slice includes sibling components, so negative assertions such as “no interactive control” fail for the wrong reason; fix the slice boundary, not product code. Run adjacent contract suites named by the plan too and report out-of-scope pre-existing failures by name, unmodified.
7. **Bind transient interaction previews to an origin token that includes measured layout geometry.** Capture scope/view key, route identity, presentation (split/drawer/fullscreen), and measured stage width at pointer start; key the divider by that token and render the preview only when `origin === currentToken` (derive the active preview during render, not solely in a passive effect). A passive effect runs after paint, so a same-presentation viewport resize can render an oversized old preview and violate the chat/layout floor for a frame. Test a width change that keeps the same presentation while the pointer is still down, and assert the preview is gone before pointerup and the saved width is unchanged.

### Contract Fidelity

The plan's functional and technical contracts, locked decisions, frozen seam contracts, and completion criteria are binding. They are not suggestions. They are not guidelines. They are the contract you execute against.

- A trace span named `storage.upload.reserve` in the plan cannot become `upload.storage.reserve` in the code. That is a contract violation, not an implementation detail.
- An endpoint declared as `GET /admin/storage/policy` cannot become `GET /api/admin/storage-policy`. The plan locked it.
- Header format, section order, exact counts, inventory totals, and preferred internal decomposition are not contract obligations.
- **Test locked literals against literals.** When a contract freezes a constant such as a secret name, path, event name, or URL, assert the literal approved value in at least one test and use the literal in at least one request or derived-URL assertion. A test that builds both sides from the module's exported constant passes even when the constant is typo-truncated; importing the symbol proves wiring, not the frozen value.
- When an illustrative code/test snippet contradicts the declared interface or reusable contract, implement the declared interface and record the snippet discrepancy in the report. Do not hardcode one caller's pin or name just to satisfy a mistaken example.

### Drift Is Not Innovation

If you find yourself thinking "the plan says X but Y would be better" — stop. You are not authorized to make that call during execution. Raise it, get confirmation, then proceed. The plan was investigated, written, evaluated, and approved. It earned the benefit of the doubt.

---

## Process

### Phase 0: Contract Internalization

Before writing any code, extract and internalize the contract from the approved plan.

1. **Read the full plan.** Not just the tasks — the entire document including functional contracts, locked decisions, and completion criteria.

1a. **If approval is byte-bound, freeze before code.** Copy the reviewed bytes to the approved plan path, create the matching hash sidecar, and verify the copy with `cmp` plus the stated SHA-256. Mark any older draft as superseded; do not edit frozen approval bytes during execution. When an independent review opens blocking findings or adds an addendum before approval, write the next revision as a new version file via `write_file` (direct document write, not an approval-gated shell heredoc) and keep the prior draft byte-for-byte unchanged so its original hash survives as evidence. Record the evaluated revision hash and any evaluation addendum in the Act Header and evidence. If the owner-evidence JSON cites the act scope in a generated C8 context-window field, align that field to the new act while preserving the verbatim owner transcript bytes and its hash.

2. **Extract the contract elements:**
   - Functional surfaces: Platform API, Observability, Database Migrations, Edge Functions, Frontend Surface Area
   - Locked decisions (if present)
   - Locked acceptance contract (if present)
   - Frozen seam contracts (if present)
   - Completion criteria

3. **Build your tracking ledger.** Use TodoWrite, inline notes, or another clear form to track substantive contract items, locked decisions, completion criteria, drift, and verification evidence. Record the baseline HEAD, dirty paths, and pre-change test/typecheck counts so later verification can distinguish new failures from pre-existing ones. Do not track formatting, exact file or component counts, inventory totals, or preferred internal organization as compliance items.

4. **If you cannot restate the contract, you are not ready to execute.** Re-read the plan.

5. **If you have concerns about the plan,** raise them now — before writing code. This is your last chance to flag issues cheaply.

### Phase 0b: Preflight the external prerequisites

A plan that names external inputs (a test mailbox, a relay, a credential, an allowlist, a quota) has not been admitted until those inputs actually exist. Preflight them before the first task touches anything:

1. **Verify every approval file byte-for-byte before any custody or code edit.** Re-hash the base plan and every approved addendum/companion, compare each digest with the approval, and record the baseline branch/HEAD, dirty-path count, and the pinned target version or image digest. Report the baseline before any action. Once a revision digest has been reported or submitted for review, those bytes are frozen: never make even an editorial edit afterward, because any byte changes the approved identity. If an approval cites a digest that differs from the on-disk file (for example because a later cleanup changed a line), locate the pre-edit artifact or stop to resolve it; restore exact approved bytes and re-verify the pair before editing product code. Do not proceed on a near-match and do not overwrite an approved packet to match your current copy.
2. **Inventory, do not assume.** For each prerequisite, establish that the resource exists in an approved inventory or record — a name appearing in the plan is not existence. Read metadata only: list key names, addresses and hostnames, never print secret values, and never open the contents of a real mailbox or production datastore to "check" it. Report the result as *no admitted setup found in the checked records*, not as "it does not exist": name the records you searched, and name anything you could not read (an unavailable vault catalog is a gap in coverage, not a negative finding).
3. **An absent prerequisite ends the preflight as BLOCKED.** Report the exact missing input, the smallest controlled alternatives, and the attempt/credential budget consumed (often zero). Do not stand up a relay, mint a provider token, borrow a production address, or probe a lane you have not admitted to get past the gap — each of those is a separate, unapproved act and the usual way a bounded proof turns into a setup project.
4. **Do what the approval allows without side effects.** Fixtures generated by the real producer, redacted checklists and evidence scaffolding are usually permitted; generate them in an isolated process, hash them, and state that nothing was sent.
5. **A recorded owner condition outranks plan prose.** When the plan text and a governing decision record disagree on a detail, execute the recorded condition, note the deviation in the run record, and leave the frozen plan untouched — proposing the plan amendment is the author's act, not the executor's.
6. **Treat a shared seam owned by another writer as an external prerequisite.** A durable C0/C8 act header and an owner scope release authorize only your exclusive paths; they do not create the shared helper's API. Before editing consumer files, inspect the current working tree for the exact shared function signature, wrapper parameters/result contract, scoped environment, and runner-owned test interfaces. If the other writer has not landed or confirmed that contract, stay read-only on your consumer files, report the phase/ETA and a concrete proposed interface, and wait for confirmation. Never guess an import or function name, duplicate the shared guard locally, or edit the other writer's helper/tests to unblock yourself. Likewise, a path merely listed in an act header is not an owner custody release: record the current owner's explicit release and keep every frozen path outside your exclusive list untouched.

### Phase 1: Execute Task Batch

**Default: First 3 tasks** (unless your partner specifies a different batch size).

For each task:

1. **Mark as in_progress** in your todo tracker.
2. **Check locked decision alignment.** Before implementing anything that touches a locked product decision, frozen seam, or explicit risk boundary — verify the task's instructions match the lock.
3. **Execute each step exactly as written.** The plan has bite-sized steps. Follow them.
4. **Run verifications as specified.** Do not skip test commands or expected output checks.
5. **Update the tracking ledger.** Record which substantive contract items were implemented and what evidence was collected.
6. **Collect evidence.** Save test output, note files touched, record verification results.
7. **Mark as completed.**

**During execution, if you encounter:**

| Situation | Action |
|-----------|--------|
| File doesn't exist where plan says it should | Phase 3: Drift Detection |
| Desire to refactor nearby code | **STOP. Out of scope.** |
| API shape differs from plan's assumption | Phase 3: Drift Detection |
| Opportunity to "improve" something not in plan | **STOP. Out of scope.** |
| Test failure you can't resolve | Escalate to `comprehensive-systematic-debugging` |
| Something outside scope needs modification | **STOP. Introduce issue to partner. Wait for confirmation.** |

### Phase 1b: Bounded test runs with an attempt cap

When the plan caps attempts (envelopes, sends, API calls), the ledger is the contract:

1. **Count before you act.** Increment the ledger for every attempt before issuing it, and state which attempts are envelopes versus bare triggers. Report both metrics separately (e.g. "12 counted actions, 10 MAIL FROM envelopes") so a session that died before its first envelope is never confused with one that consumed a delivery.
2. **Guard preconditions inside the runner.** Only advance to the next protocol step after the expected reply (auth 235 → MAIL FROM 250 → RCPT); abort on anything else so a configuration error cannot burn the remaining budget.
3. **No automatic retry.** A failed attempt is recorded with its cause and surfaced; re-attempting needs the owner's budget decision, even when the fix is obvious.
4. **Make evidence capture robust.** Flush buffers and write files in the runner; persist the raw response body and protocol transcript before parsing, because a parsed summary that dropped the fields you need later cannot be reconstructed and the step then carries a disclosed limitation; when capture is lost, reconstruct from the server side and say so rather than repeating the attempt for a cleaner artifact.
5. **After a host restart mid-run,** re-read the effective external configuration and correlate the server log for the event range; resume an attempt only when no envelope was issued.
6. **Keep fixture markers disjoint from required-absent strings.** If the acceptance check requires a token (project tag, internal URL, receipt) to be absent from the output, the fixture's own marker must not contain it, or the assertion fails by construction.

### Phase 2: Checkpoint Report

When batch completes, report with contract awareness — not just "here's what I did." State in any clear form what was implemented, progress against the substantive contract, locked-decision compliance, drift or blockers, and verification evidence. No exact headings, table, count, or checkpoint template is required.

Report deployment state as separate facts: source implemented, schema/data applied, and live endpoint verified. A passing unit test or a local dev server does not prove the production build contains the change; a stale build can return 404 for routes that exist in source.

### Phase 3: Drift Detection

When reality diverges from the plan during execution:

1. **Stop implementation.** Do not push through.

2. **Classify the drift:**

   | Classification | Meaning | Action |
   |---------------|---------|--------|
   | **Minor detail** | Implementable detail differs but contract intent preserved (e.g., helper function name, import path) | Note it, proceed, report at checkpoint |
   | **Plan update required** | A locked contract item needs changing (e.g., endpoint shape wrong, table doesn't exist, mount point changed) | Propose specific amendment, wait for confirmation |
   | **Rethink needed** | Fundamental assumption is wrong (e.g., system of record is different, compatibility seam doesn't work as described) | Stop execution entirely, report findings, wait for plan revision |

3. **Propose a specific amendment** (for plan-update-required):
   - What the plan says
   - What reality shows
   - What should change in the plan
   - Impact on other plan sections (cross-reference check)

4. **Never silently deviate.** If you changed something from what the plan specifies, it must appear in the checkpoint report.

### Phase 4: Pre-Completion Self-Audit

After all tasks are complete, before handing off to finishing:

1. **Functional contract check:** Are all declared substantive items accounted for?
   - Every required endpoint exists and every declared verb is exported by its route module (a handler function in `handlers.ts` is not a wired route); a route-export test or a live empty-POST probe covers it?
   - Every required trace/metric/log emits?
   - Every required migration is applied?
   - Every required frontend behavior is mounted and wired to the correct runtime seam?

2. **Locked decision check:** Were all preserved?

3. **Completion criteria check:** Can each criterion be proven true?

4. **Evidence sufficiency check:** Does the collected evidence allow the `evaluating-implemented-plan` skill to do its job?

If any check fails, report the gap before claiming completion.

### Phase 5: Complete Development

After self-audit passes:

- Announce: "I'm using the finishing-a-development-branch skill to complete this work."
- **REQUIRED SUB-SKILL:** Use superpowers:finishing-a-development-branch
- Follow that skill to verify tests, present options, execute choice

---

## Approval scope — a blanket yes is authorization, not a per-step prompt

When the owner approves a **named run** ("deploy it", "run the migrations", "I approve everything related to these processes"), that approval covers the mechanical steps inside that scope. Execute them and report outcomes; do not re-ask before each step, and do not present a step you are already authorized to take as a "blocker". Re-asking reads as not listening and draws "what blockers?".

The gate still applies to things the approval does **not** name:

- an act outside the stated scope (a different environment, product or account),
- a destructive act with no rollback,
- a credential, price, or product decision only the owner can supply.

Name those as the smallest concrete ask ("I need a token scoped to X", "confirm the prod migration") — once — not as a chain of permission requests.

## When to Stop and Ask

**STOP executing immediately when:**

- A locked contract item cannot be implemented as declared
- A plan assumption is contradicted by reality
- A test fails and you don't understand why
- You want to modify something outside the plan's scope
- Verification reveals something drastically different from expected
- You've attempted 2+ fixes for the same issue without success

**What "stop" means:**

- Do not attempt another fix
- Do not try a workaround
- Do not silently adjust
- Report what you found and wait

## Escalation Protocols

| Situation | Escalation |
|-----------|-----------|
| Bug during execution | Hand off to `comprehensive-systematic-debugging` with task context and plan reference |
| Plan is wrong | Propose amendment with evidence, wait for confirmation |
| Scope creep temptation | Do not implement. Report the observation at checkpoint. |
| Blocked by missing dependency | Distinguish "task ordering issue" from "plan missing a dependency cascade" — report which one |
| Undeclared functional or technical addition seems necessary | Introduce the need, receive confirmation, only then implement |

---

## Red Flags — STOP and Check Yourself

If you catch yourself thinking:

- "The plan says X but Y would be better" → **You are not authorized to decide this during execution**
- "While I'm here, I should also fix Z" → **Out of scope. Report it, don't fix it.**
- "This is close enough to what the plan says" → **Close enough is a contract violation**
- "The plan didn't account for this, I'll handle it" → **Stop. Raise it.**
- "I'll clean this up since I'm touching this file" → **Out of scope**
- "Tests pass, so this is done" → **Run the self-audit first**

**ALL of these mean: STOP. Re-read the plan. Stay within scope.**

## Common Mistakes

- Treating the plan as a suggestion rather than a contract
- Adding "improvements" that weren't in the plan
- Refactoring nearby code while implementing a task
- Silently changing endpoint names, operationally consumed trace names, or functionally significant paths from what the plan declared
- Skipping the contract internalization phase and jumping straight to tasks
- Reporting "done" without running the pre-completion self-audit
- Reporting an endpoint complete from a handler-level test while the route module exports only `GET`
- Calling a change deployed because source and tests are green while the production build is stale
- Not collecting evidence during execution, making post-implementation evaluation harder
- Continuing past a drift signal instead of stopping and classifying it
- Starting execution without re-hashing the approved file and recording a baseline, so later evidence cannot distinguish new from pre-existing state
- Treating a prerequisite named in the plan as if it already exists, then improvising a substitute when it does not
- Editing the frozen approved plan to match what was actually done instead of recording the deviation
- Spending a capped attempt to see what happens, then treating the retry as the real run
- Reporting a step as passing when its only failure was self-inflicted by the fixture marker
- Treating a step inside an owner-approved run as if it still needs per-step approval (see Approval scope)
- Claiming completion from focused unit tests while the normal entry path (real route/tick/host/DB) or independent edge-case probes are still open; report implemented-with-open-items instead
- Treating read-only live catalog metadata, local test collection, or helper tests as proof that a hosted-only role/fixture acceptance passed; keep dry source/fixture prep separate from live role/grant/vault changes and report the hosted run as pending until it actually executes
- Querying a live credential source without pinning the exact project/role to a READ ONLY, names-only transaction; validate target identity and TLS before emitting catalog metadata, and never print decrypted values
- Staging shared dirty files wholesale, committing with `git add -A`, or amending a commit while unrelated paths are staged, instead of explicit path adds plus `git commit --only -- <paths>` and verifying the commit's name-only file list
- Testing a locked contract literal only through the module's own exported symbol instead of asserting the literal approved value in at least one test
- Adding test-only overrides to production pin/validation defaults or allowing a synthetic test fixture to loosen TLS, CA, path, or secret-redaction rules
- Fixing only the exact reported reproduction without checking sibling admission, deadline, concurrency, and legacy-row paths
- Inserting a new fallback branch before an existing marker in a source-contract test and silently changing what its raw-source slice asserts; preserve original branch order or update the slice marker deliberately, then rerun sibling source contracts
- Editing, deleting, staging, or committing a path outside the exact allowed write set in a shared dirty checkout
- Treating an incomplete test fixture/mock shape (for example a missing route-context method) as a product defect and weakening production code or permissions to make the test pass; fix the harness using the real helper and contract instead, keep production behavior intact, and report any genuine production blocker separately

## What This Prevents

- Scope creep during execution
- Silent contract violations
- Undeclared substantive additions that confuse post-implementation evaluation
- Drift from locked decisions that were investigated and approved for a reason
- Missing functional contract items discovered only after "completion"
- Evaluators receiving work with no evidence trail
- The implementer substituting their judgment for the plan author's approved decisions

---

## Integration

**This skill can be used with:**

- **Batched human-in-loop execution** — execute tasks in batches, human reviews between batches (this skill's default mode)
- **superpowers:subagent-driven-development** — subagents execute tasks with review loops; this skill provides the contract-awareness layer on top

**This skill replaces `executing-plans` for any plan that went through the full investigation, evaluation, and approval chain.** Use `executing-plans` only for simple plans without locked functional contracts or higher-rigor decisions.

## Skill Family

| Skill | Timing | Purpose |
|-------|--------|---------|
| `investigating-and-writing-plan` | Before build | Lock the contract |
| `taking-over-investigation-and-plan` | Handoff/recovery | Verify and re-lock inherited plan |
| `evaluating-plan-before-implementation` | Before execution | Assess completeness and quality |
| **`executing-approved-plans`** | **During build** | **Contract-aware execution with functional tracking** |
| `evaluating-implemented-plan` | After build | Audit implementation against approved plan |
| `blind-implementation-review` | After build | Plan-agnostic independent assessment |
| `comprehensive-systematic-debugging` | After failure | Root cause including plan-reality divergence |

## Related Skills

- `executing-plans` — the lighter predecessor for simple plans without locked contracts.
- `subagent-driven-development` — can sit on top of this skill's contract-awareness for subagent-per-task execution.
- `verification-before-completion` — the self-audit phase incorporates this skill's discipline.
