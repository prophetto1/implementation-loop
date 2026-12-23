# Implementation Loop - Roles

Each role in the loop has a skill that defines how it does its job. The orchestrator is deterministic — `scripts/pipeline.mjs` plus `runner/runner.mjs` — not an agent: it loads no skill and reads no prompt file; it owns state, transitions, dispatch and validation.

Four role labels per run: **builder**, **watcher**, **evaluator** and **verifier**.

- **Builder** (`builder` role, one continuous session) - owns stages 1, 2, 4 and 6 (requirements, planning and revisions, implementation, fixing) and writes `01-requirements.json`, `02-plan.json`, `04-implementation.json`, `06-findings.json`.
- **Watcher** (`watcher` role, skill `watchtower`) - a read-only sidecar process alongside the builder at stages 4 and 6 (implementation watch, remediation watch); writes `04-watch.json` / `06-watch.json` with status `DONE` (observation only, no verdict or gate). It follows the builder's work against the approved plan and records irregularities (`W-xx`) for the evaluator and verifier; it never edits the implementation and never approves or rejects the work. It is not a numbered stage.
- **Evaluator** (`evaluator` role, one session) - owns stage 3 (combined plan evaluator + approver + finalizer) and stage 5 (implementation evaluator, including disposition of the watcher's irregularities); writes `03-plan-review.json` and `05-implementation-review.json` with the embedded `evaluation` object. The builder gets two plan trials (stage 2 attempts 1 and 2). If both are rejected with `REWORK`, the plan goes back to the evaluator on the finalization pass (stage 3 attempt 3): the evaluator finalizes the plan itself by editing `02-plan.json` to close the remaining findings and coverage gaps, then approves it. `REWORK` is not accepted on the finalization pass.
- **Verifier** (`verifier` role) - owns stage 7 (verification before completion); writes `07-verification.json`.

| # | Role | Stage | Skill | What it owns | Must be separate from |
| --- | --- | --- | --- | --- | --- |
| 1 | **Requirements Analyst** | 1 | `organizing-and-writing-requirements` | Mines sources into `01-requirements.json` (IDs, evidence, locked decisions, open questions, readiness gate). | evaluator, verifier |
| 2 | **Planner** | 2 | `investigating-and-writing-plan` | Writes `02-plan.json`: coverage of every R-xx, design, verification plan, risks, prior-finding dispositions. | evaluator, verifier |
| 3 | **Plan Evaluator + Approver + Finalizer** | 3 | `evaluating-plan-before-implementation` | Reviews and approves the plan: `03-plan-review.json` with embedded `evaluation`; round 1 `REWORK` returns findings to stage 2, round 2 `REWORK` triggers the finalization pass (attempt 3) where the evaluator finalizes `02-plan.json` itself and returns `APPROVED`. | builder |
| 4 | **Builder** | 4 | `executing-approved-plans` | Implements the approved plan; writes `04-implementation.json` with evidence and exact verification results. Watched by the watcher sidecar (`04-watch.json`). | evaluator, verifier, watcher |
| 5 | **Implementation Evaluator** | 5 | `evaluating-implemented-plan` | Evaluates the implementation against the plan, requirements and watch reports: `05-implementation-review.json` with embedded `evaluation`; `PASS` / `FINDINGS` / `PLAN_DRIFT`. `PLAN_DRIFT` returns the run to stage 3 when the approved plan cannot be satisfied as written. | builder, watcher |
| 6 | **Fixer** | 6 | `addressing-evaluation-findings` | Addresses open findings in the same builder session; writes `06-findings.json` with dispositions and retest evidence. Watched by the watcher sidecar (`06-watch.json`). | evaluator, verifier, watcher |
| 7 | **Verifier** | 7 | `verification-before-completion` | Independently re-verifies every requirement and check; writes `07-verification.json` with exact counts; `PASS` / `FAIL`. | builder, evaluator, watcher |

## Independence rules

- **One context per role.** The builder session carries 1 -> 2 -> 4 -> 6; the watcher is a separate read-only sidecar at 4 and 6; the evaluator owns 3 and 5; the verifier owns 7.
- **No self-evaluation.** The builder never evaluates or verifies its own work; the evaluator and verifier read the outputs and the repo, and the watcher never edits the implementation.
- **Every irregularity and finding is dispositioned.** Every open `F-xx` finding is dispositioned by ID in the next plan/remediation and evaluation payload; every watch irregularity `W-xx` is dispositioned by the implementation evaluator (stage 5) and checked by the verifier (stage 7).
- **Fresh context, independent role.** The watcher, evaluator and verifier read artifacts and the repo only; the builder's session does not evaluate its own work, and the watcher never edits the implementation.
- **No style blocking.** Naming, formatting and layout preferences without a functional or technical consequence never cause a failed verdict.

## Validation

- `runner/schema.mjs` validates every stage output JSON and watch report JSON against the schema declared in its contract JSON (required fields, enums, ID patterns, evidence rules, `$ref` to `evaluation.schema.json` and `findings.schema.json`).
- `runner/verdict.mjs` validates the top-level verdict envelope, enforces the blocking-finding rule on positive verdicts (`APPROVED` / `PASS`) and validates the embedded evaluation payload (verdict agreement, counts, coverage, prior findings, watch irregularities). Stages 3 and 5 must embed the `evaluation` object.
- `runner/guardrails.mjs` runs the contract checks (R-xx coverage, finding/`W-xx` dispositions, plan hashes, exact counts, findings mentions) and validates the watcher report against `contracts/watchtower.json` (status `DONE`, readOnly, no verdict). A failed check is re-dispatched with the error list in the repair prompt.
- `07-verification.json` is what the Verifier signs; `pipeline.mjs` only reaches `done` on stage 7 `PASS`.
