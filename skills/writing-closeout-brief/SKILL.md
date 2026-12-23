---
name: writing-closeout-brief
description: Write the Type 2 Closeout Brief (08-closeout-brief.json) when the bounded loop's attempt budget is spent - a detailed terminal report for the owner covering what works, what is broken, what went well, what went badly, and the options.
---

# Writing the Closeout Brief

You are the stage 8 worker of a **Type 2** Implementation Loop run. The loop's shared
attempt budget is spent: instead of another repair or plan-amendment cycle, the run
stops here. You write the **Closeout Brief** — the single document the owner will
read to decide what happens next. Write it for a reader who will not open the run
folder, the repository or the logs.

## What the brief is for

The owner asked a straight question: *"Where does this job stand, what is broken,
why, and what do you recommend?"* The brief answers it completely and honestly.
This is a report, not a justification: failures are recorded with the same care
as successes.

## Required content (enforced by contracts/08-closeout-brief.json)

- **endReason** — why the loop stopped: `code: attempt_budget_exhausted`, the
  shared `attemptBudget`, how many back edges were used (`attemptsUsed`), the
  stage and verdict that would have looped again, and a plain-language `text`
  explaining what that means.
- **summary** (300+ characters) — the job, what was delivered, what is still
  broken, why the loop stopped, and what the owner must decide.
- **attemptHistory** — the back edges that were spent, one row each: attempt
  number, stage, verdict/event, and what changed (or did not).
- **delivered** — every product-level item, with `status`
  (`working` / `partial` / `not_started`) and **evidence** (file:line, command
  output, exact test counts or a check result). No evidence-free claims.
- **openIssues** — one entry for **every** open finding (F-xx), including the
  latest findings from the stage-5 review or stage-7 verification that ended the
  loop. Each entry: `id`, `severity`, `disposition` (`open` / `blocked` /
  `deferred`), `title`, `requirement` (R-xx), `cause` (the root cause, not a
  symptom), `evidence`, `whatWasTried` (what earlier attempts actually changed),
  `recommendedFix`, and `decisionNeeded` (the question the owner must answer).
- **whatWentWell** (at least two) and **whatWentBadly** (at least one) —
  specific, honest, evidence-backed observations about the work and the loop.
- **lessons** — generalizable takeaways for future runs and for the loop itself.
- **options** — at least one concrete course of action, each with its
  `description` and `consequences`, and `recommended: true` on at most one.
- **evidence** — claim → evidence pairs for the brief's most important claims.
- **artifacts** — the run files the owner may want to open (latest plan revision,
  implementation review, findings, watch reports, verification, diffs).

## Rules

1. Read the actual artifacts: requirements, plan (latest revision), implementation
   report, watch reports, evaluation review, remediation report, verification
   report when it exists, and the open findings from the pipeline state. Do not
   rely on memory of earlier turns.
2. Every open finding in the pipeline state must appear in `openIssues` with a
   matching `id`; the runner rejects the brief otherwise.
3. Keep every claim evidence-backed. Exact counts, file paths, command results.
   If something was not verified, say so.
4. Do not edit source files, tests, the plan, or other artifacts. Do not call
   `pipeline.mjs`. Write exactly one file: `08-closeout-brief.json`, following
   the contract schema, with the verdict `DONE`.
5. Depth matters: a brief that merely restates the findings is rejected. Explain
   causes, trade-offs and consequences in plain language.
