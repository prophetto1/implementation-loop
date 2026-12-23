#!/usr/bin/env node
/**
 * Implementation Loop runner — orchestrator loop.
 *
 * Reads state with pipeline.mjs show, dispatches one stage worker through a
 * harness adapter, validates the stage output JSON verdict envelope (verdict.mjs) and the stage
 * artifact structure (guardrails.mjs), stores findings and calls
 * pipeline.mjs verdict. Rejected output is re-dispatched with the error list
 * in the next prompt (auto-repair). Stage 3 (evaluating-plan-before-implementation) is the
 * combined plan evaluator + approver: its APPROVED verdict records the
 * approval and moves to execution; REWORK sends findings back to the planner.
 * Seven numbered stages with four agent sessions per run (three models, all
 * builder session (stages 1,2,4,6), watcher sidecar
 * session (a read-only observer dispatched concurrently with the builder at
 * stages 4 and 6, writing 04-watch.json / 06-watch.json - never a numbered stage),
 * evaluator session (3,5), verifier (7) - see AGENT_ROLES.
 * Stops only at terminal gates (done / stopped) and notifies. The script and
 * runs.db remain the only authority on transitions.
 *
 * Library use:
 *   import { runPipeline } from './runner/runner.mjs'
 * CLI:
 *   node runner/runner.mjs <run-id> [--title "..."] [--db runs.db]
 *        [--harness fake|command] [--command "…"] [--fake-script plan.json]
 *        [--runs-root runs] [--skills-root skills] [--max-steps 50]
 *        [--worker-retries 2] [--config runner.config.json] [--quiet]
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AGENT_ROLES, APPROVAL_ROLE, STAGES, allowedVerdicts, createRunPaths, isGateStatus, watchMeta, watchedStages, blindReviewMeta, MAX_PLAN_TRIALS, FINAL_PLAN_ATTEMPT, isFinalPlanAttempt } from './run-layout.mjs';
import { createStateAdapter } from './state.mjs';
import { readStageOutputFile } from './verdict.mjs';
import { validateArtifacts, validateWatchArtifact, validateBlindReviewArtifact } from './guardrails.mjs';
import { dispatchStage, dispatchWatchStage, dispatchBlindReview } from './dispatch.mjs';
import { appendRoomMessage } from './room.mjs';
import { writeRunDocs } from './timeline.mjs';
import { createNotifier, describeGate } from './gates.mjs';
import { createFakeHarness } from './harnesses/fake.mjs';
import { createCommandHarness } from './harnesses/command.mjs';
import { createLauncherHarness } from './harnesses/launcher.mjs';

const RUNNER_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(RUNNER_DIR, '..');

export const DEFAULT_CONFIG = {
  db: path.join(PLUGIN_ROOT, 'runs.db'),
  runsRoot: path.join(PLUGIN_ROOT, 'runs'),
  skillsRoot: path.join(PLUGIN_ROOT, 'skills'),
  stateScript: path.join(PLUGIN_ROOT, 'scripts', 'pipeline.mjs'),
  harness: 'fake',
  command: '',
  fakeScript: '',
  maxSteps: 50,
  workerRetries: 2,
  blindReviewEvery: 5,
  sessionMode: '',
  variant: '',
  notifyCommand: '',
  cwd: '',
  workerProfiles: {},
  workers: {},
};

function readJsonFile(file) {
  // Strip a UTF-8 BOM (PowerShell's Set-Content default) before parsing.
  return JSON.parse(fsSync.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

export function resolveConfig(configFile = null, overrides = {}) {
  const pluginRoot = PLUGIN_ROOT;
  let fileConfig = {};
  const file = configFile || path.join(RUNNER_DIR, 'runner.config.json');
  if (file && fsSync.existsSync(file)) {
    try { fileConfig = readJsonFile(file); } catch (error) { throw new Error(`invalid runner config ${file}: ${error.message}`); }
  }
  const merged = { ...DEFAULT_CONFIG, ...fileConfig, ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined && v !== null)) };
  const base = file && fsSync.existsSync(file) ? path.dirname(path.resolve(file)) : pluginRoot;
  const resolve = (value) => (value && typeof value === 'string' ? (path.isAbsolute(value) ? value : path.resolve(base, value)) : value);
  merged.db = path.isAbsolute(merged.db) ? merged.db : path.resolve(pluginRoot, merged.db);
  merged.runsRoot = path.isAbsolute(merged.runsRoot) ? merged.runsRoot : path.resolve(pluginRoot, merged.runsRoot);
  merged.skillsRoot = path.isAbsolute(merged.skillsRoot) ? merged.skillsRoot : path.resolve(pluginRoot, merged.skillsRoot);
  merged.stateScript = path.isAbsolute(merged.stateScript) ? merged.stateScript : path.resolve(pluginRoot, merged.stateScript);
  merged.workerProfiles = merged.workerProfiles && typeof merged.workerProfiles === 'object' ? merged.workerProfiles : {};
  merged.workers = merged.workers && typeof merged.workers === 'object' ? merged.workers : {};
  if (merged.cwd) merged.cwd = path.isAbsolute(merged.cwd) ? merged.cwd : path.resolve(pluginRoot, merged.cwd);
  if (merged.fakeScript) merged.fakeScript = resolve(merged.fakeScript);
  merged.maxSteps = Number(merged.maxSteps) || DEFAULT_CONFIG.maxSteps;
  merged.workerRetries = Number.isFinite(Number(merged.workerRetries)) ? Number(merged.workerRetries) : DEFAULT_CONFIG.workerRetries;
  return merged;
}

/** Resolve the per-stage worker (e.g. a launcher profile name) from config.workers + workerProfiles. */
export function stageWorkerConfig(config, stage) {
  const entry = config.workers ? config.workers[String(stage)] : null;
  if (!entry) return null;
  let spec = entry;
  if (typeof entry === 'string') spec = { profile: entry, ...(config.workerProfiles?.[entry] || {}) };
  else if (entry && typeof entry === 'object' && entry.profile) spec = { ...(config.workerProfiles?.[entry.profile] || {}), ...entry };
  if (!spec || typeof spec !== 'object') return null;
  return spec;
}

/** Resolve a role worker (e.g. the watchtower observer) from workerProfiles. */
export function roleWorkerConfig(config, role) {
  const profile = config.workerProfiles ? config.workerProfiles[role] : null;
  if (!profile || typeof profile !== 'object') return null;
  return { profile: role, ...profile };
}

function createStageWorker(config, stage) {
  return createWorkerFromSpec(config, stageWorkerConfig(config, stage));
}

function createRoleWorker(config, role) {
  return createWorkerFromSpec(config, roleWorkerConfig(config, role));
}

function createWorkerFromSpec(config, spec) {
  if (!spec) return null;
  const kind = spec.harness || (spec.launcher ? 'launcher' : null);
  if (kind === 'launcher') {
    return createLauncherHarness({
      launcher: spec.launcher,
      family: spec.family || null,
      cwd: spec.cwd ? (path.isAbsolute(spec.cwd) ? spec.cwd : path.resolve(PLUGIN_ROOT, spec.cwd)) : (config.cwd || PLUGIN_ROOT),
      timeoutMs: Number(spec.timeoutMs ?? config.timeoutMs) || 0,
      extraArgs: Array.isArray(spec.extraArgs) ? spec.extraArgs : [],
      env: spec.env && typeof spec.env === 'object' ? spec.env : {},
      sessionKey: spec.session || null,
    });
  }
  if (kind === 'command') {
    return createCommandHarness({
      command: spec.command,
      cwd: spec.cwd || config.cwd || PLUGIN_ROOT,
      timeoutMs: Number(spec.timeoutMs ?? config.timeoutMs) || 0,
    });
  }
  throw new Error(`worker spec has unknown harness "${kind}"`);
}

function createHarness(config, { harness = null, plan = null } = {}) {
  if (harness) return harness;
  const kind = config.harness || (config.command ? 'command' : 'fake');
  if (kind === 'workers') return { workersMode: true };
  if (kind === 'fake') {
    let fakePlan = plan;
    if (!fakePlan && config.fakeScript) {
      try { fakePlan = readJsonFile(config.fakeScript); } catch (error) { throw new Error(`could not read fake script ${config.fakeScript}: ${error.message}`); }
    }
    return createFakeHarness(fakePlan || {});
  }
  if (kind === 'command') {
    return createCommandHarness({ command: config.command, cwd: config.cwd || PLUGIN_ROOT, timeoutMs: Number(config.timeoutMs) || 0 });
  }
  throw new Error(`unknown harness "${kind}" (use "fake", "workers" or "command")`);
}

function openFindingsOf(summary) {
  return (summary.findings || []).filter((finding) => finding.disposition === 'open');
}

async function existingInputs(paths, stage) {
  // Every other existing stage artifact is an input: loop backs (stage 3 -> 2,
  // stage 5 <-> 6, stage 7 -> 6) must see later-numbered artifacts too.
  const inputs = [];
  const stageNumbers = Object.keys(STAGES).map(Number).sort((a, b) => a - b);
  for (const s of stageNumbers) {
    if (s === stage) continue;
    const file = paths.artifact(s);
    try {
      const stat = await fs.stat(file);
      if (stat.isFile()) inputs.push({ path: file, label: `stage ${s} · ${STAGES[s].skill}` });
    } catch {}
  }
  // Watch reports from the watcher sidecar (04-watch.json alongside implementation,
  // 06-watch.json alongside remediation) are inputs to evaluation (5) and verification (7).
  for (const w of watchedStages()) {
    if (w === stage) continue;
    const file = paths.watch(w);
    try {
      const stat = await fs.stat(file);
      if (stat.isFile()) inputs.push({ path: file, label: `watcher sidecar · stage ${w} watch` });
    } catch {}
  }
  // Approved plan handoff (written on stage 3 APPROVED): the same copy is
  // delivered to the builder (implementer) and to the watchtower, which needs
  // it to follow the builder against the approved plan and hash.
  if (stage > 3) {
    try {
      const stat = await fs.stat(paths.planHandoff);
      if (stat.isFile()) inputs.unshift({ path: paths.planHandoff, label: 'approved plan handoff (stage 3 APPROVED) — delivered to builder and watchtower' });
    } catch {}
  }
  return inputs;
}

function watchIrregularityIdsFromRun(paths) {
  const ids = new Set();
  for (const w of watchedStages()) {
    try {
      const text = fsSync.readFileSync(paths.watch(w), 'utf8');
      for (const match of text.match(/\bW-\d+\b/g) || []) ids.add(match);
    } catch {}
  }
  return [...ids];
}

async function completedRunCount(runsRoot) {
  try {
    const entries = await fs.readdir(runsRoot, { withFileTypes: true });
    let count = 0;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const files = await fs.readdir(path.join(runsRoot, entry.name));
        if (files.includes('07-verification.json')) count += 1;
      } catch {}
    }
    return count;
  } catch { return 1; }
}

/**
 * Blind implementation review trigger, computed from evaluation results:
 *   iffy     - stage 3 REWORK, stage 5 FINDINGS/PLAN_DRIFT or stage 7 FAIL occurred, any
 *              finding was recorded, or any watch irregularity W-xx was raised;
 *   periodic - every Nth completed run (blindReviewEvery, default 5).
 */
export async function blindReviewTriggers({ paths, after, every = 5 }) {
  const reasons = [];
  const events = Array.isArray(after?.events) ? after.events : [];
  const iffyEvent = events.some((event) => event && (
    (event.action === 'loop' && [3, 5, 7].includes(Number(event.stage)))
    || (event.action === 'verdict' && ['REWORK', 'FINDINGS', 'PLAN_DRIFT', 'FAIL'].includes(String(event.verdict || '').toUpperCase()))
  ));
  const findings = Array.isArray(after?.findings) ? after.findings : [];
  const watchIds = watchIrregularityIdsFromRun(paths);
  if (iffyEvent || findings.length > 0 || watchIds.length > 0) reasons.push('iffy');
  const n = Number(every);
  if (Number.isFinite(n) && n > 0) {
    const count = await completedRunCount(path.dirname(paths.dir));
    if (count > 0 && count % n === 0) reasons.push('periodic');
  }
  return reasons;
}

function sha256FileHex(file) {
  try { return createHash('sha256').update(fsSync.readFileSync(file)).digest('hex'); } catch { return null; }
}

function planHandoffDocument(paths, run, planHash) {
  // Attempts 1..MAX_PLAN_TRIALS are builder plan trials; FINAL_PLAN_ATTEMPT is
  // the evaluator's finalization pass (it finalizes the plan itself).
  const finalizedByEvaluator = Number(run.attempt) >= FINAL_PLAN_ATTEMPT;
  return {
    runId: run.id,
    stage: 3,
    verdict: 'APPROVED',
    planArtifact: path.basename(paths.artifact(2)),
    planPath: paths.artifact(2),
    planHash: planHash || null,
    approvalArtifact: path.basename(paths.artifact(3)),
    approvedBy: run.approved_by || APPROVAL_ROLE,
    approvedAt: run.approved_at || new Date().toISOString(),
    planAttempt: Number(run.attempt) || 1,
    finalizedBy: finalizedByEvaluator ? 'evaluator' : 'builder',
    builderCheck: finalizedByEvaluator ? 'pending' : null,
    deliveredTo: ['builder', 'watcher'],
    note: finalizedByEvaluator
      ? 'Approved plan handoff — the evaluator finalized this plan itself on the finalization pass after both builder plan trials were rejected. Returned to the builder for a cursory check; if the builder has no objections it starts implementation. Delivered to the builder and the watchtower; any change to the plan invalidates the approval.'
      : 'Approved plan handoff — delivered to the builder (implementer) and to the watchtower, which watches the builder against this exact plan and hash. Any change to the plan invalidates the approval.',
  };
}

/**
 * Approval integrity preflight, run before every post-approval stage (4, 5, 6, 7)
 * and on resume:
 *   - the current 02-plan.json sha256 must equal the stored approved plan_hash;
 *     otherwise the approval is cleared and the run returns to stage 3 so a new
 *     revision is approved before the builder can run again;
 *   - the approved-plan handoff must exist with the matching run id, plan hash and
 *     approver; if it is missing/stale it is recreated only from the stored and
 *     verified approval evidence.
 */
async function ensurePlanIntegrity({ state, run, paths, notify }) {
  // Terminal Closeout Brief (stage 8, Type 2) reports on a run that may have
  // lost its approval on the last back edge, so the plan-approval preflight
  // does not apply to it.
  if (STAGES[run?.stage]?.terminal) return { ok: true };
  if (!run || run.status !== 'active' || Number(run.stage) < 4) return { ok: true };
  const approved = run.plan_hash || null;
  const current = sha256FileHex(paths.artifact(2));
  if (!approved || !run.approved_by || !current || current !== approved) {
    const note = !approved || !run.approved_by
      ? `no recorded plan approval (plan_hash/approved_by missing) before stage ${run.stage}`
      : `02-plan.json sha256 changed from approved ${approved} to ${current || 'missing'}`;
    state.drift(run.id, { fromStage: run.stage, note });
    notify.notify({
      type: 'plan_drift', runId: run.id, stage: run.stage,
      message: `plan drift at stage ${run.stage}: ${note} — stopped the builder and returned to stage 3 for re-approval`,
    });
    return { ok: false, drifted: true };
  }
  let handoff = null;
  try { handoff = JSON.parse(fsSync.readFileSync(paths.planHandoff, 'utf8')); } catch {}
  const validHandoff = Boolean(handoff)
    && handoff.runId === run.id
    && handoff.planHash === approved
    && handoff.approvedBy === run.approved_by
    && handoff.planArtifact === path.basename(paths.artifact(2));
  if (!validHandoff) {
    const document = planHandoffDocument(paths, run, approved);
    await fs.writeFile(paths.planHandoff, JSON.stringify(document, null, 2) + '\n', 'utf8');
    notify.notify({
      type: 'plan_handoff_recreated', runId: run.id, stage: run.stage,
      message: `approved plan handoff recreated from stored approval evidence (${path.basename(paths.planHandoff)}, hash ${approved.slice(0, 12)}...)`,
    });
  }
  return { ok: true };
}

/**
 * Run the pipeline for one run id until it reaches a terminal gate (done,
 * stopped) or maxSteps. Returns { status, run, steps, stage?, errors? }.
 * The plan-approval gate is stage 3 (combined plan evaluator + approver)
 * and runs automatically in the loop - there is no owner-approval stop. Safe to call again to resume.
 */
export async function runPipeline({
  runId, title, taskRef = null,
  config = null, harness = null, plan = null, notifier = null,
  db = undefined, runsRoot = undefined, skillsRoot = undefined, stateScript = undefined,
  maxSteps = undefined, workerRetries = undefined, blindReviewEvery = undefined, variant = undefined, quiet = true,
}) {
  if (!runId) throw new Error('runPipeline needs a runId');
  const cfg = config || resolveConfig(null, {
    ...(db !== undefined ? { db } : {}),
    ...(runsRoot !== undefined ? { runsRoot } : {}),
    ...(skillsRoot !== undefined ? { skillsRoot } : {}),
    ...(stateScript !== undefined ? { stateScript } : {}),
    ...(maxSteps !== undefined ? { maxSteps } : {}),
    ...(workerRetries !== undefined ? { workerRetries } : {}),
    ...(blindReviewEvery !== undefined ? { blindReviewEvery } : {}),
    ...(variant !== undefined ? { variant } : {}),
  });
  const paths = createRunPaths(cfg.runsRoot, runId);
  await paths.ensure();
  const state = createStateAdapter({ script: cfg.stateScript, db: cfg.db });
  const worker = harness || createHarness(cfg, { plan });
  const workersMode = Boolean(worker && worker.workersMode);
  const stageWorkers = new Map();
  const workerForStage = (stage) => {
    if (!workersMode) return worker;
    if (!stageWorkers.has(stage)) {
      const factory = createStageWorker(cfg, stage);
      if (!factory) throw new Error(`harness "workers" needs config.workers["${stage}"] (see runner.config.json workerProfiles)`);
      stageWorkers.set(stage, factory);
    }
    return stageWorkers.get(stage);
  };
  // The watcher sidecar runs as a second process alongside the builder (stages 4 and 6).
  const watchWorkers = new Map();
  const watchHarness = () => {
    if (!workersMode) return worker;
    if (!watchWorkers.has('watcher')) {
      const factory = createRoleWorker(cfg, 'watcher');
      if (!factory) throw new Error('harness "workers" needs config.workerProfiles.watcher (see runner.config.json)');
      watchWorkers.set('watcher', factory);
    }
    return watchWorkers.get('watcher');
  };
  // Cold blind reviewer for the triggered post-run audit.
  const blindWorkers = new Map();
  const blindHarness = () => {
    if (!workersMode) return worker;
    const role = cfg.blindReview?.profile || blindReviewMeta().role || 'blind-reviewer';
    if (!blindWorkers.has(role)) {
      const factory = createRoleWorker(cfg, role);
      if (!factory) throw new Error(`harness "workers" needs config.workerProfiles.${role} (see runner.config.json)`);
      blindWorkers.set(role, factory);
    }
    return blindWorkers.get(role);
  };
  const notify = notifier || createNotifier({ logFile: paths.log, command: cfg.notifyCommand, quiet });
  // Living documentation: refresh timeline.json / timeline.html / JOURNAL.md
  // (durations per stage and sidecar, chronological event log) on every event.
  const refreshDocs = () => {
    try { writeRunDocs(runId, { runsRoot: path.dirname(paths.dir) }); } catch { /* documentation only; never block the pipeline */ }
  };

  let summary;
  try {
    summary = state.show(runId);
  } catch (error) {
    if (title !== undefined) {
      state.init(runId, { title, taskRef, sessionMode: cfg.sessionMode || null, variant: cfg.variant || null });
      summary = state.show(runId);
      notify.notify({ type: 'run_created', runId, stage: 1, message: `Run ${runId} created at stage 1 (${STAGES[1].skill})` });
      refreshDocs();
    } else {
      throw error;
    }
  }

  let steps = 0;
  let blindReviewResult = null;
  while (steps < cfg.maxSteps) {
    steps += 1;
    summary = state.show(runId);
    const run = summary.run;
    if (isGateStatus(run.status)) {
      notify.notify({ type: run.status, runId, stage: run.stage, message: describeGate(summary) });
      refreshDocs();
      return { status: run.status, run, steps, summary, ...(blindReviewResult ? { blindReview: blindReviewResult } : {}) };
    }

    // Approval integrity preflight for stages 4-7 (including resume).
    const integrity = await ensurePlanIntegrity({ state, run, paths, notify });
    if (!integrity.ok && integrity.drifted) continue;

    const stage = run.stage;
    const meta = STAGES[stage];
    if (!meta) throw new Error(`unknown stage ${stage}`);
    const allowed = allowedVerdicts(stage);
    // Finalization pass: stage 3 after both builder plan trials (attempts
    // 1..MAX_PLAN_TRIALS) were rejected. The evaluator finalizes the plan
    // itself and must APPROVE; REWORK is not eligible.
    const finalPlanAttempt = isFinalPlanAttempt(stage, run.attempt);
    const skillDir = path.join(cfg.skillsRoot, meta.skill);
    const inputs = await existingInputs(paths, stage);
    const openFindings = openFindingsOf(summary);
    // Exact dispatch start for the timeline: the segment between the previous
    // transition and this event is small runner preflight time, not stage work.
    notify.notify({ type: 'stage_enter', runId, stage, message: `stage ${stage} dispatch started (${meta.skill}, role ${meta.role}, attempt ${run.attempt}${finalPlanAttempt ? ` — finalization pass: evaluator finalizes the plan (builder trials ${MAX_PLAN_TRIALS} exhausted)` : ''})` });
    refreshDocs();

    let accepted = null;
    let lastErrors = [];
    const allFindings = summary.findings || [];
    for (let tryIndex = 0; tryIndex <= cfg.workerRetries; tryIndex += 1) {
      const previousErrors = tryIndex > 0 ? lastErrors : [];
      const watch = watchMeta(stage);
      let watchError = null;
      let watchTask = null;
      // Watchtower: a second process dispatched alongside the builder for the
      // same stage (stages 4 and 6). It polls the builder's live log/diff and
      // finalizes its watch report once the builder-done sentinel appears.
      if (watch) {
        await fs.rm(paths.builderDone(stage), { force: true });
        watchTask = (async () => {
          try {
            await dispatchWatchStage({
              harness: watchHarness(), stage, runId, attempt: run.attempt,
              skillDir: path.join(cfg.skillsRoot, watch.skill),
              inputFiles: inputs, openFindings, paths, previousErrors: [], allFindings,
              cwd: cfg.cwd || null,
            });
          } catch (error) { watchError = error; }
        })();
      }
      let builderError = null;
      try {
        await dispatchStage({
          harness: workerForStage(stage), stage, runId, attempt: run.attempt, skillSlug: meta.skill, skillDir,
          inputFiles: inputs, openFindings, paths,
          previousErrors,
          allFindings, finalPlanAttempt,
        });
      } catch (error) {
        builderError = error;
      }
      if (watch) {
        try { await fs.writeFile(paths.builderDone(stage), `${new Date().toISOString()}\n`, 'utf8'); } catch {}
        await watchTask;
      }
      if (builderError) throw builderError;

      const check = readStageOutputFile(paths.artifact(stage), {
        stage, runId, skill: meta.skill, allowed, finalPlanAttempt,
      });
      if (check.ok) {
        const guard = validateArtifacts({
          stage, verdict: check.verdict.verdict, paths, openFindings, findings: allFindings,
        });
        // Finalization pass: the evaluator edited 02-plan.json itself, so the
        // finalized plan artifact is re-validated against contract 2 before approval.
        if (guard.ok && finalPlanAttempt && stage === 3 && check.verdict.verdict === 'APPROVED') {
          const planCheck = readStageOutputFile(paths.artifact(2), { stage: 2, runId, skill: STAGES[2].skill, allowed: STAGES[2].verdicts });
          const planGuard = planCheck.ok
            ? validateArtifacts({ stage: 2, verdict: planCheck.verdict.verdict, paths, openFindings: [], findings: planCheck.findings })
            : { ok: false, errors: planCheck.errors };
          if (!planGuard.ok) {
            guard.ok = false;
            guard.errors = [`finalized 02-plan.json is invalid: ${planGuard.errors.join('; ')}`, ...(guard.errors || [])];
          }
        }
        if (guard.ok) {
          if (watch) {
            let watchCheck = watchError ? { ok: false, errors: [watchError.message] } : validateWatchArtifact({ watchStage: stage, paths });
            for (let watchTry = 1; watchTry <= cfg.workerRetries && !watchCheck.ok; watchTry += 1) {
              notify.notify({
                type: 'invalid_watch_artifact', runId, stage,
                message: `stage ${stage} watchtower report rejected by watch guardrails (watcher try ${watchTry}/${cfg.workerRetries}): ${watchCheck.errors.join('; ')}`,
              });
              try {
                await dispatchWatchStage({
                  harness: watchHarness(), stage, runId, attempt: run.attempt,
                  skillDir: path.join(cfg.skillsRoot, watch.skill),
                  inputFiles: inputs, openFindings, paths, previousErrors: watchCheck.errors, allFindings,
                  cwd: cfg.cwd || null,
                });
                watchCheck = validateWatchArtifact({ watchStage: stage, paths });
              } catch (error) {
                watchCheck = { ok: false, errors: [error.message] };
              }
            }
            if (!watchCheck.ok) {
              notify.notify({ type: 'worker_failed', runId, stage, message: `stage ${stage} watchtower report failed validation: ${watchCheck.errors.join('; ')}` });
              return { status: 'worker_failed', run, stage, errors: watchCheck.errors, steps, summary: state.show(runId) };
            }
            notify.notify({ type: 'watch_report', runId, stage, message: `stage ${stage} watchtower report accepted (${path.basename(paths.watch(stage))})` });
            refreshDocs();
            // Telemetry: persist the watch report summary + W-xx rows (best effort; never blocks the run).
            try {
              state.recordWatch(runId, { stage, file: paths.watch(stage) });
            } catch (error) {
              notify.notify({ type: 'telemetry_failed', runId, stage, message: `could not record watch telemetry: ${error.message}` });
            }
          }
          accepted = check;
          break;
        }
        lastErrors = guard.errors;
        notify.notify({
          type: 'invalid_artifact', runId, stage,
          message: `stage ${stage} artifact rejected by contract guardrails (try ${tryIndex + 1}/${cfg.workerRetries + 1}): ${guard.errors.join('; ')}`,
        });
        continue;
      }
      lastErrors = check.errors;
      notify.notify({
        type: 'invalid_verdict', runId, stage,
        message: `stage ${stage} worker output rejected (try ${tryIndex + 1}/${cfg.workerRetries + 1}): ${check.errors.join('; ')}`,
      });
    }
    if (!accepted) {
      notify.notify({ type: 'worker_failed', runId, stage, message: `stage ${stage} worker failed validation after ${cfg.workerRetries + 1} tries: ${lastErrors.join('; ')}` });
      return { status: 'worker_failed', run, stage, errors: lastErrors, steps, summary: state.show(runId) };
    }

    const verdict = accepted.verdict;
    let findingsFile = null;
    if (accepted.findings.length) {
      findingsFile = paths.findings(stage);
      await fs.writeFile(findingsFile, JSON.stringify(accepted.findings, null, 2) + '\n', 'utf8');
    }
    let planHash = null;
    if (stage === 3 && verdict.verdict === 'APPROVED') {
      try {
        planHash = createHash('sha256').update(await fs.readFile(paths.artifact(2))).digest('hex');
      } catch { /* plan file missing; the approval still records without a hash */ }
    }
    try {
      state.verdict(runId, verdict.verdict, {
        note: verdict.note,
        artifact: paths.artifact(stage),
        findingsFile,
        by: stage === 3 && verdict.verdict === 'APPROVED' ? APPROVAL_ROLE : undefined,
        planHash,
      });
    } catch (error) {
      notify.notify({ type: 'error', runId, stage, message: `stage ${stage} verdict rejected by pipeline.mjs: ${error.message}` });
      return { status: 'error', run, stage, errors: [error.message], steps, summary: state.show(runId) };
    }
    const after = state.show(runId);
    if (stage === 3 && verdict.verdict === 'APPROVED') {
      // Approved plan handoff: a copy goes to the builder (implementer) and to
      // the watchtower (second process beside stages 4 and 6) so both work from
      // the same approved plan and hash.
      const handoff = planHandoffDocument(paths, after.run, planHash);
      await fs.writeFile(paths.planHandoff, JSON.stringify(handoff, null, 2) + '\n', 'utf8');
      notify.notify({
        type: 'plan_handoff', runId, stage: 3,
        message: `approved plan handoff written (${path.basename(paths.planHandoff)}, hash ${planHash || 'n/a'}) — delivered to builder and watchtower`,
      });
    }
    notify.notify({
      type: 'stage_transition', runId, stage,
      message: `stage ${stage} ${verdict.verdict} → stage ${after.run.stage} (${after.run.status}, attempt ${after.run.attempt})`,
    });
    refreshDocs();
    // Runner notice in the in-run message room (members see it in their next turn).
    try {
      appendRoomMessage(paths.dir, {
        from: 'runner', to: 'all', intent: 'inform',
        text: `stage ${stage} (${STAGES[stage]?.role || 'worker'}) ${verdict.verdict} → stage ${after.run.stage} (${after.run.status}, attempt ${after.run.attempt})`,
      });
    } catch { /* room is coordination only; never block the pipeline on it */ }

    // Triggered post-run blind implementation review: cold, plan-agnostic
    // second opinion when evaluation results were iffy or on the periodic cadence.
    if (after.run.status === 'done') {
      const every = cfg.blindReviewEvery !== undefined ? cfg.blindReviewEvery : (cfg.blindReview?.every !== undefined ? cfg.blindReview.every : 5);
      const reasons = await blindReviewTriggers({ paths, after, every });
      if (!reasons.length) {
        blindReviewResult = { triggered: false, reasons: [] };
      } else {
        const blind = blindReviewMeta();
        let blindResult = null;
        let blindErrors = [];
        for (let blindTry = 0; blindTry <= cfg.workerRetries; blindTry += 1) {
          try {
            await dispatchBlindReview({
              harness: blindHarness(), runId, trigger: reasons,
              skillDir: path.join(cfg.skillsRoot, blind.skill),
              paths, previousErrors: blindErrors, cwd: cfg.cwd || null,
            });
            const blindCheck = validateBlindReviewArtifact({ paths, runId, trigger: reasons });
            if (blindCheck.ok) { blindResult = blindCheck.value; break; }
            blindErrors = blindCheck.errors;
            notify.notify({ type: 'invalid_blind_review', runId, message: `blind review rejected by guardrails (try ${blindTry + 1}/${cfg.workerRetries + 1}): ${blindCheck.errors.join('; ')}` });
          } catch (error) {
            blindErrors = [error.message];
            notify.notify({ type: 'invalid_blind_review', runId, message: `blind review failed (try ${blindTry + 1}/${cfg.workerRetries + 1}): ${error.message}` });
          }
        }
        if (blindResult) {
          const counts = { critical: 0, significant: 0, minor: 0 };
          for (const finding of blindResult.findings || []) if (finding && finding.severity in counts) counts[finding.severity] += 1;
          const blocking = ['Incomplete', 'Needs rethinking'].includes(blindResult.assessment) || counts.critical > 0;
          notify.notify({
            type: 'blind_review', runId,
            message: `blind review ${blocking ? 'flagged' : 'complete'}: ${blindResult.assessment} (trigger: ${reasons.join('+')}) — ${(blindResult.findings || []).length} finding(s)${(blindResult.findings || []).length ? ` [critical ${counts.critical}, significant ${counts.significant}, minor ${counts.minor}]` : ''}, saved to ${path.basename(paths.blindReview)}`,
          });
          refreshDocs();
          // Telemetry: persist the blind review summary (best effort; never blocks the run).
          try {
            state.recordBlindReview(runId, { trigger: reasons, file: paths.blindReview });
          } catch (error) {
            notify.notify({ type: 'telemetry_failed', runId, message: `could not record blind review telemetry: ${error.message}` });
          }
          blindReviewResult = { triggered: true, reasons, assessment: blindResult.assessment, findings: (blindResult.findings || []).length, counts, blocking };
        } else {
          notify.notify({ type: 'blind_review_failed', runId, message: `blind review failed validation after ${cfg.workerRetries + 1} tries: ${blindErrors.join('; ')}` });
          blindReviewResult = { triggered: true, reasons, assessment: null, findings: 0, blocking: false, failed: true, errors: blindErrors };
        }
      }
    }
  }

  const finalSummary = state.show(runId);
  notify.notify({ type: 'max_steps', runId, message: `max steps (${cfg.maxSteps}) reached at stage ${finalSummary.run.stage}` });
  refreshDocs();
  return { status: 'max_steps', run: finalSummary.run, steps, summary: finalSummary };
}

function parseCliArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i += 1; }
    } else positional.push(arg);
  }
  return { positional, flags };
}

async function main() {
  const { positional, flags } = parseCliArgs(process.argv.slice(2));
  const runId = positional[0] || flags.run;
  if (!runId) {
    console.error('usage: node runner/runner.mjs <run-id> [--title "..."] [--db runs.db] [--harness fake|command --command "..."]');
    process.exit(1);
  }
  const overrides = {};
  const map = {
    db: 'db', 'runs-root': 'runsRoot', 'skills-root': 'skillsRoot', 'state-script': 'stateScript',
    harness: 'harness', command: 'command', 'fake-script': 'fakeScript', 'notify-command': 'notifyCommand',
    task: 'taskRef', cwd: 'cwd', variant: 'variant',
  };
  for (const [flag, key] of Object.entries(map)) if (flags[flag] !== undefined && flags[flag] !== true) overrides[key] = flags[flag];
  if (flags['max-steps'] !== undefined) overrides.maxSteps = Number(flags['max-steps']);
  if (flags['worker-retries'] !== undefined) overrides.workerRetries = Number(flags['worker-retries']);
  const config = resolveConfig(flags.config && flags.config !== true ? path.resolve(String(flags.config)) : null, overrides);
  const result = await runPipeline({
    runId,
    title: flags.title !== undefined ? (flags.title === true ? runId : String(flags.title)) : undefined,
    taskRef: flags.task && flags.task !== true ? String(flags.task) : null,
    config,
    quiet: flags.quiet === true,
  });
  if (result.status === 'worker_failed' || result.status === 'max_steps' || result.status === 'error') process.exitCode = 1;
  console.log(`run ${runId}: ${result.status} (steps ${result.steps})`);
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().catch((error) => { console.error('pipeline runner: ' + error.message); process.exit(1); });
}
