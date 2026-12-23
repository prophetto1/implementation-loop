/**
 * Fake harness for the Implementation Loop runner — deterministic workers for
 * tests and dry-runs. Each builder stage writes ONE stage output JSON conforming
 * to its contract schema (contracts/NN-*.json), including the top-level verdict
 * envelope (stage, runId, skill, verdict, note, findings) and, for the two
 * evaluation stages (3 and 5), the embedded evaluation object. When dispatched
 * for a watcher sidecar pass (watch: true, alongside builder stages 4 and 6) it
 * writes the watch report JSON (04-watch.json / 06-watch.json) instead.
 * A plan object scripts verdicts per stage (arrays are consumed in order, the
 * last entry repeats):
 *   { "3": ["REWORK", "APPROVED"], "5": ["FINDINGS", "PASS"], "7": ["PASS"] }
 *   { "5": ["PLAN_DRIFT", "PASS"] }  returns to stage 3; the fake evaluator amends 02-plan.json
 * Defaults when a stage is not scripted: APPROVED for stage 3, PASS for stages
 * 5 and 7, DONE for the rest. Optional:
 *   invalidAttempts  (e.g. { "3": 1 })   writes one malformed output JSON first.
 *   invalidArtifacts (e.g. { "2": 1 })   writes one schema-incomplete output JSON first,
 *                                         to exercise guardrail rejection + auto-repair.
 *   invalidWatchArtifacts (e.g. { "4": 1 }) writes one broken watch report first.
 *   findings / verdictFindings           findings attached to blocking verdicts.
 *   evaluation / omitEvaluation          override / omit the embedded evaluation object.
 *   watch            (e.g. { "4": ["W-01"], "6": ["W-02"] })  irregularity IDs in a watch report.
 *   requirements     (e.g. ["R-01", "R-02"])   requirement IDs in 01-requirements.json.
 */
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { STAGES, WATCHED_STAGES } from '../run-layout.mjs';
import { appendRoomMessage } from '../room.mjs';

const DEFAULT_FINDING = {
  id: 'F-01',
  severity: 'medium',
  requirement: 'R-01',
  evidence: 'fake worker evidence',
  observed: 'Scripted finding from the fake worker',
  expected: 'contract satisfied',
  requiredChange: 'resolve the finding',
};

function normalizeFinding(finding, fallback = {}) {
  const source = { ...fallback, ...(finding && typeof finding === 'object' ? finding : {}) };
  const id = source.finding_id || source.id || 'F-01';
  const observed = source.observed || source.summary || 'fake observation';
  const requiredChange = source.requiredChange || source.summary || 'resolve the finding';
  const out = {
    id: String(id),
    severity: source.severity || 'medium',
    requirement: source.requirement || 'R-01',
    evidence: source.evidence || 'fake worker evidence',
    observed,
    expected: source.expected || 'contract satisfied',
    requiredChange,
  };
  if (source.summary) out.summary = source.summary;
  return out;
}

function findingRef(finding) {
  if (!finding || typeof finding !== 'object') return '';
  if (typeof finding.finding_id === 'string' && finding.finding_id.trim()) return finding.finding_id.trim();
  if (typeof finding.id === 'string' && finding.id.trim() && !/^\d+$/.test(finding.id.trim())) return finding.id.trim();
  return '';
}

function readRunJson(runDir, name) {
  if (!runDir) return null;
  try {
    return JSON.parse(readFileSync(path.join(runDir, name), 'utf8').replace(/^\uFEFF/, ''));
  } catch { return null; }
}

function watchIdsFromRun(runDir) {
  const ids = new Set();
  for (const watchStage of Object.keys(WATCHED_STAGES).map(Number)) {
    const report = readRunJson(runDir, WATCHED_STAGES[watchStage]?.output || '');
    if (!report || !Array.isArray(report.irregularities)) continue;
    for (const row of report.irregularities) if (row && typeof row.id === 'string') ids.add(row.id);
  }
  return [...ids].sort();
}

function requirementIdsFromRun(runDir) {
  const req = readRunJson(runDir, STAGES[1].output);
  if (!req || !Array.isArray(req.functionalRequirements)) return [];
  return [...new Set(req.functionalRequirements.map((row) => row && row.id).filter(Boolean))];
}

function planHashFromRun(runDir) {
  if (!runDir) return null;
  try {
    return createHash('sha256').update(readFileSync(path.join(runDir, STAGES[2].output))).digest('hex');
  } catch { return null; }
}

function countEvaluation(coverage, findings) {
  return {
    requirements: coverage.length,
    covered: coverage.filter((row) => row && row.status === 'covered').length,
    missing: coverage.filter((row) => row && row.status === 'missing').length,
    critical: findings.filter((f) => f && f.severity === 'critical').length,
    high: findings.filter((f) => f && f.severity === 'high').length,
    medium: findings.filter((f) => f && f.severity === 'medium').length,
    low: findings.filter((f) => f && f.severity === 'low').length,
  };
}

/** Watch report JSON for the watcher sidecar alongside builder stages 4 / 6. */
export function buildWatchArtifact({ watchStage, runId = 'run', runDir = null, watchIds = [] }) {
  const stageNo = Number(watchStage);
  const meta = WATCHED_STAGES[stageNo];
  const builderArtifact = stageNo === 4 ? STAGES[4].output : STAGES[6].output;
  const ids = [...watchIds];
  const report = {
    runId,
    watchStage: stageNo,
    label: meta?.label || (stageNo === 4 ? 'implementation' : 'remediation'),
    watcher: 'watcher',
    date: '2026-12-22',
    status: 'DONE',
    readOnly: true,
    builderArtifact,
    evidenceInspected: ['git status / diff', 'builder worker log'],
    whatChanged: [{ file: builderArtifact, change: 'modified', inPlan: true, evidence: 'diff' }],
    planProgress: [{ planStep: '4.1', expected: 'artifact written', observedEvidence: `${builderArtifact}:1`, status: 'done' }],
    irregularities: ids.map((id) => ({
      id,
      category: 'drift',
      observation: 'fake observation with evidence',
      evidence: 'diff',
      whyItMatters: 'scope control',
      suggestedCheck: 'check the plan',
    })),
    unverifiedClaims: [],
    handoff: { openIrregularities: ids, independentChecks: [] },
  };
  const planHash = planHashFromRun(runDir);
  if (planHash) report.planHash = planHash;
  return JSON.stringify(report, null, 2) + '\n';
}

/**
 * Build a JSON stage output that satisfies the stage contract schema, checks
 * and verdict rules. Returns the pretty-printed JSON string.
 */
export function buildStubArtifact({
  stage, runId = 'run', attempt = 1, verdict = '', runDir = null,
  openFindings = [], allFindings = [], requirementIds = [], watchIds = [], findings = null,
}) {
  const stageNo = Number(stage);
  const meta = STAGES[stageNo];
  const v = String(verdict || (stageNo === 3 ? 'APPROVED' : stageNo === 5 || stageNo === 7 ? 'PASS' : 'DONE')).toUpperCase();
  let reqIds = [...requirementIds];
  if (!reqIds.length && stageNo > 1 && runDir) reqIds = requirementIdsFromRun(runDir);
  if (!reqIds.length) reqIds = ['R-01'];
  const openRefs = [...new Set((openFindings || []).map(findingRef).filter(Boolean))];
  const allRefs = [...new Set((allFindings || []).map(findingRef).filter(Boolean))];
  const wIds = watchIds.length ? watchIds : (runDir ? watchIdsFromRun(runDir) : []);
  const planHash = planHashFromRun(runDir) || '0'.repeat(64);
  const normalizedFindings = Array.isArray(findings)
    ? findings.map((f) => normalizeFinding(f))
    : (['REWORK', 'FINDINGS', 'FAIL', 'PLAN_DRIFT'].includes(v) ? [normalizeFinding(DEFAULT_FINDING, { observed: `${v} finding for stage ${stageNo} (fake worker)` })] : []);

  const base = {
    stage: stageNo,
    runId,
    skill: meta ? meta.skill : `stage-${stageNo}`,
    verdict: v,
    note: `Fake worker stage ${stageNo}: ${v}`,
    findings: normalizedFindings,
  };

  let payload;
  if (stageNo === 1) {
    payload = {
      revision: Math.max(1, Number(attempt) || 1),
      date: '2026-12-22',
      sourcesMined: 1,
      intent: {
        problem: 'The fake worker produces contract-shaped JSON outputs for the pipeline dry run.',
        whyNow: 'Exercise every stage and guardrail.',
        intendedUse: 'Deterministic runner tests.',
      },
      outcomes: [{ id: 'O-01', outcome: 'Every stage output JSON passes the runner guardrails.' }],
      scope: {
        inScope: ['the fake run workspace'],
        nonGoals: [{ id: 'N-01', nonGoal: 'no production code is changed', source: 'fake worker' }],
        deferred: [],
      },
      actors: ['owner', 'builder', 'watcher', 'evaluator', 'verifier'],
      entities: ['Run state lives in runs.db.'],
      functionalRequirements: reqIds.map((id) => ({
        id,
        requirement: `Fake requirement ${id}: the stage outputs follow the contract.`,
        priority: 'Must',
        source: 'fake worker',
      })),
      constraints: [{ id: 'C-01', constraint: 'deterministic, no network', source: 'fake worker' }],
      decisions: [{ id: 'D-01', decision: 'Follow the stage contracts.', source: 'fake worker', date: '2026-12-22' }],
      preferences: [{ id: 'P-01', preference: 'plain language' }],
      openQuestions: [{ id: 'Q-01', question: 'none', whyItMatters: '-', recommendedDefault: '-', ownerAnswer: 'answered' }],
      assumptions: [{ id: 'A-01', assumption: 'the fake run makes no repo changes', verifyIn: 'dry run' }],
      glossary: [{ term: 'Run', meaning: 'one pipeline execution' }],
      sourceIndex: ['00-run-brief.json (run brief)'],
    };
  } else if (stageNo === 2) {
    payload = {
      revision: Math.max(1, Number(attempt) || 1),
      requirementsRevision: 1,
      intentRestated: 'Deliver the JSON stage outputs required by the pipeline contracts.',
      requirementCoverage: reqIds.map((id) => ({
        requirement: id,
        planSections: '4.1',
        changeSummary: 'contract-shaped JSON outputs',
        verification: '`npm test`',
      })),
      scope: {
        inScope: ['stage output JSON documents'],
        nonGoalsRespected: ['N-01'],
        lockedDecisionsApplied: ['D-01'],
        openQuestionsResolved: ['Q-01'],
      },
      design: {
        overview: 'Write one JSON output per stage following the contract schema.',
        filesTouched: [{ path: 'runs/<run-id>/' + (meta?.output || '02-plan.json'), change: 'stage output JSON' }],
      },
      verificationPlan: [
        { check: 'Runner tests', command: 'npm test', expectedResult: 'exact pass/total' },
        { check: 'Build', command: 'npm run build', expectedResult: 'exit 0' },
      ],
      risks: [{ risk: 'stale artifacts', mitigation: 'the runner rejects guardrail failures' }],
      rollback: 'delete the run folder',
      priorFindings: openRefs.map((ref) => ({
        finding: ref,
        disposition: 'addressed',
        where: '4.1',
        evidence: 'fake revision evidence',
      })),
      leftOpen: [],
    };
  } else if (stageNo === 3 || stageNo === 5) {
    const coverage = reqIds.map((id) => ({ requirement: id, status: 'covered', evidence: 'fake worker coverage' }));
    const priorFindings = openRefs.map((ref) => ({ id: ref, disposition: 'addressed', evidence: 'fake prior-finding evidence' }));
    const watchIrregularities = stageNo === 5
      ? wIds.map((id) => ({ id, disposition: 'resolved', evidence: 'fake watch evidence' }))
      : [];
    const evaluation = {
      evaluator: { role: stageNo === 3 ? 'plan-evaluator-approver' : 'implementation-evaluator' },
      verdict: v,
      planHash,
      coverage,
      priorFindings,
      watchIrregularities,
      counts: countEvaluation(coverage, normalizedFindings),
    };
    payload = {
      date: '2026-12-22',
      inputsReviewed: stageNo === 3
        ? ['01-requirements.json', '02-plan.json']
        : ['01-requirements.json', '02-plan.json', '04-implementation.json', '04-watch.json', '06-findings.json', '06-watch.json'],
      ruleApplied: 'fake worker evaluation — every requirement row covered and no blocking findings',
      checksPerformed: [
        { check: 'Every requirement has a coverage row', passed: true },
        { check: 'No blocking findings open', passed: true },
      ],
      observations: [],
      evaluation,
    };
    if (stageNo === 3 && v === 'APPROVED') {
      payload.approval = { planHash, approvedBy: 'plan-approver', scope: 'none' };
    }
  } else if (stageNo === 4) {
    payload = {
      date: '2026-12-22',
      approvedPlanHash: planHash,
      commit: 'working tree',
      branch: 'fake',
      summary: `Fake worker recorded the implementation report for ${runId}.`,
      filesChanged: [{ file: 'runs/<run-id>/' + (meta?.output || '04-implementation.json'), change: 'added', planSection: '4.1' }],
      requirementEvidence: reqIds.map((id) => ({
        requirement: id,
        change: 'stage output JSON written',
        evidence: 'fake worker evidence',
      })),
      verification: [
        { check: 'Tests', command: 'npm test', result: '29/29 passed' },
        { check: 'Typecheck / build', command: 'npm run build', result: 'exit 0' },
      ],
      deviations: [],
      leftOpen: [],
    };
  } else if (stageNo === 6) {
    payload = {
      date: '2026-12-22',
      openFindingsAddressed: openRefs,
      findingDispositions: openRefs.map((ref) => {
        const source = (openFindings || []).find((finding) => findingRef(finding) === ref) || {};
        return {
          finding: ref,
          severity: ['critical', 'high', 'medium', 'low'].includes(source.severity) ? source.severity : 'medium',
          disposition: 'fixed',
          change: 'fake change',
          retestEvidence: '12/12 passed',
        };
      }),
      regressionChecks: [{ check: 'Tests', command: 'npm test', result: '29/29 passed' }],
      remainingIssues: [],
    };
  } else if (stageNo === 7) {
    payload = {
      date: '2026-12-22',
      candidate: 'working tree',
      approvedPlanHash: planHash,
      inputsAudited: [
        '01-requirements.json', '02-plan.json', '03-plan-review.json', '04-implementation.json', '04-watch.json',
        '05-implementation-review.json', '06-findings.json', '06-watch.json',
      ],
      ruleApplied: 'every requirement and planned check has current evidence',
      requirementVerification: reqIds.map((id) => ({
        requirement: id,
        claim: 'stage output verified',
        check: 'npm test',
        observed: '29/29 passed',
        status: v === 'FAIL' ? 'failed' : 'verified',
      })),
      testEvidence: [
        { suite: 'Tests', command: 'npm test', result: '29/29 passed' },
        { suite: 'Build', command: 'npm run build', result: 'exit 0' },
      ],
      acceptanceChecklist: [{ id: reqIds[0], check: 'requirement verified', evidence: '29/29 passed', passed: v !== 'FAIL' }],
      priorFindingsChecked: allRefs.map((ref) => ({ finding: ref, disposition: 'checked with evidence', evidence: 'fake verification evidence' })),
      watchIrregularities: wIds.map((id) => ({ id, disposition: 'resolved', evidence: 'fake verification evidence' })),
      notVerified: [],
      finalCounts: { passed: 29, failed: v === 'FAIL' ? 1 : 0, skipped: 0, unverified: 0 },
    };
  } else if (stageNo === 8) {
    const issueRefs = openRefs.length ? openRefs : ['F-01'];
    payload = {
      date: '2026-12-23',
      title: `Closeout brief for ${runId} (fake Type 2 run)`,
      loopVariant: 'type2',
      endReason: {
        code: 'attempt_budget_exhausted',
        text: 'The bounded Type 2 loop spent its shared attempt budget; the run stopped and this closeout brief was written instead of another loop cycle.',
        attemptsUsed: 2,
        attemptBudget: 2,
        lastStage: 5,
        lastVerdict: 'FINDINGS',
      },
      summary: 'Fake closeout brief summary for the owner: what was delivered, what is still broken, why the loop stopped, and what the owner must decide next. '.repeat(3).trim(),
      attemptHistory: [
        { attempt: 1, stage: 5, event: 'FINDINGS', note: 'fake back edge 1 of 2 spent on a findings repair cycle' },
        { attempt: 2, stage: 5, event: 'FINDINGS', note: 'fake back edge 2 of 2 spent; the next back edge would exceed the budget' },
      ],
      delivered: [
        { item: 'Fake delivered capability', status: 'working', evidence: 'npm test -> 29/29 passed' },
      ],
      openIssues: issueRefs.map((ref) => ({
        id: ref,
        severity: 'medium',
        disposition: 'open',
        title: `Fake open issue ${ref} for the closeout brief`,
        requirement: reqIds[0],
        cause: 'Fake cause explaining why the issue is still open after the bounded loop stopped.',
        evidence: 'fake worker evidence',
        whatWasTried: 'Fake remediation attempt recorded by the fake worker.',
        recommendedFix: 'Fake recommended fix for the owner to decide on.',
        decisionNeeded: 'Fake owner decision: amend the plan or accept the limitation.',
      })),
      whatWentWell: [
        'The fake worker produced contract-shaped brief output for the review.',
        'Every open finding of the fake run is explained in openIssues.',
      ],
      whatWentBadly: [
        'The fake run spent both back edges without reaching a PASS verdict.',
      ],
      lessons: [
        'Fake lesson: keep the attempt budget visible in the closeout brief.',
      ],
      options: [
        { option: 'Amend and rerun', description: 'Amend the plan for the open issue and rerun the bounded loop.', consequences: 'One more bounded run with the same attempt budget.', recommended: true },
      ],
      evidence: [
        { claim: 'The fake brief lists every open finding with evidence', evidence: 'fake worker evidence' },
      ],
      artifacts: [
        { path: 'runs/<run-id>/05-implementation-review.json', label: 'Last implementation review' },
      ],
    };
  } else {
    throw new Error(`unknown stage ${stageNo}`);
  }

  return JSON.stringify({ ...base, ...payload }, null, 2) + '\n';
}

export function createFakeHarness(plan = {}, { silent = true } = {}) {
  const queues = {};
  const nonStageKeys = new Set(['findings', 'verdictFindings', 'invalidAttempts', 'invalidArtifacts', 'invalidWatchArtifacts', 'invalidBlindReview', 'evaluation', 'omitEvaluation', 'watch', 'requirements', 'blindReview', 'roomMessages', 'artifactOverrides']);
  const roomPlan = Array.isArray(plan.roomMessages) ? plan.roomMessages : [];
  const roomFired = new Set();
  const fireRoom = (stage, isWatch, runDir) => {
    roomPlan.forEach((entry, index) => {
      if (roomFired.has(index) || !entry) return;
      const when = entry.when || {};
      if (Number(when.stage) !== Number(stage)) return;
      if (Boolean(when.watch) !== Boolean(isWatch)) return;
      roomFired.add(index);
      try {
        appendRoomMessage(runDir, {
          from: entry.from || 'runner',
          to: entry.to || 'all',
          intent: entry.intent || 'inform',
          text: entry.text || '',
        });
      } catch { /* room is coordination only */ }
    });
  };
  for (const [stage, value] of Object.entries(plan.verdicts || plan)) {
    if (nonStageKeys.has(stage)) continue;
    queues[stage] = Array.isArray(value) ? [...value] : [value];
  }
  const invalidLeft = { ...(plan.invalidAttempts || {}) };
  const brokenArtifactsLeft = { ...(plan.invalidArtifacts || {}) };
  const brokenWatchLeft = { ...(plan.invalidWatchArtifacts || {}) };
  const watchPlan = plan.watch || {};
  const blindPlan = plan.blindReview || {};
  let brokenBlindLeft = Number(plan.invalidBlindReview || 0);
  const requirementIds = Array.isArray(plan.requirements) ? plan.requirements.map(String) : [];
  const omitEvaluation = new Set((plan.omitEvaluation || []).map(String));
  const findingsFor = (stage, verdict) => {
    const forced = plan.verdictFindings?.[stage];
    if (forced) return forced;
    if (!['REWORK', 'FINDINGS', 'FAIL', 'PLAN_DRIFT'].includes(verdict)) return undefined;
    const configured = plan.findings?.[stage];
    if (configured) return configured;
    const fallback = plan.findings?.default ?? null;
    if (fallback) return fallback;
    return [normalizeFinding(DEFAULT_FINDING, { observed: `${verdict} finding for stage ${stage} (fake worker)` })];
  };
  const calls = [];

  return {
    calls,
    async dispatch({ stage, runId, attempt, skill, artifactPath, runDir, findings: openFindings = [], allFindings = [], watch = false, blindReview = false, trigger = [] }) {
      const key = String(stage);
      if (blindReview) {
        calls.push({ blindReview: true, runId, attempt, skill });
        await fs.mkdir(runDir, { recursive: true });
        if (brokenBlindLeft > 0) {
          brokenBlindLeft -= 1;
          await fs.writeFile(artifactPath, JSON.stringify({ runId, audit: 'broken-blind-review' }, null, 2), 'utf8');
          return;
        }
        const doc = {
          runId,
          audit: 'blind-implementation-review',
          triggeredBy: Array.isArray(trigger) && trigger.length ? trigger : ['iffy'],
          date: '2026-12-22',
          assessment: blindPlan.assessment || 'Solid',
          summary: blindPlan.summary || 'Fake blind review: implementation is solid; no material findings.',
          findings: Array.isArray(blindPlan.findings) ? blindPlan.findings : [],
          functionalVerification: blindPlan.functionalVerification || 'Ran the relevant test suite; observed passing results (fake).',
          observations: Array.isArray(blindPlan.observations) ? blindPlan.observations : [],
        };
        await fs.writeFile(artifactPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
        return;
      }
      if (watch) {
        calls.push({ stage, runId, attempt, skill, watch: true });
        await fs.mkdir(runDir, { recursive: true });
        if ((brokenWatchLeft[key] || 0) > 0) {
          brokenWatchLeft[key] -= 1;
          await fs.writeFile(artifactPath, JSON.stringify({ runId, watchStage: stage, status: 'BROKEN', irregularities: [] }, null, 2), 'utf8');
          return;
        }
        await fs.writeFile(artifactPath, buildWatchArtifact({
          watchStage: stage, runId, attempt, runDir,
          watchIds: Array.isArray(watchPlan[key]) ? watchPlan[key] : [],
        }), 'utf8');
        fireRoom(stage, true, runDir);
        return;
      }
      calls.push({ stage, runId, attempt, skill });
      let verdict;
      if (queues[key]?.length) {
        verdict = queues[key].length > 1 ? queues[key].shift() : queues[key][0];
      } else {
        verdict = stage === 3 ? 'APPROVED' : stage === 5 ? 'PASS' : stage === 7 ? 'PASS' : 'DONE';
      }
      const stageOneReqIds = requirementIdsFromRun(runDir);
      const reqIds = requirementIds.length ? requirementIds : (stageOneReqIds.length ? stageOneReqIds : ['R-01']);
      const verdictFindings = findingsFor(stage, verdict);
      await fs.mkdir(runDir, { recursive: true });
      if (stage === 3 && String(verdict).toUpperCase() === 'APPROVED') {
        const priorReview = readRunJson(runDir, '05-implementation-review.json');
        if (priorReview && String(priorReview.verdict || '').toUpperCase() === 'PLAN_DRIFT') {
          const planPath = path.join(runDir, '02-plan.json');
          try {
            const planDoc = JSON.parse((await fs.readFile(planPath, 'utf8')).replace(/^\uFEFF/, ''));
            planDoc.revision = Number(planDoc.revision || 1) + 1;
            planDoc.planDriftAmendment = 'Fake evaluator amended the plan after stage 5 PLAN_DRIFT.';
            await fs.writeFile(planPath, JSON.stringify(planDoc, null, 2) + '\n', 'utf8');
          } catch { /* plan missing; stage 3 guardrails will reject */ }
        }
      }
      if ((brokenArtifactsLeft[key] || 0) > 0) {
        brokenArtifactsLeft[key] -= 1;
        const { skill: stageSkill, ...meta } = STAGES[stage] || {};
        const broken = {
          stage,
          runId,
          skill: stageSkill,
          verdict,
          note: `Stage ${stage} broken artifact (fake worker)`,
          findings: [],
        };
        await fs.writeFile(artifactPath, JSON.stringify(broken, null, 2), 'utf8');
      } else {
        const stub = buildStubArtifact({
          stage, runId, attempt, verdict, runDir,
          openFindings, allFindings,
          requirementIds: stage === 1 ? reqIds : [],
          watchIds: Array.isArray(watchPlan[key]) ? watchPlan[key] : [],
          findings: verdictFindings,
        });
        let output = JSON.parse(stub);
        if ((stage === 3 || stage === 5) && output.evaluation) {
          const override = plan.evaluation?.[stage];
          if (override && typeof override === 'object') {
            output.evaluation = { ...output.evaluation, ...override };
            if (override.counts && typeof override.counts === 'object') {
              output.evaluation.counts = { ...output.evaluation.counts, ...override.counts };
            }
          }
          if (omitEvaluation.has(key)) delete output.evaluation;
        }
        const stageOverride = plan.artifactOverrides?.[key];
        if (stageOverride && typeof stageOverride === 'object') {
          for (const [field, value] of Object.entries(stageOverride)) output[field] = value;
        }
        await fs.writeFile(artifactPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
      }

      if ((invalidLeft[key] || 0) > 0) {
        invalidLeft[key] -= 1;
        await fs.writeFile(artifactPath, JSON.stringify({ stage, runId, verdict: 'NOT_A_VERDICT' }), 'utf8');
      }
      fireRoom(stage, false, runDir);
    },
  };
}
