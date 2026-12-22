---
name: addressing-evaluation-findings
description: Use when verifying reports, evaluations, or test findings.
---

# Addressing Evaluation Findings

## Overview

An evaluation report is a set of *claims*, not truth. It may be fully accurate,
partially accurate, or materially wrong. Before you touch a single file, you
must prove which category it falls into — because blindly executing a wrong
evaluation causes more damage than the original findings.

This skill is the sibling of `taking-over-investigation-and-plan`. That skill
treats an inherited *plan* as claims to verify; this skill treats an inherited
*evaluation* the same way. Both use the same trust-matrix discipline.

**Core principle:** Three-way verification before any action. Root cause, not
symptom. Evidence before completion claims. The plan file decision is always
explicit.

**Substance-only rule:** Findings are accepted, classified, remediated, and reported based on their functional or technical substance and supporting evidence. Report headings, order, tables, templates, checkboxes, fixed status wording, sentence counts, exact inventories, and absent evaluator-supplied severity labels must not cause rejection or affect disposition.

**Announce at start:** "I'm using the addressing-evaluation-findings skill to
verify the evaluation against the plan and reality, address confirmed findings
at the root-cause level, and update the plan file before reporting back." In
Mode 0, announce the advisory variant instead: verify the evaluation and return
a per-finding verdict without editing code or plan.

**REQUIRED READ:** Read this file in full before acting on any evaluation
output. Do not jump to fixes based on finding severity alone. Do not collapse
phases. Do not skip the accuracy gate. Do not batch verifications.

## The Rule

No fix without a verified finding. No verified finding without a three-way
comparison (evaluation ↔ plan ↔ reality). No completion claim without fresh
verification evidence. No report without an explicit plan-file decision.

If you cannot restate the plan's contract from memory, you are not ready to
assess the findings. Re-read the plan.

If the evaluation is materially wrong, the evaluation itself is the problem —
you stop, report the irregularity, and do not touch code or plan.

## When to Use

- The owner hands you an evaluation, audit, or issue list and asks which
  findings and recommended directions you agree with, or asks for a second
  opinion before authorizing work (Mode 0: Advisory)
- You received structured output from `evaluating-plan-before-implementation`
  (Mode 1: Plan Revision)
- You received structured output from `evaluating-implemented-plan`
  (Mode 2: Implementation Remediation)
- You received findings from `blind-implementation-review` that need
  disposition (Mode 2 variant)
- An evaluator has flagged findings that require disposition before
  re-evaluation can proceed
- You are inheriting an evaluation from another agent or session
- Another agent or session hands you a completed test run's failure list, triage table,
  or readiness-gate summary and asks you to confirm its accuracy or pick up work from it

## When NOT to Use

- The evaluation hasn't happened yet — use `evaluating-plan-before-implementation`
  or `evaluating-implemented-plan` first
- You are writing a plan from scratch — use `investigating-and-writing-plan`
- You are debugging a runtime failure unrelated to a prior evaluation — use
  `comprehensive-systematic-debugging`
- You are executing approved tasks — use `executing-approved-plans`
- The evaluation is too ambiguous to identify distinct claims or lacks enough information to verify them even after reasonable interpretation — request the missing substance first

## Mode Selection

Pick your mode before Phase 0. It determines what Phase 3 means — remediation,
plan revision, or an advisory verdict with no edits.

| Mode | Evaluation source | What Phase 3 fixes |
|------|-------------------|--------------------|
| **Mode 0: Advisory** | An evaluation, audit, or issue list the owner asks you to assess | Nothing — returns a per-finding verdict and a recommended sequence; no code or plan edit |
| **Mode 1: Plan Revision** | `evaluating-plan-before-implementation` | The plan document only — no code exists yet |
| **Mode 2: Implementation Remediation** | `evaluating-implemented-plan` or `blind-implementation-review` | The code, AND the plan file decision is mandatory |

State your mode explicitly in your Phase 0 announcement.

### Mode 0 — Advisory disposition

Use this mode when the deliverable is your judgment, not a fix: the owner wants
to know which findings are real, which directions are optimal, and what to do
first. Run Phases 0–2 unchanged — the evaluation is still a claim set — then
stop before Phase 3.

For every finding, report:

- **Verdict** — Agree, Partially agree, or Disagree with the finding and with
  its recommended direction separately. A correct diagnosis and a correct
  mechanism are two claims; evaluate both.
- **Evidence anchor** — the `file:line`, predicate, test, or command output that
  proves or refutes the claim. A finding can quote real code and still
  misclassify its severity or miss a second control.
- **Severity class** — `Live` (reachable in the shipped product), `Latent`
  (needs a non-default config, an upgraded install, or an unbuilt path),
  `Design` (target-architecture gap, not a current defect), `Proof` (acceptance
  unproven, not a code defect), or `Record` (stale approval or citation).
  This classification is what keeps twenty-four items from reading as
  twenty-four equal emergencies.
- **Correction** — when the direction is right but the mechanism is wrong, say
  what you would do instead and why. A new role where an existing role already
  expresses the policy, a storage noun that names an unprovisioned domain, or a
  default that duplicates an existing guard are all mechanism errors worth
  rejecting even when the finding is confirmed.

Before writing the verdict, check three things the evaluation may have missed:

1. **Current authority.** Has an owner decision or a just-landed plan changed
   the item's urgency or made its premise obsolete? Do not re-open a settled
   decision to satisfy an older finding.
2. **HEAD.** Is the item already fixed since the evaluation was written? A stale
   finding is `Obsolete`, not `Confirmed`.
3. **The second control.** An endpoint may also require a loopback client, a
   launcher may already refuse the unsafe bind, a committed allowlist may be
   empty. Read the whole gate, not the one line the evaluation cites.

Verify approval and hash claims by computing them: hash the cited file raw and
with CRLF normalized to LF, and read the sidecar's actual key (`plan_hash`,
`plan_sha256`, and `sha256` all occur). Do not credit an approval you did not
recompute.

The advisory report ends with a recommended sequence, not an implementation.
Small independent security fixes come before design papers; a current regression
comes before new acceptance runs. If the owner then authorizes remediation,
switch to Mode 1 or 2 and re-run the accuracy gate.

### Test-run failure triage — advisory checklist

When the claim set is a completed test run's failure list or readiness-gate summary,
run `references/test-run-triage-verification.md`. The core rules:

- Recompute counts from JUnit XML and the run status/manifest; reconstruct repo node IDs
  and diff against any historical failure manifest before accepting the group totals.
- Verify each non-obvious root cause at the failing assertion or runner override. A
  harness monkeypatch that bypasses stock normalization, or a test polling a renamed
  output file, can be misclassified as a product or runtime defect; call pure lane
  validators before accepting a one-line env-fix estimate.
- Check `git status`, diffs, and mtimes before editing the files named in the triage;
  another session may already be applying the fixes while you review. Verify their
  targeted nodes read-only and name non-overlapping work you can take.
- Report verdict per item, correct wrong effort/classification claims, and separate the
  owner's real need (classification ruling, frozen full rerun, or product fix) from test
  hygiene and deferred gates.
- Distinguish a one-off harness fix from a durable checked-in lane, and use
  `references/platform-runtime-defect-verification.md` for a claimed OS/library/runtime
  defect: separate reproduction, observed state, and source-derived mechanism, and keep
  real-startup checks bounded in scratch.

### Generated data report / HTML audit — advisory checklist

When the claim set is a generated report or inventory page (HTML/CSV/JSON with counts,
samples and a recommendation), verify the data, not the prose. Run
`references/generated-report-audit.md` for the full probe recipe. The core rules:

- Extract the embedded data (JSON row tables and sample excerpts), recompute every headline
  count, size, percentage and group split from the live source root, and diff the indexed paths
  against disk now. Time-stamped reports go stale fast; concurrent cleanup deletes generated
  artifacts.
- Test stated exclusions: count eligible files inside every skipped directory. An exclusion
  rationale ("no markdown") can be false and silently drop docs from the index and downstream
  memory export.
- Re-verify sample excerpts, line numbers and headline quotes against source files (allow only
  explicit `…` cuts), and check duplicate handling: a one-row-per-content index may list a
  history/preimage copy while hiding the live path.
- Confirm the page's metadata effects in the consumer's manifest/items files, and trace every
  dependency of a recommendation ("current list", current decision, provenance archive,
  current-over-history retrieval). State whether the advice is lossless and which pointers
  break if an old root is retired.

### Author-side variant — responding to a review of your own artifact

When you wrote the artifact under review (specification, plan, design note), the
first deliverable is a disposition reply, not edits:

- For each finding, state accept / partially accept / dispute, and name the exact
  section that will change. Do not answer a review with a narrative or a status
  audit.
- Dispute only with a minimal runnable probe plus the code path that proves the
  mechanism wrong. If the premise is wrong but the underlying concern is real,
  accept the narrower finding rather than rejecting the review wholesale.
- Separate document text from product code. Accepted design findings that would
  require code changes (transport, scope, lifecycle, safety policy) wait for
  explicit owner approval; do not commit code while decisions are pending.
- If the owner asks for a correction pass, revise the artifact in place. Do not
  create a v2. Add a finding-status appendix with one disposition row per finding:
  spec fixed; spec fixed + code fixed with a test; spec fixed + decision recorded
  (code pending at a named stage); or accepted limitation with an owner decision.
  Update the reviewer-and-date header and bump the published revision.
- Make the appendix mechanically verifiable: check every finding ID is present and
  the disposition summary sums to the total; a count that does not add up is a
  defect in the appendix. Do not label a decided-but-unimplemented policy as fixed.
- Record owner decisions as dated decision-register entries and mark the affected
  open questions Resolved with a pointer to the decision; keep the question text
  visible rather than deleting it.
- Commit the review document alongside the revised artifact and any code fixes it
  approved as one change, state the code baseline the review measured against, and
  re-review against the new hash.

---

## Phase 0: Pre-Flight Gate

Before anything else, confirm you have every input. Missing any of these
means STOP and ask — do not proceed with partial inputs.

| Input | Why it matters |
|-------|----------------|
| Evaluation report (path or inline) | The set of claims you're verifying |
| Original plan file path | The contract the evaluation is measuring against |
| Mode (0, 1, or 2) | Determines Phase 3 application |
| Current git state (branch, HEAD) | Determines what "current reality" means for Mode 2 |
| Uncommitted changes (if any) | Must be known before you touch the worktree |

Additionally, confirm the evaluation contains identifiable findings and enough supporting detail to begin verification. A supplied verdict, severity label, table, or exact report structure is optional. If severity is absent, assign a provisional severity from the demonstrated impact and verify it like any other evaluator claim.

**Verify the evaluation target before disposition.** An evaluation may have
been written against a chat summary, a step list, an older revision, or another
lane's plan. If its cited plan path, hash, or line count does not match the file,
or it describes a summary rather than the file, treat its findings as
unverifiable and request a review of the actual artifact. Do not rewrite the
plan from summary-only findings, even when a finding sounds plausible.

**Stop condition:** Stop only when the claims cannot be distinguished or the missing evidence prevents verification. Request the specific missing substance; do not require the evaluator to reformat otherwise usable findings.

State the input set back to the user in your announce message, then proceed.

---

## Phase 1: Internalize the Triangle

The "triangle" is three artifacts you must hold in mind simultaneously:

```
             Evaluation Claims
                    /\
                   /  \
                  /    \
                 /      \
        Plan Contract — Current Reality
```

A finding is only valid when it identifies a true gap between the plan
contract and current reality. If the plan is silent on the topic, the
evaluator is speculating. If reality matches the plan, the finding is wrong.

### 1a — Read the evaluation report in full

No skimming. Every finding, every severity, every piece of evidence. Note
every file path, line number, and command the evaluator cited. Minor findings
are where evaluator errors hide — read them too.

### 1b — Re-derive the plan contract (channel `evaluating-implemented-plan`)

Read the plan file in full. By the time you finish, you must be able to
restate from memory:

- Platform API contract — every endpoint, verb, path, auth, request/response
  shape
- Observability surface — every trace, metric, structured log, allowed and
  forbidden attributes
- Database migrations — every filename, every schema effect, data impact
- Edge function scope (or the explicit zero-case)
- Frontend surface — required behavior, functionally significant mount and ownership seams, backend integration, and user-visible states
- Locked decisions, locked acceptance contract, frozen seams, explicit risks, completion criteria

**Gate:** If you cannot restate the contract from memory, you are not ready.
Re-read the plan until you can. This is non-negotiable.

### 1c — Observe current codebase reality (channel `taking-over-investigation-and-plan`)

For every axis the evaluation touches, independently observe the actual
current state. Use any read-only tool needed — do not modify anything in
Phase 1.

- **Mode 2 (post-implementation):** read the implementation files, run
  `git status`, run `git diff`, inventory new and modified files, re-run the
  plan's declared verification commands, check trace/metric emission if the
  evaluation flagged observability, read test outputs fresh
- **Endpoint wiring check:** for every endpoint the plan declares, read the
  route/adapter file and verify each HTTP verb is exported, then invoke at
  least one real request per endpoint family or run a source-level route
  contract test. Handler and database tests can pass while the framework
  route exports only `GET`, and the missing verb then returns `405` in
  production.
- **Mode 1 (pre-implementation):** observe the repo areas the plan claims are
  zero-cases or existing surfaces. The evaluator may have flagged a zero-case
  that's actually a creation case (or vice versa). Check whether referenced
  files, endpoints, and tables actually exist.

**Do not skip 1c.** Skipping independent reality observation is how workers
end up fixing things the evaluator imagined and missing things the evaluator
didn't see.

---

## Phase 2: Verify the Evaluation Itself

You now hold three things: evaluation claims, plan contract, reality. Build
the Finding Trust Matrix by checking each finding against the *other two*
points of the triangle.

### 2a — Finding Trust Matrix

For every finding in the evaluation, classify it:

| Classification | Meaning | Evidence required |
|----------------|---------|-------------------|
| **Confirmed** | Finding matches a real plan-vs-reality gap | File paths + line numbers + command output that reproduces the gap |
| **Contradicted** | Evaluator was wrong. Reality matches the plan. | File paths + line numbers + output proving the evaluator's claim is false |
| **Partially accurate** | Real issue, wrong characterization (wrong file, wrong severity, wrong cause) | What the evaluator got right + what they got wrong + evidence for both |
| **Obsolete** | Was true when evaluation ran but reality has since moved | Git log or file diff showing the change since evaluation |
| **Unverifiable** | Insufficient information to classify | What additional input is needed |
| **Over-scoped** | Real issue, but extends beyond the plan's agreed scope | Reference to the approved scope boundaries, frozen risks, or completion criteria |

Record every classification and its evidence in any clear form. The table below is optional:

```markdown
| # | Severity | Finding (brief) | Class | Evidence | Scope of fix |
|---|----------|-----------------|-------|----------|--------------|
| 1 | Critical | "Endpoint X missing auth" | Confirmed | `storage.py:47` lacks `Depends(require_superuser)` | Add dep injection + one test |
| 2 | Significant | "Trace name wrong" | Contradicted | `storage.py:52` shows correct name `storage.upload.reserve` | None |
```

### 2b — The Accuracy Gate (STOP condition)

After the matrix is built, apply the gate.

**Strict Critical rule:** ANY Critical finding classified as Contradicted or
Obsolete triggers a partial or full stop. Critical findings are the ones with
the most blast radius if wrong — a single contradicted Critical means the
evaluator's judgment on high-stakes items is unreliable, and that requires
human discussion before any fix work proceeds.

**Gate decision:**

| Condition | Action |
|-----------|--------|
| ≥ 50% of all findings (any severity) are Contradicted or Obsolete | **FULL STOP.** Skip to Phase 4 with an Evaluation Accuracy Report only. Do not touch code or plan. |
| Any single Critical finding is Contradicted or Obsolete | **PARTIAL STOP.** Report the contradicted Critical(s) with evidence. Ask the user to confirm whether to proceed on the Confirmed subset. Do not auto-proceed. |
| Any Critical finding is Unverifiable | **PARTIAL STOP.** Request additional information before Phase 3. |
| All Critical findings are Confirmed or Partially accurate, and ≥ 50% of total findings are actionable | Proceed to Phase 3 |
| Mixed non-Critical findings without clear majority | Present the matrix and wait for user direction |

**This is the "stop and report irregularity" step.** It is not optional. An
evaluation that was materially wrong is the single most expensive failure
mode in this workflow — it causes the worker to "fix" things that were never
broken and leave real defects in place.

**Optional Evaluation Accuracy Report organization** (for the full-stop case; headings and layout are non-binding):

```markdown
## Evaluation Accuracy Report — STOP

**Evaluation source:** [path]
**Plan reviewed:** [path]
**Mode:** [1 | 2]

**Verdict:** The evaluation is materially wrong. N of M findings
(X of Y Critical) are Contradicted or Obsolete.

### Contradicted / Obsolete Findings
For each:
- Quote the finding
- Quote the plan contract
- Quote the reality (file:line, command output, git state)
- Show the delta that proves the finding is wrong

### Recommendation
[Either: re-run the evaluator with a corrected prompt, or: discard this
evaluation and use a different source, or: ask for specific clarifications]

**No code or plan changes will be made until you direct.**
```

---

## Phase 3: Remediate Confirmed Findings

Only findings classified `Confirmed` (and optionally the accurate portion of
`Partially accurate`) proceed to Phase 3. Process them severity-ordered:
Critical → Significant → Minor. Never batch across severities.

For each Confirmed finding:

### 3a — Root-cause investigation (channel `comprehensive-systematic-debugging`)

The evaluator named the symptom. Your job is to find the cause.

1. **Reproduce the reported problem from reality**, not from the evaluation's
   description. Read the file. Run the command. See it yourself.
2. **Check recent changes** — `git log` on the affected files. Was there a
   recent change that introduced this?
3. **Trace the data flow** — where does the wrong value or behavior
   originate? Follow it back to its source.
4. **Identify the lowest layer** where the fix belongs — the plan? A shared
   decorator? A helper function? A migration? The config?
5. **State the root cause in one sentence:** "the actual cause is X because Y"

**Iron Law:** NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST. If you find
yourself typing a patch before you can articulate the root cause in one
sentence, stop.

**3+ failed fixes rule:** If you have attempted fixes for the same finding
three times without success, STOP. The problem is architectural, not
tactical. Report to the user and wait for direction. Do not try a fourth
patch.

### 3b — Develop the correct solution

Design the minimal fix that addresses the root cause. For each candidate:

- Does it fix the cause, or just the symptom?
- What cross-cutting impact does it have?
- Does the plan need to change (Phase 3c) in addition to the code?
- Will this fix survive the next evaluation?

If the correct fix requires a change outside the scope of the finding —
a shared helper, a locked decision, a different file, a contract section —
**STOP.** Present the scope question to the user. Do not silently widen
scope.

### 3c — Apply the fix (mode-specific)

**Mode 1 — Plan Revision:**

1. Edit the plan document only. No code changes exist to make.
2. Use targeted edits, not rewrites — you are producing v2.1, not scrapping
   v2. Unless the evaluation explicitly recommended "Rethink," the
   fundamental approach stays.
3. Follow `taking-over-investigation-and-plan` discipline: the revised plan
   must still satisfy the substantive functional and technical contract in full.
4. Re-lock any affected functional contracts (locked product decisions,
   observability, acceptance behavior, frozen seams, etc.).
5. Cross-reference check: every endpoint still has corresponding tasks;
   every migration still matches the data contract; callers still match backend contracts;
   completion criteria still reference declared functional items.

**Mode 2 — Implementation Remediation:**

1. Fix the code at the root-cause layer identified in 3a.
2. Apply `executing-approved-plans` scope discipline: no unrelated refactoring, no
   "while I'm here" cleanups, no undeclared functionality, no unrelated
   improvements. Internal helpers are permitted when they do not alter substantive scope or contracts. If you discover something else that needs modification,
   STOP and report it — do not silently fix it.
3. **Plan file decision is mandatory.** After the code fix lands, you MUST
   make and record an explicit decision about the plan file:
   - If the fix revealed the plan was wrong → **correct the plan**
   - If the fix changed a functionally significant ownership path, mount point, deployment seam, or compatibility boundary → **update the affected plan contract**
   - If the fix affected observability naming or attributes in a way that changes operational consumers or privacy rules → **update the Locked Observability Surface**
   - If the difference is only internal organization, helper placement, file count, or component count with no functional consequence → **do not update the plan for that difference alone**
   - If the fix preserved the plan as-is (the plan was correct and the code
     just needed to match) → **record "plan unchanged" in your Phase 4
     report with a one-sentence reason**
4. Record the plan decision (even if "unchanged") in the Phase 4 report.
   Silent pass-through is not allowed — the audit trail requires an
   explicit decision every time.

### 3d — Per-finding verification

Verify each fix *before* starting the next finding. Do not batch across
findings.

- Run the specific test or command that proves this finding is resolved
- Read the output; confirm the symptom is gone
- If the fix didn't work → do not attempt another fix reactively. Return
  to 3a with the new evidence and re-investigate.

**Audit/gate findings are coverage claims.** When the evaluator says a check
missed a class of violation, do not only patch the reported instance. Build a
disposable fixture or copy and introduce each claimed miss — a second `<h1>`, a
new palette class, a same-count raw-value swap — then confirm the updated check
fails for each. A green check on the current tree proves only that the tree fits
the baseline; it does not prove the check detects the class.

---

## Phase 4: Report with Fresh Evidence

### 4a — Pre-report gate (channel `verification-before-completion`)

For every claim you are about to make in the report, identify the command
that proves it, RUN that command fresh in this session, and READ the full
output. Claims without fresh verification evidence are disallowed.

The gate function:

```
BEFORE writing any claim in the report:
1. IDENTIFY the command that proves the claim
2. RUN the full command (fresh, in this session)
3. READ the full output and exit code
4. Only then write the claim + cite the evidence
```

If you cannot run the command (environment changed, service down, etc.),
state the claim as *unverified* — never imply success.

### 4b — Pre-completion self-audit (channel `executing-approved-plans`)

Before writing the report, run this checklist:

- [ ] Every Confirmed finding has a root-cause statement
- [ ] Every fix has fresh verification evidence
- [ ] Every Contradicted finding has evidence proving the evaluator was wrong
- [ ] Every Deferred finding has explicit user approval (no self-approved
      deferrals)
- [ ] Plan file decision is recorded (even if "unchanged") for every
      Confirmed Mode 2 finding
- [ ] No scope creep — no unrelated behavior or technical area changed beyond the verified finding set
- [ ] No silent deviations from the plan's locked decisions
- [ ] Cross-reference consistency still holds (plan internal references
      are valid)

Any unresolved substantive verification, scope, plan-contract, or evidence item → STOP. Do not write the report yet. Fix the gap or raise it. The checklist's formatting and checkmark syntax are optional.

### 4c — Finding Disposition Report

The report must communicate the disposition, evidence, root cause, fix, plan decision, blockers, and next state in any clear form. Exact headings, order, counts, checkboxes, and status labels are optional. The following is an illustrative template only:

```markdown
## Finding Disposition Report

**Evaluation source:** [path or reference]
**Original plan:** [plan file path]
**Mode:** [1: Plan Revision | 2: Implementation Remediation]
**Git state:** [branch @ HEAD sha at start] → [branch @ HEAD sha at end]
**Verdict of this disposition:** [Actionable | Blocked on user input | Evaluation Rejected]

### Accuracy Assessment (Phase 2 output)

- Total findings reviewed: N
- Confirmed: X
- Partially accurate: Y
- Contradicted: Z
- Obsolete: W
- Unverifiable: V
- Over-scoped: U

[If Evaluation Rejected: the rest of the report is the Evaluation Accuracy
Report from Phase 2b. Skip Phases 3 and 4b sections.]

### Contradicted / Obsolete Findings (No Action)

For each:
- Finding quote
- Plan says: [quote]
- Reality shows: [file:line evidence]
- Command output proving the evaluator was wrong

### Confirmed Findings — Root Cause and Fix

For each:
- **Finding:** [quote]
- **Root cause:** [one-sentence cause statement]
- **Fix applied:** [exact file:line changes]
- **Verification command:** [exact command]
- **Verification output:** [fresh output + exit code]

### Plan File Decisions (Mode 2)

For each Confirmed finding, state one of:
- **Plan updated:** [what changed in the plan and why]
- **Plan unchanged:** [one-sentence reason why the plan was already correct]

Cross-reference consistency check: [pass | gaps flagged: list]

### Deferred Findings (user-approved only)

For each: finding + justification + explicit user approval reference.

### Self-Audit Results

[Copy the Phase 4b checklist with actual checkmarks.]

### Status

- [ ] Ready for re-evaluation
- [ ] Blocked on user input: [what is needed]
- [ ] Evaluation rejected: [why]
```

### 4d — Return to chat

Post the report. Do not claim completion while any substantive self-audit item remains unresolved. State the actual status clearly; exact wording and checkbox format are optional. The loop closes when the re-evaluator says "Compliant" or "Approved," not when you think you're done.

---

## Stop Conditions (non-exhaustive)

Stop and ask your human partner when any of these occur:

- Phase 0: any required input is missing
- Phase 0: the evaluation's claims cannot be distinguished or essential verification evidence is unavailable
- Phase 1b: you cannot restate the plan contract from memory after
  re-reading
- Phase 2b: Accuracy Gate fires (full stop or partial stop)
- Phase 2b: Unverifiable Critical findings exist
- Phase 3a: root cause cannot be identified after reasonable investigation
- Phase 3b: correct fix requires scope outside the finding set
- Phase 3c: plan file update would require changing a locked decision the
  evaluator did not flag
- Phase 3a: 3+ failed fixes on the same finding
- Phase 4a: any claim cannot be backed by fresh evidence
- Phase 4b: any substantive verification, scope, plan-contract, or evidence item remains unresolved

**Stop means stop.** State the issue, preserve current state, wait for
direction. Do not improvise.

## Scope Discipline

- Never extend work beyond verified findings
- The only exception: functional cascade (changed endpoint shape → update callers, tests, acceptance evidence, and any affected plan contract)
- No refactoring, no cleanup, no "while I'm here"
- No undeclared functionality, no unrelated improvements; internal helpers are permitted when they do not alter substantive scope or contracts
- If you discover something else that needs fixing, STOP and report it —
  do not fix it under this skill

## Red Flags — STOP and Re-Read This Skill

| Thought | Reality |
|---------|---------|
| "The evaluator said it, so it's true" | Cross-check against reality. Evaluations are claims. |
| "I don't need to re-read the plan, I remember it" | The plan is the contract. Re-derive it. |
| "The finding is obvious, I can just fix it" | Root cause first. Evaluators name symptoms. |
| "I'll fix this small thing while I'm in the file" | Out of scope. Stop. Report. |
| "The plan is outdated, I'll fix the code but not the plan" | Mode 2 always requires an explicit plan decision. |
| "I'll report success and show the fix" | Did you run the verification command fresh? |
| "Most of the evaluation is right, I'll just fix the confirmed ones" | Did you pass the Accuracy Gate, or bypass it? |
| "The evaluator was wrong about X, but I'll fix X anyway to be safe" | Fixing contradicted findings is noise that hides the real signal. Don't. |
| "I'll defer this finding" | Only with explicit user approval. Self-deferral is invalid. |
| "2 fixes didn't work, one more might" | 3+ failed fixes = architectural problem. Stop. |
| "I'll batch verify at the end" | Per-finding verification. No batching. |
| "Plan unchanged" without stating why | Silent pass-through is disallowed. Record the reason. |
| "The evaluation is mostly right, so its directions are right" | Verify each mechanism separately; diagnosis and fix are different claims. |
| "The plan says implemented and verified" | Check the built commit and the deployed slot; uncommitted code is not installed proof. |

## Common Mistakes

- Treating the evaluation as source of truth instead of a claim-set to verify
- Skipping plan re-derivation ("I remember it")
- Jumping from finding to fix without root-cause investigation
- Batching verifications across findings instead of per-finding
- Silently updating the plan file without recording the change
- Silently leaving the plan file unchanged without recording the decision
- Claiming completion without running verification commands fresh
- Self-approving deferrals
- Fixing contradicted findings "just to be safe"
- Fixing confirmed findings while also fixing unrelated things in the same
  file
- Writing the report before running the self-audit checklist
- Applying evaluator-suggested patches verbatim without verifying they are
  even the correct fix
- Treating a deployment-state finding (a route returns 404, a process is missing,
  a service is down) as current without re-probing the served build; a rebuild
  or supervisor restart can make the finding obsolete between the evaluation
  and your reading, so probe live before assigning remediation work
- Trusting handler, unit, or database tests as proof that the framework's
  route/adapter layer exports every declared HTTP method
- Accepting an evaluation's "no critical defect" verdict without a real
  request smoke test across the critical endpoint families
- Treating a green audit/gate as proof that its scope covers the evaluator's
  mutation cases; a per-file value swap can keep the total unchanged
- Endorsing a recommended direction because its diagnosis is correct; the
  diagnosis and the mechanism are separate claims, and a wrong mechanism
  ships a new problem
- Scoring an audit by finding count or severity labels instead of classifying
  each claim as live, latent, design, proof, or record
- Crediting an approval hash without recomputing it over the cited file,
  including the CRLF-to-LF variant that legacy sidecars often used
- Treating a plan's "implemented and verified" as proof the installed artifact
  contains the change; check the built commit and the deployed slot

## What This Prevents

- Damage from acting on a wrong evaluation
- Symptom patches that leave root causes in place
- Plan drift hidden behind "the code is fixed now"
- Dishonest completion reports ("tests pass" without running tests)
- Scope creep disguised as "related fixes"
- Blindly accepting evaluation severity without verification
- Blindly rejecting evaluations because "the evaluator doesn't understand"
- Silent plan-file decisions that leave the next auditor with a lying
  contract

## Skill Family

| Skill | Timing | Purpose |
|-------|--------|---------|
| `brainstorming` | Before design | Clarify intent |
| `investigating-and-writing-plan` | Before build | Lock the contract |
| `taking-over-investigation-and-plan` | Handoff/recovery | Verify inherited plan |
| `evaluating-plan-before-implementation` | Before execution | Assess plan quality |
| `executing-approved-plans` | During build | Contract-aware execution |
| `evaluating-implemented-plan` | After build | Audit vs plan |
| `blind-implementation-review` | After build | Plan-agnostic assessment |
| **`addressing-evaluation-findings`** | **After evaluation** | **Three-way verify and remediate (this skill)** |
| `comprehensive-systematic-debugging` | After failure | Root cause analysis |
| `verification-before-completion` | Before completion claims | Evidence discipline |

## Disciplines Borrowed from Other Skills

This skill is a composition. When you encounter each phase, apply the
discipline of the source skill — do not improvise.

| Phase | Discipline | Source skill |
|-------|------------|--------------|
| 1b — re-derive plan contract | Contract re-derivation | `evaluating-implemented-plan` |
| 1c — observe reality | Inherited-state verification | `taking-over-investigation-and-plan` |
| 2a — Finding Trust Matrix | Inherited-claim classification | `taking-over-investigation-and-plan` |
| 3a — root-cause investigation | Iron Law + 4-phase debugging | `comprehensive-systematic-debugging` |
| 3c Mode 1 — plan rewrite | Required Plan Contract + re-lock | `taking-over-investigation-and-plan` |
| 3c Mode 2 — code fix | Scope discipline, drift detection | `executing-approved-plans` |
| 4a — pre-report gate | Evidence before claims | `verification-before-completion` |
| 4b — self-audit checklist | Pre-completion self-audit | `executing-approved-plans` |
