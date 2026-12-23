/**
 * Implementation Loop runner - run layout, stage table and role labels.
 * One run folder under runsRoot (default plugin/runs/<run-id>/):
 *   NN-*.json                 stage output JSON (contract schema + top-level verdict envelope)
 *   04-watch.json / 06-watch.json  watcher sidecar report (status DONE, no verdict)
 *   stage-<N>.prompt.md       prompt handed to the stage worker
 *   stage-<N>.watch.prompt.md prompt handed to the watcher sidecar while the builder runs
 *   stage-<N>.findings.json   runner copy of findings passed to pipeline.mjs --findings
 *   notifications.log         gate / transition notifications
 *
 * Seven numbered stages. Four role labels:
 *   builder    - one continuous session owns stages 1 requirements, 2 plan,
 *                4 implementation and 6 fix findings.
 *   watcher    - read-only sidecar alongside the builder at stages 4 and 6; writes
 *                04-watch.json / 06-watch.json (skill watchtower). Not a numbered stage.
 *   evaluator  - reviews and approves the plan (stage 3), finalizes the plan
 *                itself on the finalization pass when both builder plan trials
 *                were rejected (stage 3 attempt 3), and evaluates the
 *                implementation (stage 5).
 *   verifier   - the final verification (stage 7).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { loadStageContract, loadWatchtowerContract, loadBlindReviewContract, stageNumbers } from './contracts.mjs';

export const AGENT_ROLES = {
  builder: { role: 'builder' },
  watcher: { role: 'watcher', skill: 'watchtower' },
  evaluator: { role: 'evaluator' },
  verifier: { role: 'verifier' },
};

export const APPROVAL_ROLE = 'plan-approver';

/**
 * Plan review attempts. The builder writes the plan on attempts 1 and 2
 * (initial plan + one revision after the first REWORK). If stage 3 rejects
 * both (two REWORK verdicts), attempt 3 is the evaluator's finalization pass:
 * the evaluator finalizes the plan itself (editing 02-plan.json to close the
 * remaining findings and partial coverage) and returns APPROVED. REWORK is not
 * accepted on the finalization pass; the approved plan then goes back to the
 * builder for a cursory check before implementation (stage 4).
 */
export const MAX_PLAN_TRIALS = 2;
export const FINAL_PLAN_ATTEMPT = MAX_PLAN_TRIALS + 1;
export const MAX_REPAIR_ATTEMPTS = 5;

export function isFinalPlanAttempt(stage, attempt) {
  return Number(stage) === 3 && Number(attempt) >= FINAL_PLAN_ATTEMPT;
}

// Stage metadata comes from the contract JSON files (contracts/NN-*.json).
export const STAGES = Object.fromEntries(stageNumbers().map((stage) => {
  const { contract } = loadStageContract(stage);
  return [stage, {
    skill: contract.skill,
    output: contract.artifact,
    verdicts: Array.isArray(contract.verdicts) ? contract.verdicts : ['DONE'],
    role: contract.role,
    terminal: Boolean(contract.terminal),
  }];
}));

/** Builder stages watched by the read-only sidecar (never numbered stages). */
const WATCHTOWER = loadWatchtowerContract().contract;
export const WATCHED_STAGES = Object.fromEntries((WATCHTOWER.watches || []).map((entry) => [Number(entry.stage), {
  skill: WATCHTOWER.skill,
  output: String(entry.report).split('/').pop(),
  label: entry.label,
  lane: entry.lane || null,
  role: WATCHTOWER.role,
}]));

export function watchMeta(stage) {
  return WATCHED_STAGES[stage] || null;
}

/** Triggered post-run blind implementation review (cold, plan-agnostic; never a numbered stage). */
const BLIND = loadBlindReviewContract().contract;
export const BLIND_REVIEW = {
  skill: BLIND.skill,
  role: BLIND.role,
  output: String(BLIND.report || '08-blind-review.json').split('/').pop(),
};

export function blindReviewMeta() {
  return BLIND_REVIEW;
}

export function watchedStages() {
  return Object.keys(WATCHED_STAGES).map(Number).sort((a, b) => a - b);
}

export function allowedVerdicts(stage) {
  return STAGES[stage]?.verdicts || ['DONE'];
}

export function stageMeta(stage) {
  return STAGES[stage] || null;
}

export function stageRole(stage) {
  return STAGES[stage]?.role || null;
}

export function isGateStatus(status) {
  return status === 'done' || status === 'stopped' || status === 'briefed';
}

export function createRunPaths(runsRoot, runId) {
  const dir = path.resolve(runsRoot, runId);
  return {
    dir,
    artifact: (stage) => path.join(dir, STAGES[stage]?.output || `stage-${stage}.json`),
    findings: (stage) => path.join(dir, `stage-${stage}.findings.json`),
    prompt: (stage) => path.join(dir, `stage-${stage}.prompt.md`),
    watch: (stage) => path.join(dir, WATCHED_STAGES[stage]?.output || `stage-${stage}.watch.json`),
    watchPrompt: (stage) => path.join(dir, `stage-${stage}.watch.prompt.md`),
    builderDone: (stage) => path.join(dir, `stage-${stage}.builder.done`),
    planHandoff: path.join(dir, 'approved-plan-handoff.json'),
    blindReview: path.join(dir, BLIND_REVIEW.output),
    blindPrompt: path.join(dir, 'blind-review.prompt.md'),
    log: path.join(dir, 'notifications.log'),
    ensure: async () => { await fs.mkdir(dir, { recursive: true }); return dir; },
  };
}
