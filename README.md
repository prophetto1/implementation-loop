# Implementation Loop

A seven-stage, contract-gated delivery loop for coding agents. The loop is driven by a deterministic runner (Node.js + SQLite) that owns the state machine, validates every stage output against JSON Schemas and artifact guardrails, and advances only on a valid verdict.

**Stages:** 1 Requirements → 2 Plan → 3 Plan review (evaluator approves or sends back) → 4 Implementation → 5 Implementation review → 6 Fix findings → 7 Verification → Done.

- **Builder** — one continuous session owns requirements, planning, implementation and fixes (stages 1, 2, 4, 6).
- **Watchtower** — a read-only sidecar that watches the builder during stages 4 and 6 and records drift, stalls, scope creep and unverified claims (`04-watch.json`, `06-watch.json`).
- **Evaluator** — independently reviews the plan (3: `APPROVED` / `REWORK`) and the implementation (5: `PASS` / `FINDINGS`).
- **Verifier** — signs off only on re-run evidence (7: `PASS` / `FAIL`).
- **Blind reviewer** — a cold, plan-agnostic post-run audit triggered after iffy runs or periodically (`08-blind-review.json`).
- **Room messages** — run members coordinate through an in-run message log (`runner/message.mjs`, `runs/<run-id>/messages/room.ndjson`).

## Layout

| Path | What it is |
| --- | --- |
| `plugin.json` | Manifest: stages, edges, roles, watchtower, sessions, blind review, contracts, scripts, skills |
| `contracts/` | One JSON Schema/contract per stage + `evaluation`, `findings`, `watchtower`, `machine`, `blind-review` contracts and `index.json` |
| `runner/` | Deterministic runner: `runner.mjs`, `dispatch.mjs`, `verdict.mjs`, `guardrails.mjs`, `state.mjs`, `gates.mjs`, harnesses (`fake`, `command`, `launcher`), `message.mjs`/`room.mjs` |
| `scripts/` | State machine and SQLite store (`pipeline.mjs`, `pipeline-db.mjs`) |
| `skills/` | The 9 portable `SKILL.md` skills used by the stages |
| `hooks/`, `storage/`, `sandbox/` | Stage hook, SQLite schema, WSL2 Docker sandbox |
| `roles.md`, `references/` | Role definitions and prior-art notes |

## Quick start

Requires Node.js 20+ (developed on Node 24).

```bash
# One complete fake run (no model calls)
node runner/runner.mjs demo-1 --title "Demo run" --harness fake
```

Artifacts land in `runs/demo-1/` (`01-requirements.json` … `07-verification.json`, `04-watch.json`, prompts, `messages/room.ndjson`, `notifications.log`); state lives in `runs.db`. Inspect it with:

```bash
node scripts/pipeline.mjs show demo-1 --db runs.db
```

Run the runner test suite:

```bash
node --test runner/tests/runner.test.mjs
```

Scripted fake runs can exercise the loop-back paths:

```json
{ "verdicts": { "3": ["REWORK", "APPROVED"], "5": ["FINDINGS", "PASS"], "7": ["FAIL", "PASS"] } }
```

```bash
node runner/runner.mjs demo-loops --harness fake --fake-script plan.json
```

## Loop rules

- Each stage writes one JSON artifact that carries its contract content plus the verdict envelope (`verdict.schema.json`); there is no separate verdict file.
- Stage 3 records the approved plan hash and writes `approved-plan-handoff.json`, delivered to both the builder and the watchtower.
- A positive verdict (`APPROVED`, `PASS`) is rejected if any finding is `critical`/`high`, if coverage is missing/partial, or if any open finding/watch irregularity is not dispositioned.
- Artifact guardrails check required sections/fields; rejected output is re-dispatched with the failure list appended to the next prompt (auto-repair), up to `workerRetries`.
- The attempt cap is 5; stage 7 `PASS` is the only path to `done`.

## Configuration

`runner/runner.config.json` holds defaults (DB, runs root, skills root, harness, worker profiles). Worker mode (`--harness workers`) launches real agents through `runner/harnesses/launcher.mjs`; edit the `workerProfiles` entries for your own launcher command. A profile's `family` selects the CLI argument shape: `prompt-file` (`--prompt-file`, optional session ids), `query-file` (`--query-file --oneshot`), `stdin-dash` (`-p -`) or `stdin-print` (`-p`). The default harness is `fake`, which needs no models or credentials.

See `roles.md` for role boundaries and `contracts/index.json` for the contract map.
