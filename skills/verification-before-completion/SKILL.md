---
name: verification-before-completion
description: Use when about to claim work is complete, fixed, or passing, before committing or creating PRs - requires running verification commands and confirming output before making any success claims; evidence before assertions always
---

# Verification Before Completion

## Overview

**Core principle:** Evidence before claims, always.

**Violating the letter of this rule is violating the spirit of this rule.**

## The Iron Law

```
NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE
```

If you haven't run the verification command in this message, you cannot claim it passes.

## The Gate Function

```
BEFORE claiming any status or expressing satisfaction:

1. IDENTIFY: What command proves this claim?
2. RUN: Execute the FULL command (fresh, complete)
3. READ: Full output, check exit code, count failures
4. VERIFY: Does output confirm the claim?
   - If NO: State actual status with evidence
   - If YES: State claim WITH evidence
5. ONLY THEN: Make the claim

Skip any step = lying, not verifying
```

## Classify a failing test before reporting it

A red test is not automatically an external blocker or a "known gap". Inspect the assertion and classify it:

- **Stale expectation:** the behavior it asserts was intentionally removed or changed in this work. Update the test or remove only the obsolete assertion, then rerun it in the same act. Do not hand the owner a red list for a test you are authorized to fix.
- **Real invariant guard:** the test still protects current behavior. Keep it, name the concrete violation, and fix the source or report the defect and owner. Never weaken or delete a valid guard to make the suite green.
- **Unrelated or shared-tree failure:** report the suite and test names, passed/total counts, the evidence that it predates or is outside the change, and its owner. Do not hide it in a vague gaps paragraph.

Before calling something a blocker or saying no rule exists, search the relevant decision record and read the result; a truncated grep or an assumption from scope is not evidence. Report exact passed/total counts for every suite you ran and the cause and fix for each remaining failure. When the owner challenges a failing test as no longer necessary, re-inspect it instead of defending scope or handing it off: stale tests are updated or removed in the current change. Never summarize a mixed run as "focused tests passed"; list every failing test by name with exact counts before any pass statement.

## Common Failures

| Claim | Requires | Not Sufficient |
|-------|----------|----------------|
| Tests pass | Test command output: 0 failures | Previous run, "should pass" |
| API route wired | Route module exports each declared method + a live/route-level probe returns non-405 | Handler unit tests passing |
| Feature connected | Each feature's own backing API/route returns expected payload and auth/actor state | Page shell 200, health endpoint 200, or a subset of warmed pages |
| Health ready | Read the `checks` object and name every skipped or degraded check | HTTP 200 while `docs`/`cv` are marked `skipped` |
| Performance improved | Named before/after baseline plus warmed steady-state timings, with cold-compile outliers called out | A few post-warm timings, or no baseline at all |
| Linter clean | Linter output: 0 errors | Partial check, extrapolation |
| Build succeeds | Build command: exit 0 | Linter passing, logs look good |
| Bug fixed | Test original symptom: passes | Code changed, assumed fixed |
| Regression test works | Red-green cycle verified | Test passes once |
| Agent completed | VCS diff shows changes | Agent reports "success" |
| Agent says branch merged/pushed | Local tip equals `git ls-remote <remote> <branch>`, worktree clean, tests/build rerun, artifact launched | Branch name, commit message, or the agent's own report |
| User can see the change | The serving process runs from the edited checkout AND the served asset contains the change | Tests/build pass, commit exists, a different checkout is on the port |
| UI interaction works | The interaction driven through the rendered control (real pointer/keyboard events) changes state and the user-visible log | Calling the page's test hook or internal function — it bypasses the handler under test |
| Requirements met | Line-by-line checklist | Tests passing |
| Independent evaluator count matches mine | Same base commit and collected test set, or both counts recorded with the delta explained | Rewriting either count so the two agree |
| Issue/register row is Closed | Source/test/evidence at the named state, with working tree, commit, and deployed state labeled | A plan says `implemented`, another session's resolution pass, or a dirty worktree |
| Blocked | Every remaining path attempted, or listed as untried with a reason | One failed request, a 403/challenge page, a login wall |

## Independent evidence has its own base

An independent evaluator's pass count and your local rerun are separate evidence sets. They
can both be green and still differ because the checkout moved, an unrelated working-tree test
entered the collection, or the archive was built from a different parent. Re-check
`git rev-parse HEAD`, rebuild the isolated archive from that exact base with only the scoped
files overlaid, and record both results: the independent snapshot and the current-parent
rerun, with the reason for the delta. Never rewrite the independent count to match your rerun;
a record that cites one while the other exists is stale even when both pass.

## Synthetic hook payloads prove logic, not live delivery

A direct Python call or synthetic hook payload proves only the detector/parser response. Automatic behavior requires the running harness to have discovered, trusted, and loaded the hook or plugin. Before saying a trigger works for the owner, check discovery/config readback and trust state, then exercise a real failing tool call in a fresh session after any required restart/reload; name every adapter not yet tested live. Also confirm the live gateway/process started after the source update and is executing the intended checkout: compare actual process executable/command line and start time with the checkout HEAD/commit time. A wrapper alias, profile plugin path, or older install copy is not evidence of live code, and a gateway started before the update serves pre-update modules until restarted.

## Test hooks are not the surface

A demo page that exposes its model on `window` (a `setGate`, `apply` or `state` hook) can pass every test driven through that hook while the interface is broken: the hook calls the same internal update the test looks for, bypassing the event handler the user actually uses. Change a gate through `window.__pdo.setGate(...)` and the hash refreshes; change the same gate in the dropdown and the hash keeps its seeded value. When verifying a UI, drive the rendered control with real input events (pointer events at the control's `getBoundingClientRect()` centre, keyboard for fields) and assert the same observable state plus the user-visible log or label. Keep the hooks for setup, never for proof.

## Delivered means the user's instance serves it

A green test suite, a successful build, and a commit prove the artifact exists — not that the owner can see it. Before saying UI or feature work is visible: identify the process actually listening on the app port, read its command line and working directory (or the dev log's checkout header), and confirm it is the checkout you edited. Fetch the changed module from the running server or reload the page and assert the new behavior. A stale checkout, a parent `pnpm dev` that exited while its Vite/API children kept serving, or a commit on a side branch all look like "done" from git and like "nothing changed" from the browser.

For database-backed docs or content, distinguish three states: the source file is custody,
the create call produced a draft, and the publish/readback produced the live page. Read the
reader's source configuration and verify the published slug or rendered route before saying
the page is saved; a committed MDX file or a successful API write is not publication.

## A page shell is not the feature

A 200 on a rendered page or readiness endpoint is not evidence that the feature behind it is connected. Admin pages routinely return 200 while their feature APIs answer 503 unconfigured or 404 because a local dev launcher omitted that feature's environment; readiness can say `ready` while explicitly marking Docs/CV `skipped`. Enumerate the features the user is judging, probe each feature's actual backing API for status plus expected data shape/auth actor, inspect readiness `checks` for skipped lanes, and state exactly which features were verified end-to-end versus only page-present. Never write "all routes return 200" or "everything passed" when the probe list covered only pages or a subset; that converts partial evidence into a false success claim.

Performance claims need a named baseline and warmed steady-state numbers. Report cold-compilation latency, first-hit timeouts, server uptime, and memory separately from warm responses, and never describe a result as "much better" or "very good" without the comparison that proves it. A restart that clears a bloated dev server is not evidence that the migration or feature made it faster.

## Owner delivery standard

Never present partial, narrowly probed, or unverified work as complete, passing,
satisfactory, or "all/good". Report only what was directly verified, naming the
probe, command, or route, and separately list every remaining gap: skipped checks,
timeouts, unconfigured or external services, unexercised features, and untested
paths. A subset of green checks is never an "all routes" claim. When the owner
challenges whether your fix is optimal, answer true/false honestly and then own the
cleanup: implement and verify the proper correction instead of handing the owner a
list of your own flaws to absorb. Label an emergency patch as temporary with its
known deviations; do not call it optimal, finished, or satisfactory.

## Exact-snapshot handoff

When asked to confirm which working-tree changes exist against an exact CI commit/SHA, or to stop at an evidence-only handoff:

- Keep every action read-only unless explicitly authorized to mutate: no fetch/checkout/push, no staging, no DB/vault/secret reads, and no process starts. Confirm whether the SHA exists locally with `git cat-file -t <sha>`, then inspect its identity and owned-path diff with `git diff --stat <sha> -- <paths>`.
- `git diff <sha> -- <path>` does not represent an untracked file; it renders the path as deleted from the commit. Compare untracked files directly with `diff -u <(git show <sha>:<path>) <path>` or raw SHA-256, and state that the file is untracked in the working tree.
- A CRLF work copy can have a different raw SHA-256 from the git blob even when content matches. Report the raw worktree hash separately from a normalized (`tr -d '\r' | sha256sum`) semantic hash, and do not call a line-ending-only difference a source divergence.
- Confirm paused or unmodified artifacts by exact recorded SHA-256 and mtime, not by directory presence. A local partial edit is not evidence that it reached the CI snapshot, reviewed manifest, plan, or live state.
- Report each owned path as: worktree status, hash, whether it matches the CI SHA, what differs, and whether it is paused/absent. Explicitly name checks and hosts not inspected; do not present a handoff as completing the broader project.

## Blocked is a status claim too

"Blocked" asserts that no remaining path can produce the result, so it needs the same evidence as "done". Before reporting it:

- Enumerate the paths that could still work: the real browser with the challenge waited out or clicked, an alternate URL or entry point, an API, email, a credential already on disk, or the same facts obtainable from another system.
- Attempt them, or state explicitly which you did not attempt and why.
- Validate the identifier before calling the credential bad. A failed login can be a typo in the email domain or username, not a wrong password: read the exact id, correct obvious misspellings, retry once, then report authentication failure. Authentication and delivery are separate proofs; a mailbox can log in while messages to another address still fail for a DNS reason.
- When you do stop, list what was tried and what remains untried.

A premature "blocked" costs more trust than a slow attempt: the owner reads it as refusing to try.

## Red Flags - STOP

- Using "should", "probably", "seems to"
- Expressing satisfaction before verification ("Great!", "Perfect!", "Done!", etc.)
- About to commit/push/PR without verification
- Trusting agent success reports
- Relying on partial verification
- Thinking "just this once"
- Tired and wanting work over
- **ANY wording implying success without having run verification**

## Rationalization Prevention

| Excuse | Reality |
|--------|---------|
| "Should work now" | RUN the verification |
| "I'm confident" | Confidence ≠ evidence |
| "Just this once" | No exceptions |
| "Linter passed" | Linter ≠ compiler |
| "Agent said success" | Verify independently |
| "I'm tired" | Exhaustion ≠ excuse |
| "Partial check is enough" | Partial proves nothing |
| "Different words so rule doesn't apply" | Spirit over letter |

## Key Patterns

**Tests:**
```
✅ [Run test command] [See: 34/34 pass] "All tests pass"
❌ "Should pass now" / "Looks correct"
```

**API route wiring:**
```
✅ Open route.ts; export list shows GET/POST; empty POST returns 422, not 405
❌ "The handler exists and its unit test passes."
```

**Regression tests (TDD Red-Green):**
```
✅ Write → Run (pass) → Revert fix → Run (MUST FAIL) → Restore → Run (pass)
❌ "I've written a regression test" (without red-green verification)
```

**Build:**
```
✅ [Run build] [See: exit 0] "Build passes"
❌ "Linter passed" (linter doesn't check compilation)
```

**Requirements:**
```
✅ Re-read plan → Create checklist → Verify each → Report gaps or completion
❌ "Tests pass, phase complete"
```

**Multi-item completion reports:**
```
✅ Enumerate every named item → Run the probe that would fail if that item were undone → Report verified vs unverified
❌ A green suite, a build, or a commit for one item as proof of the rest; a skipped env-gated lane as evidence
```

**Agent delegation:**
```
✅ Agent reports success → Check VCS diff → Verify changes → Report actual state
❌ Trust agent report
```

**Audit/review deliverables (same rule, different shape):** a static-only pass
(grep, read, eyeball) is NOT sufficient evidence for "I audited X" or "here
are the issues" — the owner reads a grep pass as a shallow pass. Run the
verification lanes the repo already defines (test suite, typecheck, build,
contract/check scripts) as part of the audit; executed results find real bugs
that reading never surfaces, and unexecuted claims get challenged.

## When To Apply

**ALWAYS before:**
- ANY variation of success/completion claims
- ANY expression of satisfaction
- ANY positive statement about work state
- Committing, PR creation, task completion
- Moving to next task
- Delegating to agents

**Rule applies to:**
- Exact phrases
- Paraphrases and synonyms
- Implications of success
- ANY communication suggesting completion/correctness
