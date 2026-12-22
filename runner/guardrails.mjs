/**
 * Implementation Loop runner — contract guardrails.
 * The contract JSON files in ../contracts are the source of truth. Each stage
 * contract declares its output JSON "schema" (validated by schema.mjs, including
 * $ref to evaluation.schema.json and findings.schema.json) and a list of machine
 * "checks" run against the parsed output JSON; contracts/watchtower.json declares
 * the sidecar watch report schema and checks.
 *   - schema: required fields, enums, ID patterns, evidence rules, counts shape;
 *   - requirements (stage 1): stable R-xx ids with priority/source and no duplicates;
 *   - coverage: the plan, evaluation coverage and verification cover every R-xx
 *     defined in 01-requirements.json;
 *   - dispositions: every open finding (F-xx) is dispositioned in the plan/remediation
 *     and evaluation priorFindings, and every watch irregularity (W-xx) is
 *     dispositioned by the implementation evaluator and the verifier;
 *   - evidence: exact counts present in implementation/remediation/verification rows;
 *   - hashes: stage 3/4/7 record the sha256 of 02-plan.json where required.
 * A guardrail failure is returned to the worker on the next attempt (repair prompt),
 * the same way an invalid verdict is, up to workerRetries.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { CONTRACTS_DIR, loadStageContract, loadWatchtowerContract, loadBlindReviewContract, stageContractFile } from './contracts.mjs';
import { validateSchema } from './schema.mjs';

const WATCHTOWER = loadWatchtowerContract().contract;
const WATCH_CHECKS = Array.isArray(WATCHTOWER.checks) ? WATCHTOWER.checks : [];
const WATCH_BY_STAGE = new Map((WATCHTOWER.watches || []).map((entry) => [Number(entry.stage), {
  report: String(entry.report).split('/').pop(),
  label: entry.label,
  builderArtifact: entry.builderArtifact,
}]));
const WATCH_STAGES = [...WATCH_BY_STAGE.keys()].sort((a, b) => a - b);

function renderMessage(template, vars = {}) {
  return String(template ?? '').replace(/\{(\w+)\}/g, (_, key) => (key in vars ? String(vars[key]) : `{${key}}`));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readJsonFile(file) {
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return { ok: false, error };
  }
}

function getPath(obj, dotted) {
  let cursor = obj;
  for (const key of String(dotted || '').split('.')) {
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') return undefined;
    cursor = cursor[key];
  }
  return cursor;
}

function findingRef(finding) {
  if (!finding || typeof finding !== 'object') return '';
  if (typeof finding.finding_id === 'string' && finding.finding_id.trim()) return finding.finding_id.trim();
  if (typeof finding.id === 'string' && finding.id.trim() && !/^\d+$/.test(finding.id.trim())) return finding.id.trim();
  return '';
}

function uniqueRefs(list) {
  const out = [];
  for (const item of list || []) {
    const ref = findingRef(item);
    if (ref && !out.some((entry) => entry.ref === ref)) out.push({ ...item, ref });
  }
  return out;
}

function requirementIdsFromRun(paths) {
  if (!paths) return { ids: [], error: null };
  const file = paths.artifact(1);
  const read = readJsonFile(file);
  if (!read.ok) return { ids: [], error: `requirements artifact (01-requirements.json) is missing; cannot verify R-xx coverage` };
  const reqs = read.value && Array.isArray(read.value.functionalRequirements) ? read.value.functionalRequirements : [];
  const ids = [...new Set(reqs.map((row) => row && typeof row.id === 'string' ? row.id.trim() : '').filter(Boolean))].sort();
  return { ids, error: null };
}

function planSha256(paths) {
  if (!paths) return null;
  try {
    return createHash('sha256').update(fs.readFileSync(paths.artifact(2))).digest('hex');
  } catch { return null; }
}

function watchFile(paths, watchStage) {
  if (paths && typeof paths.watch === 'function') return paths.watch(watchStage);
  const meta = WATCH_BY_STAGE.get(Number(watchStage));
  return paths && meta ? path.join(paths.dir, meta.report) : null;
}

function watchIdsFromReports(paths) {
  const ids = new Set();
  if (!paths) return [];
  for (const watchStage of WATCH_STAGES) {
    const file = watchFile(paths, watchStage);
    if (!file) continue;
    const read = readJsonFile(file);
    if (!read.ok || !read.value || !Array.isArray(read.value.irregularities)) continue;
    for (const row of read.value.irregularities) {
      if (row && typeof row.id === 'string' && /^W-\d+$/.test(row.id)) ids.add(row.id);
    }
  }
  return [...ids].sort();
}

function hasExactCounts(text) {
  // Exact counts or an exit code are required. "not run", "n/a" and "no tests"
  // are NOT evidence and never satisfy this check.
  return /\b\d+\s*\/\s*\d+\b/.test(text)
    || /\bexit(?:\s+code)?\s*[:=]?\s*\d+\b/i.test(text)
    || /\b\d+\s+(?:passed|failed|passing|failing|tests?)\b/i.test(text)
    || /\b(?:passed|failed)\s*[:=]\s*\d+/i.test(text);
}

/** Parse a test/build evidence result string and report anything that contradicts PASS. */
function parseEvidenceResult(result) {
  const text = String(result || '');
  const issues = [];
  const lower = text.toLowerCase();
  if (/\bnot run\b|\bn\/a\b|\bno tests?\b/.test(lower)) issues.push('no executed result');
  const ratioRe = /\b(\d+)\s*\/\s*(\d+)\b/g;
  let match;
  while ((match = ratioRe.exec(text))) {
    const passed = Number(match[1]);
    const total = Number(match[2]);
    if (passed > total) issues.push(`invalid ratio ${match[0]}`);
    else if (passed < total) issues.push(`only ${passed}/${total} passed (${total - passed} failed)`);
  }
  const exitMatch = text.match(/\bexit(?:\s+code)?\s*[:=]?\s*(\d+)\b/i);
  if (exitMatch && Number(exitMatch[1]) !== 0) issues.push(`nonzero exit code ${exitMatch[1]}`);
  const failRe = /\b(?:failed|failing|failures?)\s*[:=]?\s*(\d+)\b|\b(\d+)\s+(?:failed|failing|failures?)\b/gi;
  while ((match = failRe.exec(text))) {
    const count = Number(match[1] ?? match[2]);
    if (count > 0) issues.push(`${count} failed`);
  }
  const unverifiedRe = /\bunverified\s*[:=]?\s*(\d+)\b|\b(\d+)\s+unverified\b/gi;
  while ((match = unverifiedRe.exec(text))) {
    const count = Number(match[1] ?? match[2]);
    if (count > 0) issues.push(`${count} unverified`);
  }
  return { issues };
}

/**
 * Stage 7 PASS must reconcile with the actual results it reports: no failed or
 * unverified requirement row, no unchecked/false acceptance row, no failing or
 * unexecuted test evidence, no nonzero exit, no open watch irregularity, no
 * unresolved prior finding, no "notVerified" items, and consistent totals.
 */
function verificationPassReconciliation(data) {
  const errors = [];
  const reqRows = Array.isArray(data.requirementVerification) ? data.requirementVerification : [];
  for (const row of reqRows) {
    if (!row || typeof row !== 'object') continue;
    if (row.status !== 'verified') {
      errors.push(`PASS contradicts requirement verification: ${row.requirement || '?'} is ${row.status || 'missing'} - must be verified`);
    } else if (typeof row.observed !== 'string' || /^\s*(not run|n\/a|none)\s*$/i.test(row.observed)) {
      errors.push(`requirement ${row.requirement || '?'} has no observed evidence`);
    }
  }
  const failedReqs = new Set(reqRows.filter((row) => row && row.status !== 'verified').map((row) => String(row.requirement || '')));
  const checklist = Array.isArray(data.acceptanceChecklist) ? data.acceptanceChecklist : [];
  for (const item of checklist) {
    if (!item || typeof item !== 'object') continue;
    if (item.passed !== true) errors.push(`PASS contradicts acceptance checklist: ${item.id || 'check'} is not passed`);
    else if (failedReqs.has(String(item.id || ''))) errors.push(`acceptance checklist ${item.id} claims passed while its requirement is not verified`);
  }
  const evidence = Array.isArray(data.testEvidence) ? data.testEvidence : [];
  let evidencePassedSum = 0;
  let evidenceFailedSum = 0;
  let hasRatio = false;
  for (const row of evidence) {
    if (!row || typeof row !== 'object') continue;
    const result = String(row.result || '');
    const parsed = parseEvidenceResult(result);
    if (!hasExactCounts(result)) errors.push(`test evidence "${row.suite || '?'}" has no exact counts or exit code (${result || 'empty'})`);
    for (const issue of parsed.issues) errors.push(`test evidence "${row.suite || '?'}" contradicts PASS: ${issue}`);
    const ratio = result.match(/\b(\d+)\s*\/\s*(\d+)\b/);
    if (ratio) {
      hasRatio = true;
      evidencePassedSum += Number(ratio[1]);
      evidenceFailedSum += Math.max(0, Number(ratio[2]) - Number(ratio[1]));
    }
  }
  const counts = data.finalCounts && typeof data.finalCounts === 'object' ? data.finalCounts : {};
  if (Number(counts.failed) > 0) errors.push(`PASS contradicts finalCounts.failed = ${counts.failed}`);
  if (Number(counts.unverified) > 0) errors.push(`PASS contradicts finalCounts.unverified = ${counts.unverified}`);
  if (Number(counts.passed) <= 0) errors.push('PASS requires finalCounts.passed > 0');
  if (hasRatio) {
    if (Number(counts.failed) < evidenceFailedSum) errors.push(`finalCounts.failed ${counts.failed} is inconsistent with test evidence failures ${evidenceFailedSum}`);
    if (Number(counts.passed) < evidencePassedSum) errors.push(`finalCounts.passed ${counts.passed} is inconsistent with test evidence passes ${evidencePassedSum}`);
  }
  const notVerified = Array.isArray(data.notVerified) ? data.notVerified : [];
  if (notVerified.length) errors.push(`PASS requires notVerified to be empty (found ${notVerified.length}: ${notVerified.slice(0, 3).join('; ')})`);
  const watchRows = Array.isArray(data.watchIrregularities) ? data.watchIrregularities : [];
  for (const row of watchRows) {
    if (row && row.disposition !== 'resolved') errors.push(`PASS contradicts open watch irregularity ${row.id || '?'}`);
  }
  const priorRows = Array.isArray(data.priorFindingsChecked) ? data.priorFindingsChecked : [];
  for (const row of priorRows) {
    if (row && /\b(open|pending|not[\s_-]*(addressed|fixed|resolved))\b/i.test(String(row.disposition || ''))) {
      errors.push(`PASS contradicts unresolved prior finding ${row.finding || '?'} (${row.disposition})`);
    }
  }
  return errors;
}

function runWatchSidecarCheck(data, check, errors) {
  const expectedStatus = check.status || 'DONE';
  if (data.status !== expectedStatus) errors.push(`watch report status must be ${expectedStatus} (observation only, no gate)`);
  if (data.readOnly !== true) errors.push('watch report readOnly must be true');
  if ('verdict' in data) errors.push(check.message || 'watch report must carry status DONE (observation only) and no verdict');
}

/**
 * Validate the watcher's watch report JSON for a watched builder stage
 * (stage 4 -> 04-watch.json, stage 6 -> 06-watch.json).
 */
export function validateWatchArtifact({ watchStage, paths = null, artifactPath = null } = {}) {
  const stageNumber = Number(watchStage);
  const errors = [];
  const file = artifactPath || watchFile(paths, stageNumber);
  if (!file) return { ok: false, errors: ['watch guardrails: no artifact path'] };
  const read = readJsonFile(file);
  if (!read.ok) return { ok: false, errors: [`watch report unreadable (${path.basename(file)})`] };
  const data = read.value;
  const schemaCheck = validateSchema(data, WATCHTOWER.schema, { file: path.join(CONTRACTS_DIR, 'watchtower.json') });
  errors.push(...schemaCheck.errors);
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const check of WATCH_CHECKS) {
      if (check.type === 'watchSidecar') runWatchSidecarCheck(data, check, errors);
    }
    const expected = WATCH_BY_STAGE.get(stageNumber);
    if (expected) {
      if (data.watchStage !== stageNumber) errors.push(`watch report watchStage ${JSON.stringify(data.watchStage)} does not match watched stage ${stageNumber}`);
      if (data.label !== expected.label) errors.push(`watch report label ${JSON.stringify(data.label)} must be ${JSON.stringify(expected.label)}`);
      if (data.builderArtifact !== expected.builderArtifact) errors.push(`watch report builderArtifact ${JSON.stringify(data.builderArtifact)} must be ${JSON.stringify(expected.builderArtifact)}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Validate a stage output JSON against its contract JSON (schema + checks).
 * Returns { ok, errors }. Never throws on a malformed artifact.
 */
export function validateArtifacts({
  stage, verdict = '', paths = null, artifactPath = null,
  openFindings = [], findings = [],
} = {}) {
  const stageNumber = Number(stage);
  const errors = [];
  let contract;
  let contractFile;
  try {
    const loaded = loadStageContract(stageNumber);
    contract = loaded.contract;
    contractFile = path.join(CONTRACTS_DIR, loaded.file);
  } catch {
    return { ok: false, errors: [`no contract JSON for stage ${stageNumber}`] };
  }
  const file = artifactPath || (paths ? paths.artifact(stageNumber) : null);
  if (!file) return { ok: false, errors: ['guardrails: no artifact path'] };
  const read = readJsonFile(file);
  if (!read.ok) {
    const error = read.error;
    if (error instanceof SyntaxError) return { ok: false, errors: [`artifact is not valid JSON (${path.basename(file)}): ${error.message}`] };
    return { ok: false, errors: [`artifact unreadable (${path.basename(file)})`] };
  }
  const data = read.value;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, errors: [`artifact (${path.basename(file)}) must be a JSON object`] };
  }

  const schemaCheck = validateSchema(data, contract.schema, { file: contractFile });
  errors.push(...schemaCheck.errors);

  const checks = Array.isArray(contract.checks) ? contract.checks : [];
  const ctx = {
    stage: stageNumber,
    verdict: String(data.verdict || verdict || '').toUpperCase(),
    openFindings: uniqueRefs(openFindings),
    findings: uniqueRefs(findings),
  };

  let requirementIds = [];
  if (stageNumber > 1 && paths) {
    const req = requirementIdsFromRun(paths);
    if (req.error) errors.push(req.error);
    requirementIds = req.ids;
  }

  for (const check of checks) {
    switch (check.type) {
      case 'requirements': {
        const reqs = Array.isArray(data.functionalRequirements) ? data.functionalRequirements : [];
        const seen = new Set();
        for (const row of reqs) {
          if (!row || typeof row !== 'object') continue;
          const id = typeof row.id === 'string' ? row.id.trim() : '';
          if (!id) continue;
          if (seen.has(id)) errors.push(`duplicate requirement id ${id}`);
          seen.add(id);
        }
        break;
      }
      case 'coverRequirements': {
        const rows = getPath(data, check.field);
        const list = Array.isArray(rows) ? rows : [];
        const key = check.key || 'requirement';
        const covered = new Set(list.map((row) => row && typeof row[key] === 'string' ? row[key].trim() : '').filter(Boolean));
        for (const id of requirementIds) {
          if (!covered.has(id)) errors.push(renderMessage(check.message, { id }));
        }
        break;
      }
      case 'dispositionOpenFindings': {
        const rows = getPath(data, check.field);
        const list = Array.isArray(rows) ? rows : [];
        const key = check.key || 'finding';
        const dispositions = Array.isArray(check.dispositions) && check.dispositions.length ? check.dispositions : ['fixed', 'rejected'];
        for (const finding of ctx.openFindings) {
          const matches = list.filter((row) => row && String(row[key] ?? '').trim() === finding.ref);
          if (!matches.length) errors.push(renderMessage(check.missingMessage, { ref: finding.ref }));
          else if (!matches.some((row) => dispositions.includes(row.disposition))) {
            errors.push(renderMessage(check.invalidMessage || check.dispositionMessage, { ref: finding.ref }));
          }
        }
        break;
      }
      case 'planHashMatches': {
        const expected = planSha256(paths);
        const actual = getPath(data, check.field);
        if (expected === null) errors.push(`cannot verify ${check.field}: 02-plan.json is missing`);
        else if (actual !== expected) errors.push(`${check.field} does not match sha256(02-plan.json) = ${expected}`);
        break;
      }
      case 'approvedPlanHash': {
        const expected = planSha256(paths);
        const actual = getPath(data, check.field);
        if (expected === null) errors.push(`cannot verify ${check.field}: 02-plan.json is missing`);
        else if (actual !== expected) errors.push(`${check.field} does not match sha256(02-plan.json) = ${expected}`);
        break;
      }
      case 'approvalPlanHash': {
        const onlyVerdict = String(check.onlyVerdict || 'APPROVED').toUpperCase();
        if (ctx.verdict === onlyVerdict) {
          const expected = planSha256(paths);
          const approval = data.approval;
          if (expected === null) errors.push('cannot verify the approval record: 02-plan.json is missing');
          else if (!approval || typeof approval !== 'object' || approval.planHash !== expected) {
            errors.push(`stage 3 APPROVED report must record the plan hash sha256(02-plan.json) = ${expected} in "approval"`);
          } else if (approval.approvedBy !== 'plan-approver') {
            errors.push('stage 3 APPROVED report approval.approvedBy must be "plan-approver"');
          }
        }
        break;
      }
      case 'exactCounts': {
        const rows = getPath(data, check.field);
        const list = Array.isArray(rows) ? rows : [];
        const key = check.key || 'result';
        if (!list.some((row) => row && hasExactCounts(String(row[key] ?? '')))) {
          errors.push(check.message || 'exact counts are required');
        }
        break;
      }
      case 'mentionFindings': {
        const rows = getPath(data, check.field);
        const list = Array.isArray(rows) ? rows : [];
        const key = check.key || 'finding';
        const seen = new Set(list.map((row) => row && typeof row[key] === 'string' ? row[key].trim() : '').filter(Boolean));
        for (const finding of ctx.findings) {
          if (!seen.has(finding.ref)) errors.push(renderMessage(check.message, { ref: finding.ref }));
        }
        break;
      }
      case 'dispositionWatchIrregularities': {
        const rows = getPath(data, check.field);
        const list = Array.isArray(rows) ? rows : [];
        const key = check.key || 'id';
        const dispositions = Array.isArray(check.dispositions) && check.dispositions.length ? check.dispositions : ['resolved', 'open'];
        for (const id of watchIdsFromReports(paths)) {
          const matches = list.filter((row) => row && String(row[key] ?? '').trim() === id);
          if (!matches.length) errors.push(renderMessage(check.missingMessage, { id }));
          else if (!matches.some((row) => dispositions.includes(row.disposition))) {
            errors.push(renderMessage(check.invalidMessage || check.missingMessage, { id }));
          }
        }
        break;
      }
      default:
        errors.push(`unknown contract check type "${check.type}"`);
    }
  }

  // Stage 7 PASS is only valid when it reconciles with its own evidence.
  if (stageNumber === 7 && ctx.verdict === 'PASS') {
    errors.push(...verificationPassReconciliation(data));
  }

  return { ok: errors.length === 0, errors };
}

const BLIND_REVIEW = loadBlindReviewContract();

/**
 * Validate the triggered post-run blind implementation review output
 * (08-blind-review.json) against contracts/blind-review.json.
 */
export function validateBlindReviewArtifact({ paths, runId, trigger = [] }) {
  const errors = [];
  const file = paths && paths.blindReview ? paths.blindReview : null;
  if (!file) return { ok: false, errors: ['blind review: no artifact path'], value: null };
  const read = readJsonFile(file);
  if (!read.ok) return { ok: false, errors: [`blind review output unreadable (${path.basename(file)}): ${read.error.message}`], value: null };
  const data = read.value;
  const schemaCheck = validateSchema(data, BLIND_REVIEW.contract.schema, { file: path.join(CONTRACTS_DIR, BLIND_REVIEW.file) });
  errors.push(...schemaCheck.errors);
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    if (runId && data.runId !== runId) errors.push(`blind review runId ${JSON.stringify(data.runId)} does not match ${runId}`);
    const list = Array.isArray(data.triggeredBy) ? data.triggeredBy : [];
    for (const reason of trigger) if (!list.includes(reason)) errors.push(`blind review triggeredBy is missing "${reason}"`);
    const findings = Array.isArray(data.findings) ? data.findings : [];
    const seen = new Set();
    for (const finding of findings) {
      const id = finding && typeof finding.id === 'string' ? finding.id.trim() : '';
      if (id && seen.has(id)) errors.push(`blind review finding ID ${id} is duplicated`);
      if (id) seen.add(id);
    }
  }
  return { ok: errors.length === 0, errors, value: data };
}
