/**
 * Tests for the Implementation Loop runner (runner/runner.mjs).
 * Temp workspace per test (runs.db + runsRoot under os.tmpdir()).
 * Seven numbered stages: 1 requirements -> 2 plan -> 3 plan evaluation + approval ->
 * 4 implementation (builder; watcher sidecar -> 04-watch.json) -> 5 implementation
 * evaluation -> 6 fix findings (builder; watcher sidecar -> 06-watch.json) ->
 * 5 re-review -> 7 verification. No owner stop. Every stage output is ONE JSON
 * document (contract schema + top-level verdict envelope); no Markdown outputs.
 * Run: node --test content/plugins/implementation-loop/runner/tests/runner.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openPipelineDb, SCHEMA_VERSION } from '../../scripts/pipeline-db.mjs';
import { existsSync } from 'node:fs';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { pathToFileURL } from 'node:url';
import { runPipeline, resolveConfig, PLUGIN_ROOT } from '../runner.mjs';
import { createStateAdapter } from '../state.mjs';
import { createRunPaths, STAGES, WATCHED_STAGES } from '../run-layout.mjs';
import { validateArtifacts, validateWatchArtifact } from '../guardrails.mjs';
import { loadStageContract, loadWatchtowerContract, stageNumbers } from '../contracts.mjs';
import { POSITIVE_VERDICT, EVALUATION_STAGES } from '../verdict.mjs';
import { createFakeHarness, buildStubArtifact, buildWatchArtifact } from '../harnesses/fake.mjs';
import { createCommandHarness } from '../harnesses/command.mjs';
import { createLauncherHarness, launcherArgs, launcherFamily } from '../harnesses/launcher.mjs';
import { buildTimeline, writeRunDocs, renderTimelineMarkdown, formatDuration } from '../timeline.mjs';

const SKILLS_ROOT = path.resolve(PLUGIN_ROOT, 'skills');
const STATE_SCRIPT = path.join(PLUGIN_ROOT, 'scripts', 'pipeline.mjs');

const STAGE_OUTPUTS = {
  1: '01-requirements.json', 2: '02-plan.json', 3: '03-plan-review.json', 4: '04-implementation.json',
  5: '05-implementation-review.json', 6: '06-findings.json', 7: '07-verification.json',
};
const WATCH_OUTPUTS = { 4: '04-watch.json', 6: '06-watch.json' };

const builderCalls = (harness) => harness.calls.filter((c) => !c.watch && !c.blindReview).map((c) => c.stage);
const watchCalls = (harness) => harness.calls.filter((c) => c.watch).map((c) => c.stage);
const blindReviewCalls = (harness) => harness.calls.filter((c) => c.blindReview);

async function makeWorkspace(t, runId) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pipeline-runner-test-'));
  t.after(async () => { try { await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} });
  const db = path.join(dir, 'runs.db');
  const runsRoot = path.join(dir, 'runs');
  const runDir = path.join(runsRoot, runId);
  const state = createStateAdapter({ script: STATE_SCRIPT, db });
  const baseArgs = { runId, db, runsRoot, skillsRoot: SKILLS_ROOT, stateScript: STATE_SCRIPT, quiet: true };
  const runFile = (name) => path.join(runDir, name);
  return {
    dir, db, runsRoot, runDir, state, baseArgs,
    exists: async (name) => { try { await fs.access(runFile(name)); return true; } catch { return false; } },
    read: (name) => fs.readFile(runFile(name), 'utf8'),
    readJson: async (name) => JSON.parse(await fs.readFile(runFile(name), 'utf8')),
    readLog: async () => (await fs.readFile(runFile('notifications.log'), 'utf8')).split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l)),
  };
}

test('resolveConfig merges overrides over runner.config.json defaults', () => {
  const defaults = resolveConfig(null, {});
  assert.equal(defaults.db, path.join(PLUGIN_ROOT, 'runs.db'));
  assert.equal(defaults.runsRoot, path.join(PLUGIN_ROOT, 'runs'));
  assert.equal(defaults.skillsRoot, SKILLS_ROOT);
  assert.equal(defaults.stateScript, STATE_SCRIPT);
  assert.equal(defaults.harness, 'fake');
  const dir = path.join(os.tmpdir(), 'pipeline-config-fixture');
  const custom = resolveConfig(null, { db: path.join(dir, 'runs.db'), runsRoot: path.join(dir, 'runs'), skillsRoot: SKILLS_ROOT, stateScript: STATE_SCRIPT, maxSteps: 5, workerRetries: 0 });
  assert.equal(custom.db, path.join(dir, 'runs.db'));
  assert.equal(custom.maxSteps, 5);
  assert.equal(custom.workerRetries, 0);
});

test('happy path: runs 1-7 to done with no owner stop; watcher sidecar watches implementation', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'happy-run');
  const harness = createFakeHarness({});
  const result = await runPipeline({ ...ws.baseArgs, title: 'Happy path run', taskRef: 'TEST-1', harness });
  assert.equal(result.status, 'done');
  assert.equal(result.run.status, 'done');
  assert.equal(result.run.stage, 7);
  assert.deepEqual(builderCalls(harness), [1, 2, 3, 4, 5, 7]);
  assert.deepEqual(watchCalls(harness), [4]);
  for (const stage of [1, 2, 3, 4, 5, 7]) {
    assert.ok(await ws.exists(STAGE_OUTPUTS[stage]), `${STAGE_OUTPUTS[stage]} missing`);
    assert.equal(await ws.exists(`stage-${stage}.verdict.json`), false, 'verdict lives in the output JSON');
  }
  assert.ok(await ws.exists(WATCH_OUTPUTS[4]), '04-watch.json missing');
  assert.equal(await ws.exists(WATCH_OUTPUTS[6]), false);
  assert.equal(await ws.exists(STAGE_OUTPUTS[6]), false);
  assert.match(await ws.read('stage-3.prompt.md'), /evaluating-plan-before-implementation/);
  assert.match(await ws.read('stage-3.prompt.md'), /plan evaluator and approver/i);
  assert.match(await ws.read('stage-4.prompt.md'), /watchtower/);
  assert.match(await ws.read('stage-4.watch.prompt.md'), /watchtower/);
  assert.match(await ws.read('stage-4.watch.prompt.md'), /stage-4\.builder\.done/);
  assert.match(await ws.read('stage-5.prompt.md'), /04-watch\.json/);
  // Approved plan handoff: one copy delivered to the builder AND to the watchtower.
  assert.ok(await ws.exists('approved-plan-handoff.json'), 'approved-plan-handoff.json missing');
  const handoff = await ws.readJson('approved-plan-handoff.json');
  assert.equal(handoff.verdict, 'APPROVED');
  assert.equal(handoff.planArtifact, '02-plan.json');
  assert.equal(handoff.planHash, createHash('sha256').update(await ws.read(STAGE_OUTPUTS[2])).digest('hex'));
  assert.deepEqual(handoff.deliveredTo, ['builder', 'watcher']);
  assert.match(await ws.read('stage-4.prompt.md'), /approved-plan-handoff\.json/);
  assert.match(await ws.read('stage-4.watch.prompt.md'), /Approved plan handoff/);
  assert.match(await ws.read('stage-4.watch.prompt.md'), /approved-plan-handoff\.json/);
  assert.ok((await ws.readLog()).some((e) => e.type === 'plan_handoff'));
  // Clean first run: no blind review trigger.
  assert.equal(blindReviewCalls(harness).length, 0);
  assert.equal(result.blindReview.triggered, false);
  assert.ok(await ws.exists('stage-4.builder.done'));
  const output3 = await ws.readJson(STAGE_OUTPUTS[3]);
  assert.equal(output3.verdict, 'APPROVED');
  assert.equal(output3.evaluation.verdict, 'APPROVED');
  const output7 = await ws.readJson(STAGE_OUTPUTS[7]);
  assert.equal(output7.verdict, 'PASS');

  const summary = ws.state.show('happy-run');
  assert.equal(summary.run.approved_by, 'plan-approver');
  assert.ok(summary.run.approved_at);
  assert.equal(summary.run.plan_hash, createHash('sha256').update(await ws.read(STAGE_OUTPUTS[2])).digest('hex'));
  assert.equal(summary.events.some((e) => e.action === 'approve' && e.stage === 3 && e.verdict === 'APPROVED'), true);
  assert.equal(summary.events.at(-1).action, 'done');
  assert.equal(summary.events.at(-1).stage, 7);
  const log = await ws.readLog();
  assert.equal(log.filter((e) => e.type === 'waiting_owner').length, 0);
  assert.equal(log.filter((e) => e.type === 'watch_report').length, 1);
  assert.equal(log.at(-1).type, 'done');
});

test('stage 3 REWORK loops back to stage 2 and records plan findings (closed on approval)', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'rework-run');
  const finding = { id: 'F-1', severity: 'high', requirement: 'R-1', summary: 'Plan needs a rollback step' };
  const harness = createFakeHarness({ verdicts: { '3': ['REWORK', 'APPROVED'] }, findings: { '3': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Rework loop run', harness });
  assert.equal(result.status, 'done');
  assert.deepEqual(builderCalls(harness), [1, 2, 3, 2, 3, 4, 5, 7]);
  assert.deepEqual(watchCalls(harness), [4]);
  assert.equal(harness.calls.filter((c) => !c.watch)[4].attempt, 2);
  const summary = ws.state.show('rework-run');
  const planFinding = summary.findings.find((f) => f.summary === finding.summary);
  assert.equal(planFinding.stage, 3);
  assert.equal(planFinding.disposition, 'fixed');
  assert.equal(summary.run.approved_by, 'plan-approver');
});

test('stage 5 FINDINGS loops through stage 6 fix (watcher sidecar watches again) before re-review', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'findings-run');
  const finding = { id: 'F-2', severity: 'medium', requirement: 'R-3', summary: 'Add the missing regression test' };
  const harness = createFakeHarness({ verdicts: { '5': ['FINDINGS', 'PASS'] }, findings: { '5': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Findings loop run', harness });
  assert.equal(result.status, 'done');
  assert.deepEqual(builderCalls(harness), [1, 2, 3, 4, 5, 6, 5, 7]);
  assert.deepEqual(watchCalls(harness), [4, 6]);
  // Iffy evaluation results (stage 5 FINDINGS) trigger the cold blind implementation review.
  assert.equal(blindReviewCalls(harness).length, 1);
  assert.equal(result.blindReview.triggered, true);
  assert.ok(result.blindReview.reasons.includes('iffy'));
  const blind = await ws.readJson('08-blind-review.json');
  assert.equal(blind.audit, 'blind-implementation-review');
  assert.deepEqual(blind.triggeredBy, result.blindReview.reasons);
  assert.equal(blind.assessment, 'Solid');
  assert.ok(await ws.exists('blind-review.prompt.md'));
  assert.match(await ws.read('blind-review.prompt.md'), /Strict blindness rule/);
  assert.ok((await ws.readLog()).some((e) => e.type === 'blind_review'));
  assert.ok(await ws.exists(STAGE_OUTPUTS[6]));
  assert.ok(await ws.exists(WATCH_OUTPUTS[6]));
  assert.match(await ws.read('stage-6.prompt.md'), /watchtower/);
  assert.match(await ws.read('stage-6.prompt.md'), /approved-plan-handoff\.json/);
  assert.match(await ws.read('stage-6.watch.prompt.md'), /remediation/);
  assert.match(await ws.read('stage-6.watch.prompt.md'), /Approved plan handoff/);
  const summary = ws.state.show('findings-run');
  const implFinding = summary.findings.find((f) => f.summary === finding.summary);
  assert.equal(implFinding.stage, 5);
  assert.equal(implFinding.disposition, 'fixed');
});

test('stage 5 PLAN_DRIFT returns to stage 3, requires an amended plan, then continues', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'plan-drift-review');
  const finding = { id: 'F-21', severity: 'critical', requirement: 'R-31', summary: 'Approved plan framing does not match the installed runtime' };
  const harness = createFakeHarness({ verdicts: { '5': ['PLAN_DRIFT', 'PASS'] }, findings: { '5': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Plan drift from review', harness });
  assert.equal(result.status, 'done');
  assert.deepEqual(builderCalls(harness), [1, 2, 3, 4, 5, 3, 4, 5, 7]);
  const summary = ws.state.show('plan-drift-review');
  assert.equal(summary.run.status, 'done');
  assert.equal(summary.run.repair_attempt || 0, 0, 'PLAN_DRIFT is not an implementation repair cycle');
  const driftLoops = summary.events.filter((e) => e.action === 'loop' && e.stage === 5 && e.verdict === 'PLAN_DRIFT');
  assert.equal(driftLoops.length, 1);
  const approves = summary.events.filter((e) => e.action === 'approve' && e.stage === 3);
  assert.equal(approves.length, 2, 'the amended plan got a fresh approval');
  const plan = await ws.readJson('02-plan.json');
  assert.equal(plan.planDriftAmendment, 'Fake evaluator amended the plan after stage 5 PLAN_DRIFT.');
  const handoff = await ws.readJson('approved-plan-handoff.json');
  const newHash = createHash('sha256').update(await fs.readFile(pathsFor(ws).artifact(2))).digest('hex');
  assert.equal(handoff.planHash, newHash);
  assert.equal(summary.run.plan_hash, newHash);
  assert.match(await ws.read('stage-5.prompt.md'), /PLAN_DRIFT/);
});

test('stage 5 PLAN_DRIFT without findings is rejected', { timeout: 60_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'plan-drift-no-findings');
  const harness = createFakeHarness({
    verdicts: { '5': ['PLAN_DRIFT'] },
    verdictFindings: { '5': [] },
  });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Plan drift missing findings', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 5);
  const rejected = (await ws.readLog()).filter((e) => e.type === 'invalid_verdict');
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].message, /PLAN_DRIFT requires at least one finding/);
});

test('Type 2 variant: shared attempt budget of 2 ends the loop with a Closeout Brief (stage 8)', { timeout: 180_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'type2-brief');
  const harness = createFakeHarness({ verdicts: { '5': ['FINDINGS', 'FINDINGS', 'FINDINGS'] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Type 2 bounded run', harness, variant: 'type2' });
  assert.equal(result.status, 'briefed');
  assert.deepEqual(builderCalls(harness), [1, 2, 3, 4, 5, 6, 5, 6, 5, 8]);
  const summary = ws.state.show('type2-brief');
  assert.equal(summary.run.status, 'briefed');
  assert.equal(summary.run.loop_variant, 'type2');
  assert.equal(summary.run.back_attempts, 3, 'the third back edge exceeded the budget of 2 and entered the brief');
  assert.equal(summary.run.repair_attempt || 0, 0, 'Type 2 counts back edges instead of repair_attempt');
  const backLoops = summary.events.filter((e) => e.action === 'loop' && e.stage === 5);
  assert.equal(backLoops.length, 3);
  assert.equal(backLoops[0].verdict, 'FINDINGS');
  const brief = await ws.readJson('08-closeout-brief.json');
  assert.equal(brief.stage, 8);
  assert.equal(brief.loopVariant, 'type2');
  assert.equal(brief.endReason.code, 'attempt_budget_exhausted');
  assert.ok(brief.openIssues.length >= 1, 'the open findings are explained in the brief');
  assert.equal(summary.events.filter((e) => e.action === 'done' && e.stage === 8).length, 1);
  assert.match(await ws.read('stage-8.prompt.md'), /writing-closeout-brief/);
  assert.match(await ws.read('stage-8.prompt.md'), /08-closeout-brief\.json/);
});

test('Type 2 variant: PLAN_DRIFT back edges count against the same budget and end in the brief', { timeout: 240_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'type2-drift-budget');
  const finding = { id: 'F-31', severity: 'critical', requirement: 'R-01', summary: 'Approved plan cannot be satisfied as written' };
  const harness = createFakeHarness({ verdicts: { '5': ['PLAN_DRIFT', 'PLAN_DRIFT', 'PLAN_DRIFT'] }, findings: { '5': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Type 2 drift budget', harness, variant: 'type2' });
  assert.equal(result.status, 'briefed');
  assert.deepEqual(builderCalls(harness), [1, 2, 3, 4, 5, 3, 4, 5, 3, 4, 5, 8]);
  const summary = ws.state.show('type2-drift-budget');
  assert.equal(summary.run.back_attempts, 3);
  const approves = summary.events.filter((e) => e.action === 'approve' && e.stage === 3);
  assert.equal(approves.length, 3, 'both drift amendments were re-approved before the budget was spent');
  const brief = await ws.readJson('08-closeout-brief.json');
  assert.equal(brief.endReason.lastStage, 5);
  assert.equal(brief.endReason.code, 'attempt_budget_exhausted');
});

test('stage 7 FAIL loops through stage 6 fix and stage 5 re-review before passing', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'verify-fail-run');
  const harness = createFakeHarness({ verdicts: { '7': ['FAIL', 'PASS'] }, findings: { '7': [{ id: 'F-3', severity: 'high', summary: 'Verification command failed' }] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Verify fail loop run', harness });
  assert.equal(result.status, 'done');
  assert.deepEqual(builderCalls(harness), [1, 2, 3, 4, 5, 7, 6, 5, 7]);
  assert.deepEqual(watchCalls(harness), [4, 6]);
  assert.equal(blindReviewCalls(harness).length, 1, 'stage 7 FAIL is an iffy result → blind review');
  assert.ok(result.blindReview.reasons.includes('iffy'));
  const summary = ws.state.show('verify-fail-run');
  assert.equal(summary.findings.every((f) => f.disposition === 'fixed'), true);
  // Bug fix: stage 7 FAIL findings are saved to runs.db, shown to stage 6, and closed after remediation.
  const finding7 = summary.findings.find((f) => f.finding_id === 'F-3');
  assert.ok(finding7, 'stage 7 FAIL finding saved to runs.db');
  assert.equal(finding7.stage, 7);
  assert.equal(finding7.disposition, 'fixed');
  assert.match(await ws.read('stage-6.prompt.md'), /F-3/);
  assert.match(await ws.read('stage-6.prompt.md'), /Verification command failed/);
});

test('invalid verdict is retried and the stage still completes', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'retry-run');
  const harness = createFakeHarness({ invalidAttempts: { '3': 1 } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Retry run', harness });
  assert.equal(result.status, 'done');
  assert.equal(harness.calls.filter((c) => c.stage === 3 && !c.watch).length, 2);
  const log = await ws.readLog();
  assert.equal(log.filter((e) => e.type === 'invalid_verdict').length, 1);
});

test('worker_failed when invalid verdict retries are exhausted (workerRetries: 0)', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'failed-run');
  const harness = createFakeHarness({ invalidAttempts: { '3': 5 } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Failed run', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 3);
  const log = await ws.readLog();
  assert.equal(log.filter((e) => e.type === 'worker_failed').length, 1);
});

test('runner rejects an APPROVED stage 3 verdict that carries a critical finding', { timeout: 60_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'contradict-stage3');
  const finding = { id: 'F-1', severity: 'critical', requirement: 'R-01', summary: 'Critical defect left open' };
  const harness = createFakeHarness({ verdicts: { '3': ['APPROVED'] }, verdictFindings: { '3': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Contradictory stage 3', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 3);
  const rejected = (await ws.readLog()).filter((e) => e.type === 'invalid_verdict');
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].message, /APPROVED contradicts blocking finding/);
  assert.equal(ws.state.show('contradict-stage3').run.stage, 3);
});

test('runner rejects a PASS stage 5 verdict when the embedded evaluation reports a missing requirement', { timeout: 60_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'contradict-stage5');
  const harness = createFakeHarness({
    verdicts: { '5': ['PASS'] },
    evaluation: {
      '5': {
        coverage: [
          { requirement: 'R-01', status: 'covered', evidence: 'test passes' },
          { requirement: 'R-02', status: 'missing', evidence: 'no implementation found' },
        ],
        counts: { requirements: 2, covered: 1, missing: 1, critical: 0, high: 0, medium: 0, low: 0 },
      },
    },
  });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Contradictory stage 5', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 5);
  const rejected = (await ws.readLog()).filter((e) => e.type === 'invalid_verdict');
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].message, /PASS contradicts coverage: R-02 is missing/);
  assert.equal(ws.state.show('contradict-stage5').run.stage, 5);
});

test('runner rejects a stage 3 output when the embedded evaluation is missing', { timeout: 60_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'missing-eval');
  const harness = createFakeHarness({ omitEvaluation: ['3'] });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Missing evaluation payload', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 3);
  const rejected = (await ws.readLog()).filter((e) => e.type === 'invalid_verdict');
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].message, /evaluation payload is missing from the stage output JSON/);
});

test('command harness: external worker drives stages 1-7 with the watcher sidecar to done', { timeout: 60_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'command-run');
  const workerFile = path.join(ws.dir, 'worker.mjs');
  const fakeModuleUrl = pathToFileURL(path.join(PLUGIN_ROOT, 'runner', 'harnesses', 'fake.mjs')).href;
  await fs.writeFile(workerFile, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    `const { buildStubArtifact, buildWatchArtifact } = await import(${JSON.stringify(fakeModuleUrl)});`,
    "const stage = Number(process.env.PIPELINE_STAGE);",
    "const runDir = path.dirname(process.env.PIPELINE_ARTIFACT_FILE);",
    "fs.appendFileSync(path.join(runDir, 'pipeline-roles.ndjson'), JSON.stringify({ stage, watch: process.env.PIPELINE_WATCH === '1', role: process.env.PIPELINE_ROLE }) + '\\n');",
    "if (process.env.PIPELINE_WATCH === '1') {",
    "  fs.writeFileSync(process.env.PIPELINE_ARTIFACT_FILE, buildWatchArtifact({ watchStage: stage, runId: process.env.PIPELINE_RUN_ID, runDir }));",
    "} else {",
    "  const verdicts = { 3: 'APPROVED', 5: 'PASS', 7: 'PASS' };",
    "  const verdict = verdicts[stage] || 'DONE';",
    "  const output = buildStubArtifact({ stage, runId: process.env.PIPELINE_RUN_ID, attempt: Number(process.env.PIPELINE_ATTEMPT) || 1, verdict, runDir });",
    "  fs.writeFileSync(process.env.PIPELINE_ARTIFACT_FILE, output);",
    "}",
  ].join('\n'), 'utf8');
  const harness = createCommandHarness({ command: `"${process.execPath}" "${workerFile}"`, cwd: ws.dir, timeoutMs: 30_000 });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Command run', harness });
  assert.equal(result.status, 'done');
  assert.equal(await ws.exists('04-implementation.json'), true);
  assert.equal(await ws.exists('04-watch.json'), true);
  assert.equal(await ws.exists('07-verification.json'), true);
  const summary = ws.state.show('command-run');
  assert.equal(summary.run.approved_by, 'plan-approver');
  assert.equal(summary.run.status, 'done');
  // PIPELINE_ROLE carries the real stage role (message.mjs env defaults rely on it).
  const roleRows = (await fs.readFile(path.join(ws.runDir, 'pipeline-roles.ndjson'), 'utf8')).trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.ok(roleRows.filter((r) => !r.watch && [1, 2, 4].includes(r.stage)).every((r) => r.role === 'builder'));
  assert.ok(roleRows.filter((r) => !r.watch && [3, 5].includes(r.stage)).every((r) => r.role === 'evaluator'));
  assert.ok(roleRows.filter((r) => !r.watch && r.stage === 7).every((r) => r.role === 'verifier'));
  assert.ok(roleRows.filter((r) => r.watch).every((r) => r.role === 'watcher'));
  assert.equal(roleRows.some((r) => r.role === 'stage'), false, 'stage workers expose their real role');
});

test('run brief 00-run-brief.json is optional and validated against contract 1 when present', { timeout: 120_000 }, async (t) => {
  const brief = {
    runId: 'brief-run', task: 'TEST-2', title: 'Brief run', repo: 'C:/tmp/repo', created: '2026-12-22',
    orchestrator: 'runner/runner.mjs', intent: 'Exercise the optional run brief input.',
    sources: { transcripts: [], libraryRecords: [], ownerWords: [], repoDocs: [] },
    scopeBounds: { inScope: 'brief input', outOfScope: 'nothing', constraints: [] },
    successCriteria: [], gaps: [],
  };
  const good = await makeWorkspace(t, 'brief-run');
  await fs.mkdir(good.runDir, { recursive: true });
  await fs.writeFile(path.join(good.runDir, '00-run-brief.json'), JSON.stringify(brief, null, 2), 'utf8');
  const okResult = await runPipeline({ ...good.baseArgs, title: 'Brief run', harness: createFakeHarness({}) });
  assert.equal(okResult.status, 'done');
  assert.match(await good.read('stage-1.prompt.md'), /00-run-brief\.json \(run brief \(contract 1\)\)/);

  const bad = await makeWorkspace(t, 'bad-brief');
  await fs.mkdir(bad.runDir, { recursive: true });
  await fs.writeFile(path.join(bad.runDir, '00-run-brief.json'), JSON.stringify({ ...brief, runId: 'bad-brief', orchestrator: 'llm-agent' }), 'utf8');
  await assert.rejects(
    () => runPipeline({ ...bad.baseArgs, title: 'Bad brief', harness: createFakeHarness({}) }),
    /run brief 00-run-brief\.json rejected by contract 1: .*orchestrator must equal "runner\/runner\.mjs"/,
  );
});

test('BOM-prefixed config and fake-script files are parsed', { timeout: 60_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'bom-run');
  const fakeScript = path.join(ws.dir, 'fake.json');
  const configFile = path.join(ws.dir, 'runner.config.json');
  const bom = '\uFEFF';
  await fs.writeFile(fakeScript, bom + JSON.stringify({ verdicts: { '3': ['APPROVED'], '5': ['PASS'], '7': ['PASS'] } }), 'utf8');
  await fs.writeFile(configFile, bom + JSON.stringify({ db: ws.db, runsRoot: ws.runsRoot, skillsRoot: SKILLS_ROOT, stateScript: STATE_SCRIPT, harness: 'fake', fakeScript, maxSteps: 50, workerRetries: 2 }), 'utf8');
  const config = resolveConfig(configFile, {});
  const result = await runPipeline({ runId: 'bom-run', title: 'BOM run', config });
  assert.equal(result.status, 'done');
});

test('contract guardrails: JSON schema, requirement coverage and finding dispositions', async (t) => {
  const ws = await makeWorkspace(t, 'guard-direct');
  const paths = createRunPaths(ws.runsRoot, 'guard-direct');
  await paths.ensure();

  // Stage 1: an envelope-only output JSON without contract fields fails the schema.
  await fs.writeFile(paths.artifact(1), JSON.stringify({ stage: 1, runId: 'guard-direct', skill: STAGES[1].skill, verdict: 'DONE', note: 'stub', findings: [] }), 'utf8');
  const broken = validateArtifacts({ stage: 1, verdict: 'DONE', paths });
  assert.equal(broken.ok, false);
  assert.ok(broken.errors.some((e) => e.includes('missing required field "intent"')));
  assert.ok(broken.errors.some((e) => e.includes('missing required field "functionalRequirements"')));

  // Contract-shaped requirements with two IDs pass; a plan covering only one fails.
  await fs.writeFile(paths.artifact(1), buildStubArtifact({ stage: 1, runId: 'guard-direct', verdict: 'DONE', requirementIds: ['R-01', 'R-02'] }), 'utf8');
  assert.deepEqual(validateArtifacts({ stage: 1, verdict: 'DONE', paths }).errors, []);
  await fs.writeFile(paths.artifact(2), buildStubArtifact({ stage: 2, runId: 'guard-direct', verdict: 'DONE', requirementIds: ['R-01'] }), 'utf8');
  const partialPlan = validateArtifacts({ stage: 2, verdict: 'DONE', paths });
  assert.equal(partialPlan.ok, false);
  assert.ok(partialPlan.errors.some((e) => e.includes('plan does not cover R-02')));
  await fs.writeFile(paths.artifact(2), buildStubArtifact({ stage: 2, runId: 'guard-direct', verdict: 'DONE', runDir: paths.dir }), 'utf8');
  assert.deepEqual(validateArtifacts({ stage: 2, verdict: 'DONE', paths }).errors, []);

  // Open findings: stage 2 and stage 6 must carry a disposition row per finding ID.
  const open = [{ finding_id: 'F-1', severity: 'high' }];
  const goodPlan = await ws.read(STAGE_OUTPUTS[2]);
  const stalePlan = validateArtifacts({ stage: 2, verdict: 'DONE', paths, openFindings: open });
  assert.equal(stalePlan.ok, false);
  assert.ok(stalePlan.errors.some((e) => e.includes('prior finding F-1 has no disposition row')));
  await fs.writeFile(paths.artifact(2), buildStubArtifact({ stage: 2, runId: 'guard-direct', verdict: 'DONE', runDir: paths.dir, openFindings: open }), 'utf8');
  assert.deepEqual(validateArtifacts({ stage: 2, verdict: 'DONE', paths, openFindings: open }).errors, []);
  await fs.writeFile(paths.artifact(2), goodPlan, 'utf8');

  const bad6 = JSON.parse(buildStubArtifact({ stage: 6, runId: 'guard-direct', verdict: 'DONE', runDir: paths.dir, openFindings: open }));
  bad6.findingDispositions = [{ finding: 'F-1', severity: 'high', disposition: 'fixed', change: 'fake', retestEvidence: '12/12 passed' }];
  bad6.findingDispositions[0].disposition = 'pending';
  bad6.regressionChecks = [{ check: 'Tests', command: 'npm test', result: 'all tests pass' }];
  await fs.writeFile(paths.artifact(6), JSON.stringify(bad6, null, 2), 'utf8');
  const badRemediation = validateArtifacts({ stage: 6, verdict: 'DONE', paths, openFindings: open });
  assert.equal(badRemediation.ok, false);
  assert.ok(badRemediation.errors.some((e) => e.includes('finding F-1 needs a disposition (fixed / rejected)')));
  assert.ok(badRemediation.errors.some((e) => e.includes('exact regression check results')));
  await fs.writeFile(paths.artifact(6), buildStubArtifact({ stage: 6, runId: 'guard-direct', verdict: 'DONE', runDir: paths.dir, openFindings: open }), 'utf8');
  assert.deepEqual(validateArtifacts({ stage: 6, verdict: 'DONE', paths, openFindings: open }).errors, []);
});

test('contract guardrails: evaluation coverage, prior findings, watch irregularities and plan hash', async (t) => {
  const ws = await makeWorkspace(t, 'guard-eval');
  const paths = createRunPaths(ws.runsRoot, 'guard-eval');
  await paths.ensure();
  await fs.writeFile(paths.artifact(1), buildStubArtifact({ stage: 1, runId: 'guard-eval', verdict: 'DONE', requirementIds: ['R-01', 'R-02'] }), 'utf8');
  await fs.writeFile(paths.artifact(2), buildStubArtifact({ stage: 2, runId: 'guard-eval', verdict: 'DONE', runDir: paths.dir }), 'utf8');
  const planHash = createHash('sha256').update(await fs.readFile(paths.artifact(2))).digest('hex');
  const open = [{ finding_id: 'F-1', severity: 'high' }];

  // Stage 3 evaluation that misses R-02 and the open finding.
  const stage3Doc = JSON.parse(buildStubArtifact({ stage: 3, runId: 'guard-eval', verdict: 'APPROVED', runDir: paths.dir }));
  stage3Doc.evaluation.coverage = [{ requirement: 'R-01', status: 'covered', evidence: 'ok' }];
  stage3Doc.evaluation.priorFindings = [];
  stage3Doc.evaluation.counts = { requirements: 1, covered: 1, missing: 0, critical: 0, high: 0, medium: 0, low: 0 };
  await fs.writeFile(paths.artifact(3), JSON.stringify(stage3Doc, null, 2), 'utf8');
  const stage3 = validateArtifacts({ stage: 3, verdict: 'APPROVED', paths, openFindings: open });
  assert.equal(stage3.ok, false);
  assert.ok(stage3.errors.some((e) => e.includes('coverage matrix is missing R-02')));
  assert.ok(stage3.errors.some((e) => e.includes('report does not disposition prior finding F-1')));

  // Wrong plan hash in the evaluation and approval record is rejected.
  await fs.writeFile(paths.artifact(3), buildStubArtifact({ stage: 3, runId: 'guard-eval', verdict: 'APPROVED', runDir: paths.dir }).split(planHash).join('0'.repeat(64)), 'utf8');
  const wrongHash = validateArtifacts({ stage: 3, verdict: 'APPROVED', paths });
  assert.ok(wrongHash.errors.some((e) => e.includes('evaluation.planHash does not match sha256(02-plan.json)')));
  assert.ok(wrongHash.errors.some((e) => e.includes('stage 3 APPROVED report must record the plan hash')));

  // Watch report guardrails: the watcher's 04-watch.json must follow contracts/watchtower.json.
  await fs.writeFile(paths.watch(4), JSON.stringify({ runId: 'guard-eval', watchStage: 4, status: 'BROKEN' }), 'utf8');
  const brokenWatch = validateWatchArtifact({ watchStage: 4, paths });
  assert.equal(brokenWatch.ok, false);
  assert.ok(brokenWatch.errors.some((e) => e.includes('missing required field')));
  await fs.writeFile(paths.watch(4), buildWatchArtifact({ watchStage: 4, runId: 'guard-eval', watchIds: ['W-01'] }), 'utf8');
  assert.deepEqual(validateWatchArtifact({ watchStage: 4, paths }).errors, []);

  // Watch irregularities W-xx must be dispositioned by stage 5 (evaluation) and stage 7 (verification).
  const good5 = buildStubArtifact({ stage: 5, runId: 'guard-eval', verdict: 'PASS', runDir: paths.dir });
  assert.match(good5, /W-01/);
  await fs.writeFile(paths.artifact(5), good5.replace(/W-01/g, 'W-XX'), 'utf8');
  const stage5 = validateArtifacts({ stage: 5, verdict: 'PASS', paths });
  assert.equal(stage5.ok, false);
  assert.ok(stage5.errors.some((e) => e.includes('watch irregularity W-01')));
  await fs.writeFile(paths.artifact(5), good5, 'utf8');
  assert.deepEqual(validateArtifacts({ stage: 5, verdict: 'PASS', paths }).errors, []);

  await fs.writeFile(paths.artifact(7), buildStubArtifact({ stage: 7, runId: 'guard-eval', verdict: 'PASS', runDir: paths.dir }).replace(/W-01/g, 'W-XX'), 'utf8');
  const stage7 = validateArtifacts({ stage: 7, verdict: 'PASS', paths, findings: [{ finding_id: 'F-1' }] });
  assert.equal(stage7.ok, false);
  assert.ok(stage7.errors.some((e) => e.includes('watch irregularity W-01')));
  assert.ok(stage7.errors.some((e) => e.includes('does not mention finding F-1')));
  await fs.writeFile(paths.artifact(7), buildStubArtifact({ stage: 7, runId: 'guard-eval', verdict: 'PASS', runDir: paths.dir, allFindings: [{ finding_id: 'F-1' }] }), 'utf8');
  assert.deepEqual(validateArtifacts({ stage: 7, verdict: 'PASS', paths, findings: [{ finding_id: 'F-1' }] }).errors, []);
});

test('guardrail failure is re-dispatched with the rejection list in the repair prompt', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'guard-repair');
  const harness = createFakeHarness({ invalidArtifacts: { '2': 1 } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Guardrail repair run', harness });
  assert.equal(result.status, 'done');
  assert.equal(harness.calls.filter((c) => c.stage === 2).length, 2);
  const rejected = (await ws.readLog()).filter((e) => e.type === 'invalid_artifact');
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].message, /artifact rejected by contract guardrails/);
  assert.match(rejected[0].message, /missing required field/);
  const prompt = await ws.read('stage-2.prompt.md');
  assert.match(prompt, /Previous attempt rejected — auto-repair/);
  assert.match(prompt, /missing required field/);
  assert.match(prompt, /02-plan\.json/);
  assert.match(prompt, /machine\.json/);
});

test('worker_failed when guardrail rejections exhaust workerRetries', { timeout: 60_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'guard-fail');
  const harness = createFakeHarness({ invalidArtifacts: { '1': 3 } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Guardrail fail run', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 1);
  const log = await ws.readLog();
  assert.equal(log.filter((e) => e.type === 'invalid_artifact').length, 1);
});

test('watchtower report failure is retried with the watch repair prompt', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'watch-repair');
  const harness = createFakeHarness({ invalidWatchArtifacts: { '4': 1 } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Watch repair run', harness });
  assert.equal(result.status, 'done');
  assert.equal(harness.calls.filter((c) => c.watch && c.stage === 4).length, 2);
  const rejected = (await ws.readLog()).filter((e) => e.type === 'invalid_watch_artifact');
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].message, /watchtower report rejected by watch guardrails/);
  const prompt = await ws.read('stage-4.watch.prompt.md');
  assert.match(prompt, /Previous attempt rejected — auto-repair/);
  assert.match(prompt, /missing required field/);
  assert.match(prompt, /watchtower\.json/);
});

test('worker_failed when the watchtower report keeps failing watch guardrails', { timeout: 60_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'watch-fail');
  const harness = createFakeHarness({ invalidWatchArtifacts: { '4': 3 } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Watch fail run', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 4);
  const log = await ws.readLog();
  assert.equal(log.filter((e) => e.type === 'worker_failed').length, 1);
});

test('requirements and watch irregularities flow through every guarded JSON artifact', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'guard-flow');
  const harness = createFakeHarness({ requirements: ['R-01', 'R-02'], watch: { '4': ['W-01'] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Guardrail flow run', harness });
  assert.equal(result.status, 'done');
  for (const id of ['R-01', 'R-02']) assert.match(await ws.read('02-plan.json'), new RegExp(id));
  assert.match(await ws.read('04-watch.json'), /W-01/);
  for (const name of ['04-watch.json', '05-implementation-review.json', '07-verification.json']) {
    assert.match(await ws.read(name), /W-01/);
  }
});

test('JSON stage contracts are the single source of truth for runner metadata, rules and prompts', async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(PLUGIN_ROOT, 'plugin.json'), 'utf8'));
  assert.match(manifest.version, /^0\.\d+\.\d+$/);
  assert.ok(manifest.contracts.includes('contracts/index.json'));
  assert.ok(manifest.contracts.includes('verdict.schema.json'));
  assert.ok(!manifest.contracts.some((file) => file.endsWith('.md')), 'manifest lists JSON contracts, not Markdown');
  for (const file of manifest.contracts) assert.equal(existsSync(path.join(PLUGIN_ROOT, file)), true, `${file} exists`);
  const contractFiles = await fs.readdir(path.join(PLUGIN_ROOT, 'contracts'));
  assert.ok(!contractFiles.some((name) => name.endsWith('.md')), 'no Markdown contract files remain');
  assert.deepEqual(stageNumbers(), [1, 2, 3, 4, 5, 6, 7, 8]);
  for (const stage of stageNumbers()) {
    const { contract } = loadStageContract(stage);
    assert.deepEqual([contract.skill, contract.artifact, contract.verdicts, contract.role], [STAGES[stage].skill, STAGES[stage].output, STAGES[stage].verdicts, STAGES[stage].role]);
    assert.equal(contract.artifact.endsWith('.json'), true, `stage ${stage} output is JSON`);
    assert.ok(contract.schema && contract.schema.type === 'object' && Array.isArray(contract.schema.required), `stage ${stage} contract declares a schema`);
    assert.ok(Array.isArray(contract.checks) && contract.checks.length > 0, `stage ${stage} contract declares checks`);
    const stageManifest = manifest.pipeline.stages.find((entry) => entry.stage === stage);
    assert.equal(stageManifest.output, contract.artifact);
    assert.ok(stageManifest.contracts.some((ref) => existsSync(path.join(PLUGIN_ROOT, ref.file))), `stage ${stage} manifest contract file exists`);
  }
  const watchtower = loadWatchtowerContract().contract;
  assert.deepEqual(WATCHED_STAGES, {
    4: { skill: 'watchtower', output: '04-watch.json', label: 'implementation', lane: 'implementation watch sidecar', role: 'watcher' },
    6: { skill: 'watchtower', output: '06-watch.json', label: 'remediation', lane: 'remediation watch sidecar', role: 'watcher' },
  });
  assert.deepEqual(watchtower.watches.map((w) => [w.stage, w.report]), [[4, '04-watch.json'], [6, '06-watch.json']]);
  assert.deepEqual(Object.keys(POSITIVE_VERDICT).map(Number), [3, 5, 7]);
  assert.deepEqual([...EVALUATION_STAGES], [3, 5]);
  assert.ok(Array.isArray(watchtower.checks) && watchtower.checks.some((check) => check.type === 'watchSidecar'));
  for (const role of Object.values(manifest.pipeline.agents)) {
    assert.deepEqual(Object.keys(role).filter((key) => ['model', 'profile', 'harness'].includes(key)), [], 'manifest agents use role labels only');
  }
});

test('blind review triggers periodically every Nth completed run and records its assessment', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'blind-periodic');
  const harness = createFakeHarness({
    blindReview: {
      assessment: 'Functional but needs hardening',
      findings: [{ id: 'BR-01', severity: 'significant', area: 'error handling', evidence: 'fake evidence', observation: 'fake observation', recommendation: 'fix it' }],
    },
  });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Blind periodic run', harness, blindReviewEvery: 1 });
  assert.equal(result.status, 'done');
  assert.equal(blindReviewCalls(harness).length, 1);
  assert.deepEqual(result.blindReview.reasons, ['periodic']);
  assert.equal(result.blindReview.assessment, 'Functional but needs hardening');
  assert.equal(result.blindReview.blocking, false);
  const doc = await ws.readJson('08-blind-review.json');
  assert.deepEqual(doc.triggeredBy, ['periodic']);
  assert.equal(doc.audit, 'blind-implementation-review');
  assert.equal(doc.findings[0].id, 'BR-01');
  assert.match(await ws.read('blind-review.prompt.md'), /Triggered by: `periodic`/);
  assert.ok((await ws.readLog()).some((e) => e.type === 'blind_review' && /Functional but needs hardening/.test(e.message)));
});

test('blind review guardrail failure is repaired and critical findings flag the audit', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'blind-repair');
  const harness = createFakeHarness({
    invalidBlindReview: 1,
    blindReview: {
      assessment: 'Incomplete',
      findings: [{ id: 'BR-01', severity: 'critical', area: 'auth', evidence: 'fake evidence', observation: 'fake observation', recommendation: 'fix it' }],
    },
  });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Blind repair run', harness, blindReviewEvery: 1 });
  assert.equal(result.status, 'done');
  assert.equal(blindReviewCalls(harness).length, 2);
  assert.equal(result.blindReview.blocking, true);
  assert.ok((await ws.readLog()).some((e) => e.type === 'invalid_blind_review'));
  const doc = await ws.readJson('08-blind-review.json');
  assert.equal(doc.assessment, 'Incomplete');
  assert.match(await ws.read('blind-review.prompt.md'), /Previous attempt rejected — auto-repair/);
});

test('stage 3 REWORK findings without summary are stored (findings.schema.json fields) and closed on approval', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'rework-nosummary');
  const finding = {
    id: 'F-2', severity: 'high', requirement: 'R-01', evidence: 'plan section 3',
    observed: 'Plan omits rollback steps', expected: 'Rollback section required', requiredChange: 'Add rollback steps to section 4',
  };
  const harness = createFakeHarness({ verdicts: { '3': ['REWORK', 'APPROVED'] }, findings: { '3': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'No-summary rework', harness });
  assert.equal(result.status, 'done');
  const summary = ws.state.show('rework-nosummary');
  assert.equal(summary.findings.length, 1, 'REWORK finding without summary is not dropped');
  assert.equal(summary.findings[0].stage, 3);
  assert.equal(summary.findings[0].finding_id, 'F-2');
  assert.match(summary.findings[0].summary, /rollback/i);
  assert.equal(summary.findings[0].disposition, 'fixed');
});

test('room messages: members talk in-run and the runner relays them to later prompts and tools', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'room-run');
  const harness = createFakeHarness({
    roomMessages: [
      { when: { stage: 4, watch: true }, from: 'watcher', to: 'builder', intent: 'alert', text: 'ALERT: scope creep in extra.ts' },
      { when: { stage: 4, watch: false }, from: 'builder', to: 'watcher', intent: 'inform', text: 'Builder note: moving to tests' },
    ],
  });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Room run', harness });
  assert.equal(result.status, 'done');
  assert.match(await ws.read('stage-4.prompt.md'), /Room messages/);
  assert.match(await ws.read('stage-4.watch.prompt.md'), /Room messages/);
  assert.match(await ws.read('stage-5.prompt.md'), /ALERT: scope creep in extra\.ts/);
  assert.match(await ws.read('stage-7.prompt.md'), /ALERT: scope creep in extra\.ts/);
  const roomFile = path.join(ws.runDir, 'messages', 'room.ndjson');
  assert.ok(existsSync(roomFile), 'room.ndjson written');
  const lines = (await fs.readFile(roomFile, 'utf8')).trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.deepEqual(lines.map((m) => m.id), lines.map((_, i) => i + 1));
  assert.ok(lines.some((m) => m.from === 'watcher' && m.to === 'builder' && m.intent === 'alert'));
  assert.ok(lines.some((m) => m.from === 'runner' && /stage 4/.test(m.text)));
  const tool = path.join(PLUGIN_ROOT, 'runner', 'message.mjs');
  const listOut = JSON.parse(execFileSync(process.execPath, [tool, 'list', '--run-dir', ws.runDir, '--json'], { encoding: 'utf8' }));
  assert.equal(listOut.length, lines.length);
  const inbox = JSON.parse(execFileSync(process.execPath, [tool, 'inbox', '--run-dir', ws.runDir, '--to', 'builder', '--json'], { encoding: 'utf8' }));
  assert.ok(inbox.some((m) => m.from === 'watcher' && m.intent === 'alert'));
  const evaluatorInbox = JSON.parse(execFileSync(process.execPath, [tool, 'inbox', '--run-dir', ws.runDir, '--to', 'evaluator', '--json'], { encoding: 'utf8' }));
  assert.ok(!evaluatorInbox.some((m) => m.from === 'watcher'), 'direct builder message is not in the evaluator inbox');
  execFileSync(process.execPath, [tool, 'send', '--run-dir', ws.runDir, '--from', 'evaluator', '--to', 'builder', '--intent', 'request', '--text', 'Please clarify the test count'], { encoding: 'utf8' });
  const after = JSON.parse(execFileSync(process.execPath, [tool, 'inbox', '--run-dir', ws.runDir, '--to', 'builder', '--json'], { encoding: 'utf8' }));
  assert.ok(after.some((m) => m.from === 'evaluator' && m.to === 'builder' && m.intent === 'request' && m.text === 'Please clarify the test count'));
});

test('implementation repair loops are capped at 5 repair cycles', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'repair-cap');
  const harness = createFakeHarness({ verdicts: { '5': ['FINDINGS'] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Repair cap', harness });
  assert.equal(result.status, 'stopped');
  assert.equal(result.run.repair_attempt, 6);
  assert.equal(result.run.stage, 5);
  assert.equal(result.run.attempt, 1, 'plan-rework attempt counter stays separate');
  const stopped = (await ws.readLog()).find((e) => e.type === 'stopped');
  assert.match(stopped.message, /repair limit reached \(repair 6, cap 5\)/);
});

test('watch and blind telemetry rows and artifact hashes are stored in runs.db', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'telemetry-run');
  const harness = createFakeHarness({ verdicts: { '5': ['FINDINGS', 'PASS'] }, findings: { '5': [{ id: 'F-2', severity: 'medium', requirement: 'R-01', summary: 'Missing test' }] }, watch: { '4': ['W-01'] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Telemetry', harness });
  assert.equal(result.status, 'done');
  const summary = ws.state.show('telemetry-run');
  assert.equal(summary.run.repair_attempt, 1);
  assert.equal(summary.watchReports.length, 2, 'stage 4 watch + stage 6 watch');
  assert.ok(summary.watchReports.every((w) => typeof w.artifact_sha256 === 'string' && /^[0-9a-f]{64}$/.test(w.artifact_sha256)));
  assert.ok(summary.watchEvents.some((e) => e.w_id === 'W-01' && e.watch_stage === 4));
  assert.equal(summary.blindReviews.length, 1);
  assert.equal(summary.blindReviews[0].assessment, 'Solid');
  assert.equal(summary.blindReviews[0].triggered_by, 'iffy');
  assert.equal(summary.blindReviews[0].blocking, 0);
  assert.ok(/^[0-9a-f]{64}$/.test(summary.blindReviews[0].artifact_sha256));
  assert.ok(summary.events.some((e) => typeof e.artifact_sha256 === 'string' && /^[0-9a-f]{64}$/.test(e.artifact_sha256)), 'stage events carry artifact sha256');
});

test('legacy runs.db without the new columns migrates to the current schema version', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'il-migrate-'));
  t.after(async () => { try { await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} });
  const dbFile = path.join(dir, 'legacy.db');
  const legacy = new DatabaseSync(dbFile);
  legacy.exec(`CREATE TABLE runs (id TEXT PRIMARY KEY, title TEXT NOT NULL, task_ref TEXT, stage INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'active', attempt INTEGER NOT NULL DEFAULT 1, plan_hash TEXT, approved_by TEXT, approved_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE stage_events (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL, stage INTEGER NOT NULL, action TEXT NOT NULL, verdict TEXT, note TEXT, artifact TEXT, attempt INTEGER, created_at TEXT NOT NULL);
    PRAGMA user_version = 1;`);
  legacy.prepare("INSERT INTO runs (id, title, stage, status, attempt, created_at, updated_at) VALUES ('old', 'Old', 4, 'active', 1, '2026-01-01', '2026-01-01')").run();
  legacy.close();
  const db = openPipelineDb(dbFile);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
  const cols = new Set(db.prepare('PRAGMA table_info(runs)').all().map((r) => r.name));
  assert.ok(cols.has('repair_attempt') && cols.has('session_mode'));
  const eventCols = new Set(db.prepare('PRAGMA table_info(stage_events)').all().map((r) => r.name));
  assert.ok(eventCols.has('artifact_sha256'));
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('watch_reports','watch_events','blind_reviews')").all().length === 3);
  assert.equal(db.prepare("SELECT repair_attempt FROM runs WHERE id = 'old'").get().repair_attempt, 0);
  db.close();
});

test('stage 7 PASS is rejected when its own verification evidence contradicts it', async (t) => {
  const ws = await makeWorkspace(t, 'verify-reconcile');
  const paths = createRunPaths(ws.runsRoot, 'verify-reconcile');
  await paths.ensure();
  await fs.writeFile(paths.artifact(1), buildStubArtifact({ stage: 1, runId: 'verify-reconcile', verdict: 'DONE', requirementIds: ['R-01'] }), 'utf8');
  await fs.writeFile(paths.artifact(2), buildStubArtifact({ stage: 2, runId: 'verify-reconcile', verdict: 'DONE', runDir: paths.dir }), 'utf8');
  const planHash = createHash('sha256').update(await fs.readFile(paths.artifact(2))).digest('hex');
  const base = JSON.parse(buildStubArtifact({ stage: 7, runId: 'verify-reconcile', verdict: 'PASS', runDir: paths.dir }));
  base.verdict = 'PASS';
  base.approvedPlanHash = planHash;
  const write = async (overrides) => {
    await fs.writeFile(paths.artifact(7), JSON.stringify({ ...base, ...overrides }, null, 2), 'utf8');
  };
  await write({});
  assert.deepEqual(validateArtifacts({ stage: 7, verdict: 'PASS', paths }).errors, []);
  await write({
    requirementVerification: [{ requirement: 'R-01', claim: 'x', check: 'node --test', observed: '3/4 passed; exit 1', status: 'failed' }],
    testEvidence: [{ suite: 'Tests', command: 'node --test', result: '3/4 passed; exit 1; failed: 1' }],
    acceptanceChecklist: [{ id: 'R-01', check: 'x', evidence: '3/4 passed', passed: false }],
    watchIrregularities: [{ id: 'W-01', disposition: 'open', evidence: 'unresolved' }],
    notVerified: ['mandatory check not run'],
    finalCounts: { passed: 3, failed: 1, skipped: 0, unverified: 0 },
  });
  const bad = validateArtifacts({ stage: 7, verdict: 'PASS', paths });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => /PASS contradicts requirement verification: R-01 is failed/.test(e)), bad.errors.join('\n'));
  assert.ok(bad.errors.some((e) => /only 3\/4 passed/.test(e)));
  assert.ok(bad.errors.some((e) => /nonzero exit code 1/.test(e)));
  assert.ok(bad.errors.some((e) => /PASS contradicts finalCounts.failed = 1/.test(e)));
  assert.ok(bad.errors.some((e) => /acceptance checklist: R-01 is not passed/.test(e)));
  assert.ok(bad.errors.some((e) => /PASS contradicts open watch irregularity W-01/.test(e)));
  assert.ok(bad.errors.some((e) => /PASS requires notVerified to be empty/.test(e)));
  await write({ testEvidence: [{ suite: 'Tests', command: 'node --test', result: 'not run' }] });
  const notRun = validateArtifacts({ stage: 7, verdict: 'PASS', paths });
  assert.equal(notRun.ok, false);
  assert.ok(notRun.errors.some((e) => /has no exact counts or exit code|no executed result/.test(e)));
});

test('runner rejects a false stage 7 PASS through the guardrail repair path', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'verify-false-pass');
  const harness = createFakeHarness({
    artifactOverrides: {
      '7': {
        requirementVerification: [{ requirement: 'R-01', claim: 'x', check: 'node --test', observed: '3/4 passed; exit 1', status: 'failed' }],
        testEvidence: [{ suite: 'Tests', command: 'node --test', result: '3/4 passed; exit 1; failed: 1' }],
        finalCounts: { passed: 3, failed: 1, skipped: 0, unverified: 0 },
      },
    },
  });
  const result = await runPipeline({ ...ws.baseArgs, title: 'False PASS', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 7);
  const rejected = (await ws.readLog()).filter((e) => e.type === 'invalid_artifact');
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].message, /PASS contradicts|only 3\/4 passed|finalCounts\.failed/);
  assert.equal(ws.state.show('verify-false-pass').run.status, 'active');
});

test('a plan changed after approval returns the run to stage 3 before the builder runs', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'plan-drift');
  const base = createFakeHarness({});
  let pause = true;
  const pausing = {
    calls: base.calls,
    async dispatch(ctx) {
      if (ctx.stage === 4 && !ctx.watch && pause) { pause = false; throw new Error('paused after plan approval'); }
      return base.dispatch(ctx);
    },
  };
  await assert.rejects(() => runPipeline({ ...ws.baseArgs, title: 'Plan drift', harness: pausing }), /paused after plan approval/);
  const approvedRun = ws.state.show('plan-drift');
  assert.equal(approvedRun.run.stage, 4);
  assert.equal(approvedRun.run.status, 'active');
  const oldHash = approvedRun.run.plan_hash;
  assert.ok(/^[0-9a-f]{64}$/.test(oldHash));
  // Tamper with the approved plan between approval and implementation/resume.
  await fs.appendFile(pathsFor(ws).artifact(2), '\n{"tampered":true}\n', 'utf8');
  const harness = createFakeHarness({});
  const result = await runPipeline({ ...ws.baseArgs, title: 'Plan drift', harness });
  assert.equal(result.status, 'done');
  const resumedStages = builderCalls(harness);
  assert.equal(resumedStages[0], 3, 'after drift the first worker is the stage-3 evaluator, not the builder');
  const log = await ws.readLog();
  assert.ok(log.some((e) => e.type === 'plan_drift'));
  const summary = ws.state.show('plan-drift');
  const approves = summary.events.filter((e) => e.action === 'approve' && e.stage === 3);
  assert.equal(approves.length, 2, 'the new plan got a fresh approval');
  assert.notEqual(summary.run.plan_hash, oldHash);
  const newHash = createHash('sha256').update(await fs.readFile(pathsFor(ws).artifact(2))).digest('hex');
  assert.equal(summary.run.plan_hash, newHash);
  const handoff = await ws.readJson('approved-plan-handoff.json');
  assert.equal(handoff.planHash, newHash);
});

test('a lost approved-plan handoff is recreated from stored approval evidence on resume', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'handoff-lost');
  const base = createFakeHarness({});
  let pause = true;
  const pausing = {
    calls: base.calls,
    async dispatch(ctx) {
      if (ctx.stage === 4 && !ctx.watch && pause) { pause = false; throw new Error('paused after plan approval'); }
      return base.dispatch(ctx);
    },
  };
  await assert.rejects(() => runPipeline({ ...ws.baseArgs, title: 'Lost handoff', harness: pausing }), /paused after plan approval/);
  const approvedRun = ws.state.show('handoff-lost');
  assert.equal(approvedRun.run.stage, 4);
  await fs.rm(pathsFor(ws).planHandoff, { force: true });
  assert.equal(await ws.exists('approved-plan-handoff.json'), false);
  const harness = createFakeHarness({});
  const result = await runPipeline({ ...ws.baseArgs, title: 'Lost handoff', harness });
  assert.equal(result.status, 'done');
  assert.equal((await ws.readLog()).some((e) => e.type === 'plan_handoff_recreated'), true);
  const handoff = await ws.readJson('approved-plan-handoff.json');
  assert.equal(handoff.planHash, approvedRun.run.plan_hash);
  assert.equal(handoff.runId, 'handoff-lost');
});

test('runner writes a living timeline journal (timeline.json, timeline.html, JOURNAL.md) with per-stage durations', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'journal-run');
  const harness = createFakeHarness({});
  const result = await runPipeline({ ...ws.baseArgs, title: 'Journal run', harness });
  assert.equal(result.status, 'done');
  // The fake harness resolves in milliseconds, so writeRunDocs refreshes on every event;
  // force one final refresh to be sure all three files exist for the finished run.
  const timeline = writeRunDocs('journal-run', { runsRoot: ws.runsRoot });
  assert.equal(timeline.status, 'done');
  // A clean run visits 1,2,3,4,5,7 — stage 6 only runs on findings — and the
  // watchtower sidecar is dispatched alongside stage 4 only.
  assert.equal(timeline.segments.length, 6);
  assert.deepEqual(timeline.segments.map((s) => s.stage), [1, 2, 3, 4, 5, 7]);
  for (const seg of timeline.segments) {
    assert.ok(seg.start && seg.end, `stage ${seg.stage} has start and end`);
    assert.ok(seg.durationMs >= 0, `stage ${seg.stage} has a duration`);
  }
  assert.equal(timeline.sidecars.filter((s) => s.kind === 'watchtower').length, 1, 'watchtower sidecar alongside stage 4');
  assert.ok(timeline.events.some((e) => e.type === 'stage_enter'), 'stage_enter events record dispatch starts');
  assert.ok(timeline.totals.wallMs >= timeline.totals.stageMs - 50, 'wall time covers stage time');
  const journal = await ws.read('JOURNAL.md');
  assert.match(journal, /## Stages/);
  assert.match(journal, /## Sidecars/);
  assert.match(journal, /## Event log/);
  const html = await ws.read('timeline.html');
  assert.match(html, /Implementation Loop — journal-run/);
  assert.match(html, /setInterval\(tick, 1000\)/);
  assert.match(html, /<h2>Event log<\/h2>/);
  const onDisk = await ws.readJson('timeline.json');
  assert.equal(onDisk.runId, 'journal-run');
  assert.match(renderTimelineMarkdown(timeline), /\| 7 \| Verification \|/);
  assert.equal(formatDuration(0), '0s');
});

test('timeline stage_enter start supersedes the transition timestamp and resume-safe regeneration is stable', () => {
  // buildTimeline is pure over notifications.log; exercise it on a temp dir.
  const dir = path.join(os.tmpdir(), `timeline-fixture-${Date.now()}`);
  const runDir = path.join(dir, 'r1');
  fsSync.mkdirSync(runDir, { recursive: true });
  const lines = [
    { at: '2026-01-01T00:00:00.000Z', type: 'run_created', runId: 'r1', stage: 1, message: 'Run r1 created at stage 1 (x)' },
    { at: '2026-01-01T00:00:05.000Z', type: 'stage_enter', runId: 'r1', stage: 1, message: 'stage 1 dispatch started (x, role builder, attempt 1)' },
    { at: '2026-01-01T00:01:05.000Z', type: 'stage_transition', runId: 'r1', stage: 1, message: 'stage 1 DONE → stage 2 (active, attempt 1)' },
    { at: '2026-01-01T00:01:07.000Z', type: 'stage_enter', runId: 'r1', stage: 2, message: 'stage 2 dispatch started (p, role builder, attempt 1)' },
    { at: '2026-01-01T00:02:07.000Z', type: 'stage_transition', runId: 'r1', stage: 2, message: 'stage 2 DONE → stage 3 (done, attempt 1)' },
    { at: '2026-01-01T00:02:09.000Z', type: 'done', runId: 'r1', stage: 3, message: 'Run r1 done — stage 7 PASS.' },
  ];
  fsSync.writeFileSync(path.join(runDir, 'notifications.log'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
  const timeline = buildTimeline('r1', { runsRoot: dir, now: Date.parse('2026-01-01T01:00:00.000Z') });
  assert.equal(timeline.status, 'done');
  assert.equal(timeline.segments.length, 2);
  assert.equal(Date.parse(timeline.segments[0].start), Date.parse('2026-01-01T00:00:05.000Z'), 'stage 1 starts at stage_enter');
  assert.equal(timeline.segments[0].durationMs, 60_000);
  assert.equal(Date.parse(timeline.segments[1].start), Date.parse('2026-01-01T00:01:07.000Z'), 'stage 2 starts at stage_enter');
  assert.equal(timeline.segments[1].durationMs, 60_000);
  assert.equal(timeline.totals.wallMs, 122_000, 'wall runs from first stage start to the first terminal transition, not the later done notice');
  assert.equal(timeline.events.length, 6);
  fsSync.rmSync(dir, { recursive: true, force: true });
});

test('two builder plan trials: a second stage-3 REWORK sends the plan to the evaluator finalization pass (attempt 3, APPROVED only)', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'finalize-run');
  const finding = { id: 'F-01', severity: 'high', requirement: 'R-01', summary: 'Plan misses the rollback path' };
  const harness = createFakeHarness({ verdicts: { '3': ['REWORK', 'REWORK', 'APPROVED'] }, findings: { '3': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Finalization pass run', harness });
  assert.equal(result.status, 'done');
  // Stage 3 runs at attempts 1 and 2 (builder revisions); after the second
  // REWORK the plan goes back to the evaluator at attempt 3, not to stage 2.
  assert.deepEqual(builderCalls(harness), [1, 2, 3, 2, 3, 3, 4, 5, 7]);
  const stageThreeCalls = harness.calls.filter((c) => c.stage === 3 && !c.watch);
  assert.deepEqual(stageThreeCalls.map((c) => c.attempt), [1, 2, 3]);
  const log = await ws.readLog();
  const messages = log.map((e) => e.message || '');
  assert.ok(messages.some((m) => /stage 3 REWORK → stage 2 \(active, attempt 2\)/.test(m)));
  assert.ok(messages.some((m) => /stage 3 REWORK → stage 3 \(active, attempt 3\)/.test(m)), 'second REWORK routes to the stage-3 finalization pass');
  assert.ok(messages.some((m) => /finalization pass: evaluator finalizes the plan/.test(m)));
  const summary = ws.state.show('finalize-run');
  assert.ok(summary.events.some((e) => e.action === 'finalize' && e.stage === 3), 'finalize event recorded');
  const approve = summary.events.find((e) => e.action === 'approve' && String(e.verdict || '').toUpperCase() === 'APPROVED');
  assert.match(String(approve.note), /finalization pass: plan finalized and approved by the evaluator/);
  assert.equal(summary.findings.every((f) => f.disposition === 'fixed'), true, 'plan findings closed on finalization approval');
  const prompt = await ws.read('stage-3.prompt.md');
  assert.match(prompt, /Finalization pass — you finalize the plan itself/);
  assert.match(prompt, /REWORK is not available on this pass/);
  assert.match(prompt, /Allowed verdicts for this stage: `APPROVED`/);
  const handoff = await ws.readJson('approved-plan-handoff.json');
  assert.equal(handoff.finalizedBy, 'evaluator');
  assert.equal(handoff.builderCheck, 'pending');
  assert.equal(handoff.planAttempt, 3);
  assert.match(await ws.read('stage-4.prompt.md'), /Finalized plan check \(builder\)/);
});

test('REWORK on the finalization pass is rejected by the runner and auto-repairs to APPROVED', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'finalize-retry');
  const finding = { id: 'F-01', severity: 'high', requirement: 'R-01', summary: 'Plan misses the rollback path' };
  const harness = createFakeHarness({ verdicts: { '3': ['REWORK', 'REWORK', 'REWORK', 'APPROVED'] }, findings: { '3': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Finalization retry run', harness });
  assert.equal(result.status, 'done');
  const stageThreeCalls = harness.calls.filter((c) => c.stage === 3 && !c.watch);
  assert.deepEqual(stageThreeCalls.map((c) => c.attempt), [1, 2, 3, 3], 'attempt 3 REWORK was rejected and the same attempt re-dispatched');
  const log = await ws.readLog();
  const invalid = log.filter((e) => e.type === 'invalid_verdict');
  assert.equal(invalid.length, 1);
  assert.match(invalid[0].message, /finalization pass/i);
  assert.match(invalid[0].message, /Finalize the plan yourself/);
  const prompt = await ws.read('stage-3.prompt.md');
  assert.match(prompt, /Previous attempt rejected — auto-repair/);
  assert.match(prompt, /finalization pass/);
});

test('the finalization pass cannot loop: it fails the stage when REWORK keeps coming back, and pipeline.mjs refuses REWORK there', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'finalize-fail');
  const finding = { id: 'F-01', severity: 'high', requirement: 'R-01', summary: 'Plan misses the rollback path' };
  const harness = createFakeHarness({ verdicts: { '3': ['REWORK', 'REWORK', 'REWORK'] }, findings: { '3': [finding] } });
  const result = await runPipeline({ ...ws.baseArgs, title: 'Finalization failure run', harness, workerRetries: 0 });
  assert.equal(result.status, 'worker_failed');
  assert.equal(result.stage, 3);
  assert.equal(harness.calls.filter((c) => c.stage === 3 && !c.watch).length, 3, 'stage 3 ran attempts 1, 2 and the finalization pass only');
  const state = ws.state.show('finalize-fail');
  assert.equal(state.run.stage, 3);
  assert.equal(state.run.status, 'active');
  assert.equal(state.run.attempt, 3);
  assert.throws(() => ws.state.verdict('finalize-fail', 'REWORK', { note: 'still not good' }), /finalization pass/);
});

test('the evaluator can finalize 02-plan.json itself on the finalization pass; the approval binds to the finalized hash', { timeout: 120_000 }, async (t) => {
  const ws = await makeWorkspace(t, 'finalize-edit');
  const planFile = path.join(ws.runsRoot, 'finalize-edit', '02-plan.json');
  const finding = { id: 'F-01', severity: 'high', requirement: 'R-01', summary: 'Plan misses the rollback path' };
  const base = createFakeHarness({ verdicts: { '3': ['REWORK', 'REWORK', 'APPROVED'] }, findings: { '3': [finding] } });
  let editedHash = null;
  const harness = {
    calls: base.calls,
    async dispatch(ctx) {
      if (ctx.stage === 3 && !ctx.watch && ctx.attempt === 3) {
        const plan = JSON.parse(await fs.readFile(planFile, 'utf8'));
        plan.design.overview = `${plan.design.overview} (finalized by the evaluator: rollback path added)`;
        await fs.writeFile(planFile, JSON.stringify(plan, null, 2) + '\n', 'utf8');
        editedHash = createHash('sha256').update(await fs.readFile(planFile)).digest('hex');
      }
      return base.dispatch(ctx);
    },
  };
  const result = await runPipeline({ ...ws.baseArgs, title: 'Evaluator finalizes plan', harness });
  assert.equal(result.status, 'done');
  assert.ok(editedHash, 'evaluator edited the plan on the finalization pass');
  const summary = ws.state.show('finalize-edit');
  assert.equal(summary.run.plan_hash, editedHash, 'approval binds to the finalized plan hash');
  const handoff = await ws.readJson('approved-plan-handoff.json');
  assert.equal(handoff.planHash, editedHash);
  assert.equal(handoff.finalizedBy, 'evaluator');
  assert.ok(handoff.note.includes('evaluator finalized this plan itself'));
  assert.equal((await ws.readLog()).some((e) => e.type === 'invalid_artifact'), false, 'finalized plan passed the contract-2 re-validation');
});

test('launcher families: Hermes query-file captures session_id and resumes; stdin-print (Claude Code/Pax) uses --session-id/--resume with the prompt on stdin', { timeout: 60_000 }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'impl-loop-launcher-'));
  const runDir = path.join(dir, 'run');
  await fs.mkdir(runDir, { recursive: true });
  const argsLog = path.join(dir, 'args.ndjson');
  const script = path.join(dir, 'probe.mjs');
  const cmd = path.join(dir, 'probe.cmd');
  await fs.writeFile(script, `
import fs from 'node:fs';
const args = process.argv.slice(2);
let stdin = '';
process.stdin.on('data', (c) => { stdin += c; });
process.stdin.on('end', () => {
  fs.appendFileSync(${JSON.stringify(argsLog)}, JSON.stringify({ args, stdin }) + '\\n');
  fs.writeFileSync(process.env.PIPELINE_ARTIFACT_FILE, '{}');
  if (args.includes('--query-file')) process.stdout.write('session_id: local-test-abc123\\n');
  process.stdout.write('ok\\n');
});
`, 'utf8');
  await fs.writeFile(cmd, '@echo off\r\nnode "%~dp0probe.mjs" %*\r\n', 'utf8');
  const promptPath = path.join(dir, 'prompt.md');
  await fs.writeFile(promptPath, 'PROMPT BODY FOR TEST\n', 'utf8');
  const artifactPath = path.join(dir, 'out.json');
  const base = { stage: 4, runId: 'r1', attempt: 1, skill: 'executing-approved-plans', promptPath, artifactPath, runDir, allowedVerdicts: ['DONE'] };
  const readArgs = async () => (await fs.readFile(argsLog, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));

  // Hermes: query-file, captures session_id from output, resumes on the next dispatch.
  const hermes = createLauncherHarness({ launcher: cmd, family: 'query-file', cwd: dir, extraArgs: ['--yolo', '-Q'], sessionKey: 'watcher' });
  await hermes.dispatch(base);
  let sessions = JSON.parse(await fs.readFile(path.join(runDir, 'sessions.json'), 'utf8'));
  assert.equal(sessions.watcher.id, 'local-test-abc123');
  assert.equal(sessions.watcher.harness, 'captured');
  await hermes.dispatch(base);
  let lines = await readArgs();
  assert.deepEqual(lines[0].args, ['--query-file', promptPath, '--oneshot', '--yolo', '-Q']);
  assert.deepEqual(lines[1].args, ['--resume', 'local-test-abc123', '--query-file', promptPath, '--oneshot', '--yolo', '-Q']);

  // Claude Code / Pax: stdin-print, --session-id on first dispatch, --resume after.
  const stdinH = createLauncherHarness({ launcher: cmd, family: 'stdin-print', cwd: dir, extraArgs: ['--permission-mode', 'bypassPermissions'], sessionKey: 'evaluator' });
  await stdinH.dispatch({ ...base, stage: 5 });
  sessions = JSON.parse(await fs.readFile(path.join(runDir, 'sessions.json'), 'utf8'));
  const evaluatorId = sessions.evaluator.id;
  assert.match(evaluatorId, /^[0-9a-f-]{36}$/);
  await stdinH.dispatch({ ...base, stage: 5 });
  lines = await readArgs();
  assert.deepEqual(lines[2].args, ['--session-id', evaluatorId, '-p', '--permission-mode', 'bypassPermissions']);
  assert.equal(lines[2].stdin, 'PROMPT BODY FOR TEST\n');
  assert.deepEqual(lines[3].args, ['--resume', evaluatorId, '-p', '--permission-mode', 'bypassPermissions']);
  assert.equal(lines[3].stdin, 'PROMPT BODY FOR TEST\n');

  assert.equal(launcherFamily('hdsf', 'query-file'), 'query-file');
  assert.deepEqual(launcherArgs('query-file', 'p.md', ['--yolo']), ['--query-file', 'p.md', '--oneshot', '--yolo']);
  assert.deepEqual(launcherArgs('stdin-print', 'p.md', ['--permission-mode', 'bypassPermissions']), ['-p', '--permission-mode', 'bypassPermissions']);
  await fs.rm(dir, { recursive: true, force: true });
});

function pathsFor(ws) {
  return createRunPaths(ws.runsRoot, path.basename(ws.runDir));
}
