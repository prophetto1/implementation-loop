/**
 * Implementation Loop runner — verdict validator.
 * Every stage writes ONE output JSON (runs/<run-id>/01-requirements.json …
 * 07-verification.json) carrying the verdict envelope (stage, runId, skill,
 * verdict, note, findings) plus the stage payload from its contract schema.
 * This module checks the envelope semantics and the substantive evaluation
 * rules (from contracts/03-plan-review.json, contracts/05-implementation-review.json,
 * contracts/07-verification.json and verdict.schema.json):
 *   - verdict is one of the stage's allowed verdicts; REWORK/FINDINGS/PLAN_DRIFT need at least one finding;
 *   - a positive verdict (3 APPROVED, 5 PASS, 7 PASS) is rejected when any
 *     critical/high finding is open, coverage has a missing/partial row, or a
 *     prior finding is not_addressed;
 *   - stages 3 and 5 must embed an evaluation object that agrees with the
 *     verdict and carries rule-checked counts.
 * A rejected output is handled like any invalid output: the runner re-dispatches
 * the same stage (up to workerRetries).
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadStageContract, stageNumbers } from './contracts.mjs';

export const BLOCKING_SEVERITIES = ['critical', 'high'];
export const SEVERITIES = ['critical', 'high', 'medium', 'low'];
export const COVERAGE_STATUSES = ['covered', 'partial', 'missing', 'excluded'];

// Stage verdict rules come from the contract JSON files (contracts/NN-*.json).
const STAGE_RULES = Object.fromEntries(stageNumbers().map((stage) => {
  const { contract } = loadStageContract(stage);
  return [stage, {
    allowed: Array.isArray(contract.verdicts) ? contract.verdicts : ['DONE'],
    positive: contract.positiveVerdict || null,
    negative: contract.negativeVerdict || null,
    evaluationPayload: Boolean(contract.evaluationPayload),
    evaluatorRole: contract.evaluatorRole || null,
  }];
}));
export const POSITIVE_VERDICT = Object.fromEntries(Object.entries(STAGE_RULES).filter(([, rule]) => rule.positive).map(([stage, rule]) => [Number(stage), rule.positive]));
const NEGATIVE_HINT = Object.fromEntries(Object.entries(STAGE_RULES).filter(([, rule]) => rule.negative).map(([stage, rule]) => [Number(stage), rule.negative]));
export const EVALUATION_STAGES = new Set(Object.entries(STAGE_RULES).filter(([, rule]) => rule.evaluationPayload).map(([stage]) => Number(stage)));
const PAYLOAD_FINDING_FIELDS = ['id', 'severity', 'requirement', 'evidence', 'observed', 'expected', 'requiredChange'];

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function describeFinding(finding, index) {
  const id = finding && isNonEmptyString(finding.id) ? finding.id : `finding[${index}]`;
  const severity = finding && isNonEmptyString(finding.severity) ? finding.severity : 'unknown';
  return `${id} [${severity}]`;
}

function validateEvaluationPayload(payload, { stage, verdict, findings, errors }) {
  const positive = POSITIVE_VERDICT[stage];
  const hint = NEGATIVE_HINT[stage];
  const expectedRole = STAGE_RULES[stage]?.evaluatorRole;

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    errors.push('evaluation payload (embedded evaluation) is not a JSON object');
    return;
  }
  const evaluator = payload.evaluator;
  if (!evaluator || typeof evaluator !== 'object' || Array.isArray(evaluator)) {
    errors.push('evaluation payload evaluator is missing');
  } else if (evaluator.role !== expectedRole) {
    errors.push(`evaluation payload evaluator.role ${JSON.stringify(evaluator.role)} must be ${JSON.stringify(expectedRole)}`);
  }
  const payloadVerdict = isNonEmptyString(payload.verdict) ? payload.verdict.toUpperCase() : '';
  if (payloadVerdict !== verdict) {
    errors.push(`evaluation payload verdict ${JSON.stringify(payload.verdict)} does not match output verdict ${JSON.stringify(verdict)}`);
  }
  if (isNonEmptyString(payload.planHash) && !/^[a-f0-9]{64}$/.test(payload.planHash)) {
    errors.push(`evaluation payload planHash ${JSON.stringify(payload.planHash)} must be a sha256 hex digest`);
  }

  const coverage = Array.isArray(payload.coverage) ? payload.coverage : null;
  if (!coverage || coverage.length === 0) {
    errors.push('evaluation payload coverage must list at least one requirement');
  } else {
    coverage.forEach((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) { errors.push(`evaluation.coverage[${index}] is not an object`); return; }
      if (!isNonEmptyString(row.requirement)) errors.push(`evaluation.coverage[${index}] needs a requirement id`);
      if (!COVERAGE_STATUSES.includes(row.status)) errors.push(`evaluation.coverage[${index}] status ${JSON.stringify(row.status)} must be one of ${COVERAGE_STATUSES.join(', ')}`);
      if (!isNonEmptyString(row.evidence)) errors.push(`evaluation.coverage[${index}] needs evidence`);
    });
  }

  const priorFindings = payload.priorFindings;
  if (!Array.isArray(priorFindings)) {
    errors.push('evaluation payload priorFindings must be an array');
  } else {
    priorFindings.forEach((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) { errors.push(`evaluation.priorFindings[${index}] is not an object`); return; }
      if (!isNonEmptyString(row.id)) errors.push(`evaluation.priorFindings[${index}] needs an id`);
      if (!['addressed', 'not_addressed'].includes(row.disposition)) {
        errors.push(`evaluation.priorFindings[${index}] disposition ${JSON.stringify(row.disposition)} must be addressed or not_addressed`);
      }
      if (!isNonEmptyString(row.evidence)) errors.push(`evaluation.priorFindings[${index}] needs evidence`);
    });
  }

  if (!Array.isArray(payload.watchIrregularities)) {
    errors.push('evaluation payload watchIrregularities must be an array');
  } else {
    payload.watchIrregularities.forEach((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) { errors.push(`evaluation.watchIrregularities[${index}] is not an object`); return; }
      if (!isNonEmptyString(row.id)) errors.push(`evaluation.watchIrregularities[${index}] needs an id`);
      if (!['resolved', 'open'].includes(row.disposition)) {
        errors.push(`evaluation.watchIrregularities[${index}] disposition ${JSON.stringify(row.disposition)} must be resolved or open`);
      }
      if (!isNonEmptyString(row.evidence)) errors.push(`evaluation.watchIrregularities[${index}] needs evidence`);
    });
  }

  if (Array.isArray(findings)) {
    findings.forEach((finding, index) => {
      if (!finding || typeof finding !== 'object' || Array.isArray(finding)) return;
      for (const field of PAYLOAD_FINDING_FIELDS) {
        if (!isNonEmptyString(finding[field])) errors.push(`finding[${index}] needs ${field}`);
      }
    });
  }

  const counts = payload.counts;
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)) {
    errors.push('evaluation payload counts is missing');
  } else {
    const countFindings = Array.isArray(findings) ? findings : [];
    const expected = {
      requirements: coverage ? coverage.length : 0,
      covered: coverage ? coverage.filter((row) => row && row.status === 'covered').length : 0,
      missing: coverage ? coverage.filter((row) => row && row.status === 'missing').length : 0,
      critical: countFindings.filter((f) => f && f.severity === 'critical').length,
      high: countFindings.filter((f) => f && f.severity === 'high').length,
      medium: countFindings.filter((f) => f && f.severity === 'medium').length,
      low: countFindings.filter((f) => f && f.severity === 'low').length,
    };
    for (const [key, value] of Object.entries(expected)) {
      if (counts[key] !== value) errors.push(`evaluation payload counts.${key}=${JSON.stringify(counts[key])} does not match the payload (${value})`);
    }
  }

  if (verdict === positive) {
    const blockedCoverage = (coverage || []).filter((row) => row && (row.status === 'missing' || row.status === 'partial'));
    if (blockedCoverage.length) {
      errors.push(`${verdict} contradicts coverage: ${blockedCoverage.map((row) => `${row.requirement} is ${row.status}`).join(', ')} — use ${hint}`);
    }
    const unresolved = (Array.isArray(priorFindings) ? priorFindings : []).filter((row) => row && row.disposition === 'not_addressed');
    if (unresolved.length) {
      errors.push(`${verdict} contradicts unresolved prior finding(s): ${unresolved.map((row) => row.id || '?').join(', ')} — use ${hint}`);
    }
  }
}

export function validateStageOutput(raw, { stage, runId, skill, allowed = STAGE_RULES[stage]?.allowed || ['DONE'], finalPlanAttempt = false } = {}) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['stage output is not a JSON object'], verdict: null, findings: [] };
  }
  if (raw.stage !== stage) errors.push(`stage ${JSON.stringify(raw.stage)} does not match current stage ${stage}`);
  if (raw.runId !== runId) errors.push(`runId ${JSON.stringify(raw.runId)} does not match run ${runId}`);
  if (typeof raw.skill !== 'string' || !raw.skill.trim()) errors.push('skill is missing');
  else if (skill && raw.skill !== skill) errors.push(`skill ${JSON.stringify(raw.skill)} does not match ${skill}`);
  const verdict = typeof raw.verdict === 'string' ? raw.verdict.toUpperCase() : '';
  // Finalization pass (stage 3 after both builder plan trials were rejected):
  // the evaluator finalizes the plan itself and must return APPROVED.
  const effectiveAllowed = finalPlanAttempt && Number(stage) === 3 ? ['APPROVED'] : allowed;
  if (!verdict || !effectiveAllowed.includes(verdict)) {
    if (finalPlanAttempt && Number(stage) === 3 && verdict === 'REWORK') {
      errors.push('stage 3 attempt is the evaluator finalization pass: both builder plan trials were rejected, so REWORK is not allowed. Finalize the plan yourself (edit 02-plan.json to resolve the open findings and any partial coverage), then write APPROVED with evaluation.planHash and approval.planHash set to the sha256 of the finalized 02-plan.json and every prior finding dispositioned addressed with evidence.');
    } else {
      errors.push(`verdict ${JSON.stringify(raw.verdict)} is not one of ${effectiveAllowed.join(', ')}`);
    }
  }
  if (typeof raw.note !== 'string' || !raw.note.trim()) errors.push('note is missing');
  if (raw.findings !== undefined && !Array.isArray(raw.findings)) errors.push('findings must be an array');

  const findings = Array.isArray(raw.findings) ? raw.findings : [];
  findings.forEach((finding, index) => {
    if (!finding || typeof finding !== 'object' || Array.isArray(finding)) { errors.push(`finding[${index}] is not an object`); return; }
    if (!isNonEmptyString(finding.severity)) errors.push(`finding[${index}] needs a severity (critical|high|medium|low)`);
    else if (!SEVERITIES.includes(finding.severity)) errors.push(`finding[${index}] severity ${JSON.stringify(finding.severity)} is invalid`);
    const hasDetail = isNonEmptyString(finding.observed) && isNonEmptyString(finding.requiredChange);
    if (!isNonEmptyString(finding.summary) && !hasDetail) errors.push(`finding[${index}] needs observed and requiredChange`);
  });
  if ((verdict === 'REWORK' || verdict === 'FINDINGS' || verdict === 'PLAN_DRIFT') && findings.length === 0) {
    errors.push(`${verdict} requires at least one finding`);
  }

  // Substantive rule: a positive verdict cannot stand over blocking findings.
  const positive = POSITIVE_VERDICT[stage];
  if (verdict && verdict === positive) {
    const blocking = findings.filter((finding) => finding && BLOCKING_SEVERITIES.includes(finding.severity));
    if (blocking.length) {
      errors.push(`${verdict} contradicts blocking finding(s): ${blocking.map((finding) => describeFinding(finding, findings.indexOf(finding))).join(', ')} — use ${NEGATIVE_HINT[stage]}`);
    }
  }

  // Stages 3 and 5 embed the structured evaluation payload in the output JSON.
  if (STAGE_RULES[stage]?.evaluationPayload) {
    if (raw.evaluation === undefined) errors.push('evaluation payload is missing from the stage output JSON');
    else validateEvaluationPayload(raw.evaluation, { stage, runId, verdict, findings, errors });
  }

  return { ok: errors.length === 0, errors, verdict: { ...raw, verdict }, findings };
}

export function readStageOutputFile(file, context) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    return { ok: false, errors: [`stage output unreadable (${path.basename(file)}): ${error.message}`], verdict: null, findings: [] };
  }
  return validateStageOutput(raw, context);
}
