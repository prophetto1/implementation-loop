# Implementation Loop

[![runner tests](https://github.com/prophetto1/implementation-loop/actions/workflows/test.yml/badge.svg)](https://github.com/prophetto1/implementation-loop/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

![The Implementation Loop: seven stages with a watchtower sidecar, evaluator, verifier and contract gates](docs/loop.png)

A seven-stage delivery loop that carries work from requirements to verified completion: requirements → plan → plan review + approval → implementation → implementation evaluation → fix findings → verification. Every handoff is a JSON contract, and a deterministic runner owns the state machine.

| | |
| --- | --- |
| **Builder** | One continuous session owns requirements, planning, building and fixing (stages 1, 2, 4, 6). |
| **Reviewers** | An independent evaluator approves the plan and reviews the implementation by rule; a verifier signs off only on re-run evidence (stages 3, 5, 7). |
| **Watchtower** | A read-only sidecar watches the builder during implementation and fixing, recording drift, stalls, scope creep and unverified claims (stages 4 and 6). |
| **Contracts** | Every stage writes a JSON artifact with a verdict envelope, validated against its JSON Schema and artifact guardrails. |
| **Orchestrator** | Deterministic runner (scripts/pipeline.mjs + runner/runner.mjs) owns SQLite state, script-enforced edges, stage hooks and validation — it loads no skill and reads no prompt file. |
| **Skills & audit** | Portable SKILL.md skills; after iffy runs (REWORK, FINDINGS, FAIL, findings or watch irregularities) or every `blindReviewEvery` clean runs (default 5), a cold plan-agnostic blind reviewer audits the finished implementation from the code alone. |

**Stages:** 1 Requirements → 2 Plan → 3 Plan review (evaluator approves or sends back) → 4 Implementation → 5 Implementation review → 6 Fix findings → 7 Verification → Done.

- **Room messages** — run members coordinate through an in-run message log (`runner/message.mjs`, `runs/<run-id>/messages/room.ndjson`).
- **Blind reviewer** — a cold, plan-agnostic post-run audit triggered after iffy runs or periodically (`08-blind-review.json`).

## Layout

| Path | What it is |
| --- | --- |
| `plugin.json` | Manifest: stages, edges, roles, watchtower, sessions, blind review, contracts, scripts, skills |
| `contracts/` | One JSON Schema/contract per stage + `evaluation`, `findings`, `watchtower`, `machine`, `blind-review` contracts and `index.json` |
| `runner/` | Deterministic runner: `runner.mjs`, `dispatch.mjs`, `verdict.mjs`, `guardrails.mjs`, `state.mjs`, `gates.mjs`, harnesses (`fake`, `command`, `launcher`), `message.mjs`/`room.mjs` |
| `scripts/` | State machine and SQLite store (`pipeline.mjs`, `pipeline-db.mjs`) |
| `skills/` | The 9 portable `SKILL.md` skills used by the stages |
| `hooks/`, `storage/`, `sandbox/` | Stage hook, SQLite schema, WSL2 Docker sandbox |
| `roles.md`, `references/`, `docs/` | Role definitions, prior-art notes, loop diagram |
| `package.json`, `.github/workflows/` | Test script / engines declaration and CI (Node 22 & 24) |
| `LICENSE` | MIT license |

## Quick start

Requires **Node.js 22.5+** — the state store uses Node's built-in `node:sqlite` (developed on Node 24). No npm dependencies.

```bash
# One complete fake run (no model calls)
node runner/runner.mjs demo-1 --title "Demo run" --harness fake
```

Artifacts land in `runs/demo-1/` (`01-requirements.json` … `07-verification.json`, `04-watch.json`, prompts, `messages/room.ndjson`, `notifications.log`); state lives in `runs.db`. Inspect it with:

```bash
node scripts/pipeline.mjs show demo-1 --db runs.db
```

**Living run journal (durations per part).** The runner rewrites `timeline.json`, `timeline.html` and `JOURNAL.md` inside `runs/<run-id>/` on every stage enter, transition, watchtower report, blind review and gate event. The journal records each stage attempt's start/end/duration and verdict, sidecar (watchtower, blind review) timing, a chronological event log and an artifact snapshot. Regenerate or inspect it manually:

```bash
node runner/timeline.mjs demo-1 --write   # refresh timeline.json / timeline.html / JOURNAL.md
node runner/timeline.mjs demo-1           # print the stage table to the terminal
```

Run the runner test suite:

```bash
npm test        # node --test runner/tests/runner.test.mjs
```

Scripted fake runs can exercise the loop-back paths:

```json
{ "verdicts": { "3": ["REWORK", "APPROVED"], "5": ["FINDINGS", "PASS"], "7": ["FAIL", "PASS"] } }
{ "verdicts": { "5": ["PLAN_DRIFT", "PASS"] } }
```

```bash
node runner/runner.mjs demo-loops --harness fake --fake-script plan.json
```

## What a stage output looks like

Every stage writes one JSON document whose top level is the verdict envelope plus the stage payload; evaluation stages (3 and 5) embed their structured `evaluation` object. Trimmed example — `runs/<run-id>/05-implementation-review.json`:

```json
{
  "stage": 5,
  "runId": "example-run",
  "skill": "evaluating-implemented-plan",
  "verdict": "PASS",
  "note": "Implementation matches the approved plan; all checks rerun",
  "findings": [],
  "date": "2026-12-22",
  "inputsReviewed": ["02-plan.json", "04-implementation.json", "04-watch.json", "06-findings.json", "06-watch.json"],
  "ruleApplied": "Every requirement covered, 0 blocking findings, every W-xx resolved → PASS",
  "checksPerformed": [
    { "check": "Every requirement has a coverage row", "passed": true },
    { "check": "No blocking findings open", "passed": true }
  ],
  "observations": [],
  "evaluation": {
    "evaluator": { "role": "implementation-evaluator" },
    "verdict": "PASS",
    "planHash": "0000000000000000000000000000000000000000000000000000000000000000",
    "coverage": [{ "requirement": "R-01", "status": "covered", "evidence": "04-implementation.json §3 / src/x.ts:42" }],
    "priorFindings": [{ "id": "F-01", "disposition": "addressed", "evidence": "06-findings.json" }],
    "watchIrregularities": [{ "id": "W-01", "disposition": "resolved", "evidence": "path:line / command output" }],
    "counts": { "requirements": 1, "covered": 1, "missing": 0, "critical": 0, "high": 0, "medium": 0, "low": 0 }
  }
}
```

Every stage contract in `contracts/` carries the full JSON Schema and a complete `example` object you can copy.

## Loop rules

- Each stage writes one JSON artifact that carries its contract content plus the verdict envelope (`verdict.schema.json`); there is no separate verdict file.
- Stage 3 records the approved plan hash and writes `approved-plan-handoff.json`, delivered to both the builder and the watchtower.
- A positive verdict (`APPROVED`, `PASS`) is rejected if any finding is `critical`/`high`, if coverage is missing/partial, or if any open finding/watch irregularity is not dispositioned.
- Artifact guardrails check required sections/fields; rejected output is re-dispatched with the failure list appended to the next prompt (auto-repair), up to `workerRetries`.
- The builder gets two plan trials (stage 2 attempts 1 and 2). A second stage-3 `REWORK` routes the plan to the **finalization pass** (stage 3 attempt 3): `REWORK` is no longer accepted there, and the evaluator finalizes the plan itself (editing `02-plan.json` to close the remaining findings and coverage gaps) and returns `APPROVED`. The finalized plan goes back to the builder for a cursory check before implementation starts; `finalizedBy: "evaluator"` is recorded in `approved-plan-handoff.json`.
- Implementation repair cycles are capped at 5; stage 7 `PASS` is the only path to `done`.
- Stage 5 `PLAN_DRIFT` is for a plan-reality gap the builder cannot repair against the approved hash. It clears the approval and returns the run to stage 3; reapproval requires an amended `02-plan.json`.

## Configuration

`runner/runner.config.json` holds defaults (DB, runs root, skills root, harness, worker profiles). Worker mode (`--harness workers`) launches real agents through `runner/harnesses/launcher.mjs`. Put your own launcher settings in `runner.config.local.json` (gitignored) and pass `--config runner.config.local.json`:

```json
{
  "harness": "workers",
  "workerProfiles": {
    "builder":   { "harness": "launcher", "launcher": "my-agent-cli", "family": "prompt-file", "session": "builder" },
    "watcher":   { "harness": "launcher", "launcher": "my-agent-cli", "family": "prompt-file", "session": "watcher" },
    "evaluator": { "harness": "launcher", "launcher": "my-agent-cli", "family": "prompt-file", "session": "evaluator" },
    "verifier":  { "harness": "launcher", "launcher": "my-agent-cli", "family": "prompt-file", "session": "verifier" }
  },
  "workers": { "1": "builder", "2": "builder", "3": "evaluator", "4": "builder", "5": "evaluator", "6": "builder", "7": "verifier" }
}
```

A profile's `family` selects the CLI argument shape: `prompt-file` (`--prompt-file`, optional session ids), `query-file` (`--query-file --oneshot`), `stdin-dash` (`-p -`) or `stdin-print` (`-p`). The default harness is `fake`, which needs no models or credentials.

See `roles.md` for role boundaries and `contracts/index.json` for the contract map.

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). CI runs `npm test` on Node 22 and 24.

## License

MIT — see [LICENSE](LICENSE).
