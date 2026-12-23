#!/usr/bin/env node
/**
 * Implementation Loop - run-state CLI (scripts/pipeline.mjs).
 *
 * Drives the seven-stage loop over a SQLite database (runs.db):
 *   1 requirements -> 2 plan (same builder session)
 *     2 -> 3 plan evaluation + approval (evaluator session)
 *     3 REWORK   -> 2 (same findings fed back, attempt + 1; planner revises)
 *     3 APPROVED -> 4 implementation (approval recorded: approved_by + plan hash)
 *   4 implementation (builder; watcher sidecar observes -> 04-watch.json) -> 5 implementation evaluation (evaluator)
 *     5 FINDINGS -> 6 findings remediation (builder; watcher sidecar observes -> 06-watch.json) -> 5 retest
 *     5 PLAN_DRIFT -> 3 (approval cleared; the evaluator amends the plan and approves a new revision) -> 4 -> 5
 *     5 PASS -> 7 verification (verifier) -> FAIL -> 6 -> 5 -> 7 ; PASS -> done
 *
 * No owner gate: stage 3 (skill: evaluating-plan-before-implementation) is the
 * combined plan evaluator + approver; its APPROVED verdict authorizes execution.
 * The watcher sidecar (skill: watchtower) is a read-only observer that watches the
 * builder during stages 4 and 6; it is not a numbered stage and produces watch
 * reports (04-watch.json, 06-watch.json) for the evaluator and verifier.
 *
 * Commands:
 *   node scripts/pipeline.mjs init <run-id> --title "..." [--task LIA-260] [--db path]
 *   node scripts/pipeline.mjs verdict <run-id> <verdict> [--note "..."] [--artifact path] [--findings file.json] [--by role] [--plan-hash hash]
 *   node scripts/pipeline.mjs show <run-id>
 *
 * Verdicts: stage 1/2/4/6 accept DONE (or any verdict); stage 3 APPROVED|REWORK;
 * stage 5 PASS|FINDINGS|PLAN_DRIFT; stage 7 PASS|FAIL.
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openPipelineDb, createRun, getRun, updateRun, addEvent, addFindings, resolveFindings, addWatchReport, addBlindReview, runSummary, nowIso } from './pipeline-db.mjs';
import { loadStageContract, stageNumbers } from '../runner/contracts.mjs';
import { MAX_PLAN_TRIALS, FINAL_PLAN_ATTEMPT } from '../runner/run-layout.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB = path.resolve(HERE, '..', 'runs.db');
const VARIANTS_DIR = path.resolve(HERE, '..', 'variants');
const MAX_REPAIR_ATTEMPTS = 5;  // implementation repair cycles (5 FINDINGS -> 6, 7 FAIL -> 6)

/**
 * Loop variants (variants/<id>/variant.json). Type 1 is the default loop.
 * A variant with loop.attemptBudget runs a bounded loop: every post-approval
 * back edge spends the shared budget and, when it is spent, the run enters
 * the terminal stage (loop.terminalStage) and ends with loop.terminalStatus.
 */
const VARIANT_CACHE = new Map();
function loadVariant(variantId) {
  const id = variantId && String(variantId).trim() ? String(variantId).trim() : 'type1';
  if (VARIANT_CACHE.has(id)) return VARIANT_CACHE.get(id);
  let variant = { id: 'type1', title: 'Type 1 - standard loop', loop: null };
  if (id !== 'type1') {
    const file = path.join(VARIANTS_DIR, id, 'variant.json');
    if (!fs.existsSync(file)) fail(`unknown loop variant "${id}" (expected type1 or a folder in ${VARIANTS_DIR})`);
    let doc;
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (error) { fail(`variant ${id} is not valid JSON: ${error.message}`); }
    const loop = doc.loop && typeof doc.loop === 'object' ? doc.loop : {};
    variant = {
      id: doc.id || id,
      title: doc.title || id,
      loop: Number(loop.attemptBudget) > 0 && Number(loop.terminalStage) > 0
        ? {
          attemptBudget: Number(loop.attemptBudget),
          terminalStage: Number(loop.terminalStage),
          terminalStatus: typeof loop.terminalStatus === 'string' && loop.terminalStatus ? loop.terminalStatus : 'briefed',
        }
        : null,
    };
  }
  VARIANT_CACHE.set(id, variant);
  return variant;
}
// Plan rule: the builder gets MAX_PLAN_TRIALS plan trials (attempts 1 and 2).
// If both are rejected (REWORK), the evaluator takes over on the finalization
// pass (attempt 3): it finalizes the plan itself and must return APPROVED.

/** sha256 of an artifact file, or null when the path is absent/not a file. */
function sha256OfFile(file) {
  try {
    if (!file) return null;
    const full = path.resolve(String(file));
    if (!fs.statSync(full).isFile()) return null;
    return createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  } catch { return null; }
}
const APPROVER_ROLE = 'plan-approver';
// Stage metadata comes from the contract JSON files (contracts/NN-*.json).
const STAGES = Object.fromEntries(stageNumbers().map((stage) => {
  const { contract } = loadStageContract(stage);
  return [stage, {
    skill: contract.skill,
    output: contract.artifact,
    verdicts: Array.isArray(contract.verdicts) ? contract.verdicts : ['DONE'],
  }];
}));

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { flags[key] = true; } else { flags[key] = next; i += 1; }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function fail(message, code = 1) {
  console.error('pipeline: ' + message);
  process.exit(code);
}

function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(path.resolve(String(file)), 'utf8').replace(/^\uFEFF/, ''));
}

async function fireHook(event) {
  try {
    const hookUrl = pathToFileURL(path.resolve(HERE, '..', 'hooks', 'on-stage.mjs')).href;
    const mod = await import(hookUrl);
    if (typeof mod.onStage === 'function') await mod.onStage(event);
  } catch (error) {
    console.error('[hook:on-stage] failed: ' + error.message);
  }
}

async function transition(db, run, { verdict, note, artifact, findings, by, planHash }) {
  const now = nowIso();
  const stage = run.stage;
  const verdictUp = verdict ? String(verdict).toUpperCase() : 'DONE';
  const variant = loadVariant(run.loop_variant);
  const isType2 = Boolean(variant.loop);
  const briefStage = isType2 ? variant.loop.terminalStage : null;
  const record = (action, fromStage, toStage, extra = {}) => {
    addEvent(db, { runId: run.id, stage: fromStage, action, verdict: verdictUp === 'DONE' ? null : verdictUp, note: note || null, artifact: artifact || null, artifactSha256: sha256OfFile(artifact), attempt: run.attempt, at: now });
    fireHook({ action, run: { ...run, stage: toStage === 'done' ? stage : toStage }, fromStage, toStage, verdict: verdictUp, note: note || null, ...extra });
  };
  const go = (toStage, status = 'active', newAttempt = run.attempt, newRepair = run.repair_attempt || 0, newBack = Number(run.back_attempts) || 0) => {
    updateRun(db, run.id, { stage: toStage, status, attempt: newAttempt, repair_attempt: newRepair, back_attempts: newBack, updated_at: now });
    return { ...run, stage: toStage, status, attempt: newAttempt, repair_attempt: newRepair, back_attempts: newBack };
  };
  const repairCap = (fromStage, toStage) => {
    const repair = (Number(run.repair_attempt) || 0) + 1;
    if (repair > MAX_REPAIR_ATTEMPTS) {
      updateRun(db, run.id, { status: 'stopped', repair_attempt: repair, updated_at: now });
      return { ...run, status: 'stopped', repair_attempt: repair };
    }
    return go(toStage, 'active', run.attempt, repair);
  };
  // Type 2 variant: the loop stops looping when the shared attempt budget is
  // spent and enters the terminal Closeout Brief stage instead.
  const toCloseoutBrief = (fromStage) => {
    const used = (Number(run.back_attempts) || 0) + 1;
    record('loop', fromStage, briefStage);
    updateRun(db, run.id, { stage: briefStage, status: 'active', back_attempts: used, updated_at: now });
    return { ...run, stage: briefStage, status: 'active', back_attempts: used };
  };
  // One post-approval back edge: Type 1 uses the repair cap (or a free
  // PLAN_DRIFT return); Type 2 spends the shared attempt budget first.
  const spendBackEdge = (fromStage, toStage, { repair = false } = {}) => {
    if (!isType2) {
      record('loop', fromStage, toStage);
      return repair ? repairCap(fromStage, toStage) : go(toStage);
    }
    const used = (Number(run.back_attempts) || 0) + 1;
    if (used > variant.loop.attemptBudget) return toCloseoutBrief(fromStage);
    record('loop', fromStage, toStage);
    return go(toStage, 'active', run.attempt, run.repair_attempt || 0, used);
  };

  if (run.status === 'done') fail('run is already done');
  if (run.status === 'stopped') fail(`run is stopped (repair limit reached, cap ${MAX_REPAIR_ATTEMPTS})`);
  if (run.status === variant.loop?.terminalStatus) fail(`run is already ${run.status}`);
  if (!STAGES[stage]) fail('unknown stage ' + stage);

  const stageVerdicts = STAGES[stage].verdicts || [];
  const expectedVerdicts = stageVerdicts.length > 1 ? stageVerdicts : null;
  if (expectedVerdicts && !expectedVerdicts.includes(verdictUp)) {
    fail(`stage ${stage} expects verdict ${expectedVerdicts.join(' or ')}, got ${verdictUp}`);
  }

  if (stage === 1) {
    record('verdict', 1, 2);
    return go(2);
  }
  if (stage === 2) {
    record('verdict', 2, 3);
    return go(3);
  }
  if (stage === 3) {
    if (verdictUp === 'REWORK') {
      if (Number(run.attempt) >= FINAL_PLAN_ATTEMPT) {
        fail(`stage 3 attempt ${run.attempt} is the finalization pass: the evaluator must finalize the plan itself and return APPROVED (REWORK is not accepted after ${MAX_PLAN_TRIALS} builder plan trials)`);
      }
      addFindings(db, { runId: run.id, stage: 3, findings: findings || [], at: now });
      if (Number(run.attempt) < MAX_PLAN_TRIALS) {
        record('loop', 3, 2);
        return go(2, 'active', run.attempt + 1);
      }
      // Both builder plan trials were rejected: the plan goes back to the
      // evaluator for the finalization pass. It finalizes the plan itself
      // (editing 02-plan.json) and must return APPROVED.
      addEvent(db, { runId: run.id, stage: 3, action: 'finalize', verdict: null, note: `builder plan trials exhausted (${MAX_PLAN_TRIALS}): evaluator finalization pass`, artifact: null, attempt: run.attempt + 1, at: now });
      fireHook({ action: 'finalize', run: { ...run, stage: 3, attempt: run.attempt + 1 }, fromStage: 3, toStage: 3, verdict: null, note: 'evaluator finalizes the plan' });
      return go(3, 'active', run.attempt + 1);
    }
    const approver = (by && String(by).trim()) || APPROVER_ROLE;
    const resolvedPlanHash = (planHash && String(planHash).trim()) || run.plan_hash || null;
    const finalizationNote = Number(run.attempt) >= FINAL_PLAN_ATTEMPT ? ' [finalization pass: plan finalized and approved by the evaluator]' : '';
    // The plan passed evaluation and approval: close the plan findings.
    resolveFindings(db, run.id, [3]);
    addEvent(db, { runId: run.id, stage: 3, action: 'approve', verdict: 'APPROVED', note: `approved by ${approver}${note ? ' - ' + note : ''}${finalizationNote}`, artifact: artifact || null, attempt: run.attempt, at: now });
    updateRun(db, run.id, {
      stage: 4, status: 'active', approved_by: approver, approved_at: now,
      plan_hash: resolvedPlanHash, updated_at: now,
    });
    fireHook({ action: 'approve', run: { ...run, stage: 4 }, fromStage: 3, toStage: 4, verdict: 'APPROVED', note: `approved by ${approver}` });
    return { ...run, stage: 4, status: 'active', approved_by: approver, approved_at: now, plan_hash: resolvedPlanHash };
  }
  if (stage === 4) {
    record('verdict', 4, 5);
    return go(5);
  }
  if (stage === 5) {
    if (verdictUp === 'PASS') {
      record('verdict', 5, 7);
      return go(7);
    }
    addFindings(db, { runId: run.id, stage: 5, findings: findings || [], at: now });
    if (verdictUp === 'PLAN_DRIFT') {
      // The approved plan cannot be satisfied as written: clear the approval and
      // return to stage 3 so the plan is amended and re-approved. Not an
      // implementation repair cycle, so repair_attempt is unchanged.
      if (isType2) {
        const used = (Number(run.back_attempts) || 0) + 1;
        if (used > variant.loop.attemptBudget) return toCloseoutBrief(5);
        record('loop', 5, 3);
        updateRun(db, run.id, {
          stage: 3, status: 'active', plan_hash: null, approved_by: null, approved_at: null, back_attempts: used, updated_at: now,
        });
        return { ...run, stage: 3, status: 'active', plan_hash: null, approved_by: null, approved_at: null, back_attempts: used };
      }
      record('loop', 5, 3);
      updateRun(db, run.id, {
        stage: 3, status: 'active', plan_hash: null, approved_by: null, approved_at: null, updated_at: now,
      });
      return { ...run, stage: 3, status: 'active', plan_hash: null, approved_by: null, approved_at: null };
    }
    return spendBackEdge(5, 6, { repair: true });
  }
  if (stage === 6) {
    // Remediation addresses both implementation-evaluation (5) and verification (7) findings.
    resolveFindings(db, run.id, [5, 7]);
    record('verdict', 6, 5);
    return go(5);
  }
  if (stage === 7) {
    if (verdictUp === 'PASS') {
      record('done', 7, 'done');
      updateRun(db, run.id, { status: 'done', updated_at: now });
      return { ...run, status: 'done' };
    }
    // Stage 7 FAIL findings must be stored so stage 6 can see and address them.
    addFindings(db, { runId: run.id, stage: 7, findings: findings || [], at: now });
    return spendBackEdge(7, 6, { repair: true });
  }
  if (isType2 && stage === briefStage) {
    // Closeout Brief accepted: the Type 2 run ends here instead of looping again.
    record('done', stage, 'done');
    updateRun(db, run.id, { status: variant.loop.terminalStatus, updated_at: now });
    return { ...run, status: variant.loop.terminalStatus };
  }
  fail('unhandled stage ' + stage);
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const [command, runId, arg] = positional;
  const dbFile = flags.db ? path.resolve(flags.db) : DEFAULT_DB;
  if (!command) fail('usage: pipeline.mjs <init|verdict|watch|blind|show> <run-id> .');

  if (command === 'show') {
    const db = openPipelineDb(dbFile);
    const summary = runSummary(db, runId);
    if (!summary) fail('unknown run ' + runId);
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  const db = openPipelineDb(dbFile);
  if (command === 'init') {
    if (!runId) fail('init needs a run id');
    if (getRun(db, runId)) fail('run already exists: ' + runId);
    const variantId = flags.variant && flags.variant !== true ? String(flags.variant).trim() : 'type1';
    const variant = loadVariant(variantId);
    const run = createRun(db, {
      id: runId,
      title: flags.title && flags.title !== true ? String(flags.title) : runId,
      taskRef: flags.task && flags.task !== true ? String(flags.task) : null,
      sessionMode: flags['session-mode'] && flags['session-mode'] !== true ? String(flags['session-mode']) : null,
      variant: variant.id,
    });
    console.log(`run ${run.id} created at stage 1 (${STAGES[1].skill}) with loop variant ${variant.id}`);
    return;
  }
  const run = getRun(db, runId);
  if (!run) fail('unknown run ' + runId);

  if (command === 'watch') {
    const file = flags.file && flags.file !== true ? path.resolve(String(flags.file)) : null;
    if (!file) fail('watch needs --file <watch-report.json>');
    const report = readJsonFile(file);
    const watchStage = Number(flags.stage || flags['watch-stage'] || report.watchStage || 0);
    if (!watchStage) fail('watch needs --stage 4|6');
    const result = addWatchReport(db, { runId, watchStage, report, artifactSha256: sha256OfFile(file), at: nowIso() });
    console.log(JSON.stringify({ runId, kind: 'watch', ...result }));
    return;
  }
  if (command === 'blind') {
    const file = flags.file && flags.file !== true ? path.resolve(String(flags.file)) : null;
    if (!file) fail('blind needs --file <blind-review.json>');
    const report = readJsonFile(file);
    const triggeredBy = flags.trigger && flags.trigger !== true
      ? String(flags.trigger).split(',').map((s) => s.trim()).filter(Boolean)
      : (Array.isArray(report.triggeredBy) ? report.triggeredBy : []);
    const result = addBlindReview(db, { runId, triggeredBy, report, artifactSha256: sha256OfFile(file), at: nowIso() });
    console.log(JSON.stringify({ runId, kind: 'blind', ...result }));
    return;
  }
  if (command === 'drift') {
    // Approved plan changed after approval (or approval evidence is missing):
    // clear the approval and return the run to stage 3 so a new revision must
    // be approved before the builder can run again.
    const fromStage = Number(flags.from || run.stage);
    const note = flags.note && flags.note !== true ? String(flags.note) : 'approved plan changed after approval';
    const now = nowIso();
    const variant = loadVariant(run.loop_variant);
    if (variant.loop) {
      // Type 2: drift is a back edge and spends the shared attempt budget.
      const used = (Number(run.back_attempts) || 0) + 1;
      if (used > variant.loop.attemptBudget) {
        updateRun(db, run.id, {
          stage: variant.loop.terminalStage, status: 'active', back_attempts: used,
          plan_hash: null, approved_by: null, approved_at: null, updated_at: now,
        });
        addEvent(db, { runId: run.id, stage: fromStage, action: 'loop', note: `plan drift at stage ${fromStage}: attempt budget exhausted (${run.back_attempts}/${variant.loop.attemptBudget}) - closeout brief`, attempt: run.attempt, at: now });
        console.log(`run ${run.id}: plan drift at stage ${fromStage} - attempt budget exhausted, closeout brief at stage ${variant.loop.terminalStage}`);
        return;
      }
      updateRun(db, run.id, { stage: 3, status: 'active', plan_hash: null, approved_by: null, approved_at: null, back_attempts: used, updated_at: now });
      addEvent(db, { runId: run.id, stage: fromStage, action: 'gate', note, attempt: run.attempt, at: now });
      console.log(`run ${run.id}: plan drift at stage ${fromStage} - approval cleared, returned to stage 3 (${note}); back edge ${used}/${variant.loop.attemptBudget}`);
      return;
    }
    updateRun(db, run.id, { stage: 3, status: 'active', plan_hash: null, approved_by: null, approved_at: null, updated_at: now });
    addEvent(db, { runId: run.id, stage: fromStage, action: 'gate', note, attempt: run.attempt, at: now });
    console.log(`run ${run.id}: plan drift at stage ${fromStage} - approval cleared, returned to stage 3 (${note})`);
    return;
  }

  if (command === 'verdict') {
    let findings = [];
    if (flags.findings && flags.findings !== true) {
      try { findings = readJsonFile(flags.findings); } catch (error) { fail('could not read findings file: ' + error.message); }
      if (!Array.isArray(findings)) findings = findings.findings || [];
    }
    const next = await transition(db, run, {
      verdict: arg || 'DONE',
      note: flags.note && flags.note !== true ? String(flags.note) : null,
      artifact: flags.artifact && flags.artifact !== true ? String(flags.artifact) : null,
      findings,
      by: flags.by && flags.by !== true ? String(flags.by) : null,
      planHash: flags['plan-hash'] && flags['plan-hash'] !== true ? String(flags['plan-hash']) : null,
    });
    if (next.status === 'done') console.log(`run ${run.id}: done`);
    else if (next.status === 'stopped') console.log(`run ${run.id}: stopped - repair limit (${MAX_REPAIR_ATTEMPTS}) reached`);
    else if (next.status === 'briefed') console.log(`run ${run.id}: briefed - closeout brief accepted at stage ${next.stage}`);
    else console.log(`run ${run.id}: stage ${run.stage} -> ${next.stage} (${STAGES[next.stage].skill}) attempt ${next.attempt}`);
    return;
  }
  fail('unknown command ' + command);
}

main().catch((error) => fail(error.message));
