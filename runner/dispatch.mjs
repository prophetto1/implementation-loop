/**
 * Implementation Loop runner — worker dispatcher.
 * Builds the stage prompt (stage skill + input artifacts + output JSON contract)
 * and hands it to the configured harness adapter. One stage worker per
 * invocation; the worker writes ONE stage output JSON (contract schema + top-level
 * verdict envelope) — there is no separate verdict file. The watcher sidecar is
 * dispatched concurrently alongside builder stages 4 and 6 and writes its watch
 * report JSON.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STAGES, WATCHED_STAGES, allowedVerdicts, watchMeta, blindReviewMeta } from './run-layout.mjs';
import { CONTRACTS_DIR, loadContractFile, promptContractFiles } from './contracts.mjs';
import { validateSchema } from './schema.mjs';
import { formatRoomMessage, readRoomMessages } from './room.mjs';

const MESSAGE_TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'message.mjs');

function roomSection(role, paths) {
  // The room is shared: every member sees the conversation in its prompt, while
  // `message.mjs inbox --to <member>` filters to that member's messages.
  const messages = readRoomMessages(paths.dir);
  const lines = messages.length ? messages.map(formatRoomMessage).join('\n') : '(no messages yet)';
  return `## Room messages (member chat)
You are \`${role}\` in this run's message room — the builder, watcher, evaluator and verifier can talk and catch each other inside the same run.
- read your inbox: \`node "${MESSAGE_TOOL}" inbox --to ${role} --since <last-id>\`
- send a message: \`node "${MESSAGE_TOOL}" send --from ${role} --to <builder|watcher|evaluator|verifier|all> --intent inform|request|alert|ack --text "...\`"
Messages are coordination only; the JSON contracts, guardrails and script remain the authority on verdicts and edges.

### Messages so far
${lines}`;
}

// Each stage contract JSON (contracts/NN-*.json) and the machine contract apply to every stage.
async function loadContracts(stage, { watch = false } = {}) {
  const parts = [];
  for (const name of promptContractFiles(stage, { watch })) {
    try {
      const text = await fs.readFile(path.join(CONTRACTS_DIR, name), 'utf8');
      parts.push(`### ${name}  (${path.join(CONTRACTS_DIR, name)})\n\n\`\`\`json\n${text.trim()}\n\`\`\``);
    } catch {
      parts.push(`### ${name} (missing from ${CONTRACTS_DIR})`);
    }
  }
  return parts.join('\n\n');
}

const VERDICT_CONTRACT = `Write ONE stage output JSON at the path given above. It carries the top-level verdict envelope (verdict.schema.json) together with the stage payload required by the contract schema:
   { "stage": <stage number>, "runId": "<run id>", "skill": "<skill name>",
     "verdict": "<one of the allowed verdicts>",
     "note": "<one-line summary>",
     "findings": [{ "id": "F-01", "severity": "critical|high|medium|low", "requirement": "R-01", "evidence": "file:line or command output", "observed": "what is there", "expected": "what is required", "requiredChange": "concrete fix" }],
     ...stage fields required by the contract schema... }
   There is no separate verdict file and no separate evaluation payload file: verdict, findings and (stages 3 and 5) the "evaluation" object all live in the stage output JSON. REWORK, FINDINGS and PLAN_DRIFT require at least one finding with the full fields above (contracts/findings.schema.json). Do not call pipeline.mjs - the runner records your verdict. At stage 3 the APPROVED verdict is the combined plan-approval decision (recorded as approved_by: plan-approver). At stage 5 use PLAN_DRIFT when the approved plan cannot be satisfied as written; FINDINGS is only for gaps the builder can repair against the current approved hash.`;

export async function collectReferenceFiles(skillDir) {
  const files = [];
  async function walk(dir, base) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(base, full).split(path.sep).join('/');
      if (entry.isDirectory()) { await walk(full, base); continue; }
      if (!entry.isFile() || rel.startsWith('.') || entry.name.toLowerCase() === 'desktop.ini') continue;
      if (rel.toLowerCase() === 'skill.md') continue;
      files.push({ path: rel, full });
    }
  }
  await walk(skillDir, skillDir);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

export async function buildWorkerPrompt({
  stage, runId, attempt, skillSlug, skillText, referenceFiles, inputs, openFindings, paths, allowed, contractText = '', previousErrors = [],
  cwd = null, finalPlanAttempt = false, planHandoffFinalized = false,
}) {
  const meta = STAGES[stage];
  const inputLines = inputs.length
    ? inputs.map((file) => `- ${file.path}${file.label ? ` (${file.label})` : ''}`).join('\n')
    : '- (none yet — this is the first stage)';
  const findingLines = openFindings.length
    ? openFindings.map((f) => `- ${f.finding_id || f.id || 'F-?'} [${f.severity || 'finding'}]${f.requirement ? ` ${f.requirement}` : ''}: ${f.summary} (stage ${f.stage}, ${f.disposition})`).join('\n')
    : '- (none)';
  const refLines = referenceFiles.length
    ? referenceFiles.map((file) => `- ${file.path}`).join('\n')
    : '- (none)';
  return `# Implementation Loop — Stage ${stage}: ${meta ? meta.skill : skillSlug}

Run: \`${runId}\` · Attempt: ${attempt} · Skill: \`${skillSlug}\`

You are the stage worker for stage ${stage} of the Implementation Loop. Apply the skill below to the input artifacts and write your stage output. You execute one stage only.${stage === 3 ? '\n\nYou are the independent **plan evaluator and approver**: you did not write the plan. Your APPROVED verdict both approves the plan and authorizes execution; REWORK returns concrete findings to the planner.' : ''}${stage === 3 && finalPlanAttempt ? `\n\n## Finalization pass — you finalize the plan itself (attempt ${attempt})\nThe builder's plan trials are used up: both stage-2 attempts were rejected with REWORK. REWORK is not available on this pass; you must finalize the plan and return APPROVED. If the plan still has open findings or partial/missing coverage, finalize the plan yourself now: edit \`${paths.artifact(2)}\` directly to resolve the remaining findings and close the coverage gaps, keeping the stage-1 requirements and their R-xx IDs unchanged. Then write \`${paths.artifact(3)}\` with verdict APPROVED where:\n- \`evaluation.coverage\` has a row for every R-xx with status \`covered\` (or justified \`excluded\`) and evidence pointing at the finalized plan;\n- \`evaluation.priorFindings\` has a row for every open prior finding, disposition \`addressed\`, with evidence pointing at what you finalized (or why it is no longer a finding);\n- \`evaluation.findings\` is empty (no open critical/high/medium/low findings);\n- \`evaluation.planHash\` and \`approval.planHash\` both equal the sha256 of the finalized \`02-plan.json\`, computed after your last edit;\n- \`note\` and \`ruleApplied\` state that this was the finalization pass and summarize what you finalized.\nThe finalized plan is then sent back to the builder for a cursory check; if the builder has no objections it starts implementation (stage 4).` : ''}${stage === 4 ? `\n\nYou are the same builder session that wrote the requirements and plan: implement the approved plan delivered in the **approved plan handoff** (\`${paths.planHandoff}\`) — the same handoff copy the watchtower received. The **watchtower** is watching you work read-only against that approved plan and hash and will report drift, stalls, scope creep and unverified claims to the evaluator; every claim in your report needs evidence.` : ''}${stage === 4 && planHandoffFinalized ? `\n\n**Finalized plan check (builder):** both of your plan trials were rejected, so the evaluator finalized the plan itself on the finalization pass (the approved plan handoff records \`finalizedBy: evaluator\`). Before implementing, do a cursory check of the finalized \`02-plan.json\` against your last revision. If you have no objections, start implementation now. If you have a blocking objection, raise it to the evaluator in the room and in your implementation report; do not rewrite the approved plan.` : ''}${stage === 6 ? `\n\nYou are the same builder session: address the implementation-evaluation findings and report the fixes against the **approved plan handoff** (\`${paths.planHandoff}\`) — the same handoff copy the watchtower watches with. Every claim needs evidence.` : ''}

## Inputs
${inputLines}

## Open findings to address
${findingLines}

## Reference files (skill folder)
${refLines}

${roomSection(STAGES[stage]?.role || 'builder', paths)}

## Outputs
- Run folder (all artifacts, prompts, notifications): \`${paths.dir}\`
- Stage output JSON: \`${paths.artifact(stage)}\` (contract schema + top-level verdict envelope: stage, runId, skill, verdict, note, findings)${stage === 3 || stage === 5 ? `\n- Embedded evaluation payload: the top-level \`evaluation\` object in that output JSON (contracts/evaluation.schema.json)` : ''}
- Allowed verdicts for this stage: ${allowed.map((v) => `\`${v}\``).join(', ')}

Write the output JSON at the exact absolute path above; do not move or rename it. Earlier stage outputs (JSON) are listed under Inputs by absolute path.
${previousErrors.length ? `\n## Previous attempt rejected — auto-repair\nYour previous attempt at this stage was rejected by the runner's verdict or artifact guardrails:\n${previousErrors.map((error) => `- ${error}`).join('\n')}\n\nFix the artifact and verdict so they satisfy the contracts below, then write the files again at the same paths.` : ''}

${VERDICT_CONTRACT}

---
## Contract(s) for this stage

Your artifact and verdict must satisfy these JSON contracts exactly (they are the same files in ${CONTRACTS_DIR}).

${contractText}

---
## Skill: ${skillSlug}

${skillText}
`;
}

export async function dispatchStage({
  harness, stage, runId, attempt, skillSlug, skillDir, inputFiles, openFindings, paths, previousErrors = [], allFindings = [], finalPlanAttempt = false,
}) {
  const meta = STAGES[stage];
  const skillFile = path.join(skillDir, 'SKILL.md');
  let skillText;
  try {
    skillText = await fs.readFile(skillFile, 'utf8');
  } catch {
    throw new Error(`stage ${stage} skill not found: ${skillFile}`);
  }
  const referenceFiles = await collectReferenceFiles(skillDir);
  // Finalization pass: the evaluator finalizes the plan itself; only APPROVED is on offer.
  const allowed = finalPlanAttempt && Number(stage) === 3 ? ['APPROVED'] : allowedVerdicts(stage);
  // Stage 4 builder cursory check: did the evaluator finalize the approved plan?
  let planHandoffFinalized = false;
  if (Number(stage) === 4) {
    try {
      const handoff = JSON.parse((await fs.readFile(paths.planHandoff, 'utf8')).replace(/^\uFEFF/, ''));
      planHandoffFinalized = Boolean(handoff && handoff.finalizedBy === 'evaluator');
    } catch { /* legacy handoff without finalization metadata */ }
  }
  const contractText = await loadContracts(stage);
  const inputs = [...inputFiles];
  if (stage === 1) {
    const briefPath = path.join(paths.dir, '00-run-brief.json');
    let briefExists = true;
    try { await fs.access(briefPath); } catch { briefExists = false; }
    if (briefExists) {
      let brief;
      try { brief = JSON.parse((await fs.readFile(briefPath, 'utf8')).replace(/^\uFEFF/, '')); }
      catch (error) { throw new Error(`run brief 00-run-brief.json is not valid JSON: ${error.message}`); }
      const briefCheck = validateSchema(brief, loadContractFile('00-run-input.json').schema, { file: path.join(CONTRACTS_DIR, '00-run-input.json') });
      if (!briefCheck.ok) throw new Error(`run brief 00-run-brief.json rejected by contract 1: ${briefCheck.errors.join('; ')}`);
      inputs.unshift({ path: briefPath, label: 'run brief (contract 1)' });
    }
  }
  const prompt = await buildWorkerPrompt({
    stage, runId, attempt, skillSlug, skillText, referenceFiles, inputs, openFindings, paths, allowed, contractText, previousErrors,
    finalPlanAttempt, planHandoffFinalized,
  });
  const promptPath = paths.prompt(stage);
  await fs.mkdir(paths.dir, { recursive: true });
  await fs.writeFile(promptPath, prompt, 'utf8');

  // Remove a stale output JSON so an earlier attempt can never be mistaken for this one.
  await fs.rm(paths.artifact(stage), { force: true });

  await harness.dispatch({
    stage, runId, attempt, role: meta?.role || null, skill: skillSlug, skillDir, promptPath,
    artifactPath: paths.artifact(stage),
    runDir: paths.dir, allowedVerdicts: allowed,
    inputs: inputFiles.map((f) => f.path), findings: openFindings, allFindings,
  });
  return { promptPath, artifactPath: paths.artifact(stage) };
}

// ---------------------------------------------------------------------------
// Watchtower: a read-only observer dispatched CONCURRENTLY with a watched
// builder stage (stage 4 implementation, stage 6 fix findings). It polls the
// builder's live log and the repo, writes the watch report while the builder
// works, and finalizes when the builder-done sentinel exists.
// ---------------------------------------------------------------------------

export async function buildWatchPrompt({
  stage, runId, attempt, referenceFiles, inputs, openFindings, paths, watch, skillText, contractText = '', previousErrors = [], cwd = null,
}) {
  const inputLines = inputs.length
    ? inputs.map((file) => `- ${file.path}${file.label ? ` (${file.label})` : ''}`).join('\n')
    : '- (none yet)';
  const findingLines = openFindings.length
    ? openFindings.map((f) => `- ${f.finding_id || f.id || 'F-?'} [${f.severity || 'finding'}]${f.requirement ? ` ${f.requirement}` : ''}: ${f.summary} (stage ${f.stage}, ${f.disposition})`).join('\n')
    : '- (none)';
  const refLines = referenceFiles.length ? referenceFiles.map((file) => `- ${file.path}`).join('\n') : '- (none)';
  const builderLog = path.join(paths.dir, `stage-${stage}.worker.log`);
  const sentinel = paths.builderDone(stage);
  const reportPath = paths.watch(stage);
  return `# Implementation Loop — Watchtower: ${watch.label} watch (stage ${stage})

Run: \`${runId}\` · Attempt: ${attempt} · Skill: \`${watch.skill}\` · Watching: stage ${stage} (${STAGES[stage]?.skill || 'builder'})

You are the **watchtower** — the independent, read-only observer of the builder while it works at stage ${stage} (${watch.label}). The builder is implementing in \`${cwd || paths.dir}\` **right now**. Watch what it actually changes, compare it with the approved plan and requirements, and write the watch report. You never edit source files, commits, tests, other artifacts or verdicts; you never approve or reject the work; you never mark acceptance criteria passed. Your only output is the watch report at the path below.

## How to watch (live, alongside the builder)
- **Approved plan handoff (a copy of what the builder received): \`${paths.planHandoff}\`** — read this first; it names the approved plan (\`02-plan.json\`), its sha256 and the approval record. Follow the builder against that exact approved plan and hash.
- Builder artifact (written when the builder finishes): \`${paths.artifact(stage)}\`
- Builder live worker log: \`${builderLog}\` (read it as it grows; it may not exist yet)
- Builder-done sentinel: \`${sentinel}\` — when this file exists the builder has finished. Write your final report and stop.
- Repo: \`${cwd || 'the run working directory'}\` — inspect with \`git status\`, \`git diff\`, \`git log\`; run read-only commands only.
- Loop: while the sentinel does not exist, inspect what changed since your last look (log, repo diff, commits, tests), append findings to the watch report, then wait about 15 seconds (e.g. \`Start-Sleep -Seconds 15\` on Windows, \`sleep 15\` otherwise) before looking again. If nothing changes across passes, say so ("no visible builder activity") rather than assuming.
- Do not stop early just because the sentinel is not there yet; keep observing until the sentinel appears (or your turn is about to end — then write the best evidence-backed report you have).
- Talk to the team: you are \`watcher\` in the run's message room — send an alert with \`node "${MESSAGE_TOOL}" send --from watcher --to builder --intent alert --text "ALERT: <signal> — <evidence>"\` (or to \`evaluator\` / \`all\`); read replies with \`node "${MESSAGE_TOOL}" inbox --to watcher\`.

${roomSection('watcher', paths)}

## Watch report output
- Write the watch report JSON to: \`${reportPath}\` (follow contracts/watchtower.json: status DONE, readOnly true, watcher role label, builderArtifact, evidenceInspected, whatChanged, planProgress, irregularities with W-xx IDs or an empty array, unverifiedClaims, handoff). Update it incrementally while watching; finalize it when the sentinel exists.
- Do not write a verdict or a gate. The runner validates the watch report JSON itself.

## Inputs
${inputLines}

## Open findings the builder is addressing
${findingLines}

## Reference files (skill folder)
${refLines}

Write the report at the exact absolute path above. The watch report feeds the implementation evaluator (stage 5) and the verifier (stage 7).
${previousErrors.length ? `\n## Previous attempt rejected — auto-repair\nYour previous watch report was rejected by the runner's watch guardrails:\n${previousErrors.map((error) => `- ${error}`).join('\n')}\n\nFix the report so it satisfies contracts/watchtower.json, then write it again at the same path.` : ''}

---
## Contract for the watch report (contracts/watchtower.json)

${contractText}

---
## Skill: ${watch.skill}

${skillText}
`;
}

export async function dispatchWatchStage({
  harness, stage, runId, attempt, skillDir, inputFiles, openFindings, paths, previousErrors = [], allFindings = [], cwd = null,
}) {
  const watch = watchMeta(stage);
  if (!watch) throw new Error(`stage ${stage} has no watchtower observer`);
  const skillFile = path.join(skillDir, 'SKILL.md');
  let skillText;
  try { skillText = await fs.readFile(skillFile, 'utf8'); } catch { throw new Error(`watchtower skill not found: ${skillFile}`); }
  const referenceFiles = await collectReferenceFiles(skillDir);
  const contractText = await loadContracts(stage, { watch: true });
  const prompt = await buildWatchPrompt({
    stage, runId, attempt, referenceFiles, inputs: [...inputFiles], openFindings, paths, watch, skillText, contractText, previousErrors, cwd,
  });
  const promptPath = paths.watchPrompt(stage);
  await fs.mkdir(paths.dir, { recursive: true });
  await fs.writeFile(promptPath, prompt, 'utf8');
  await fs.rm(paths.watch(stage), { force: true });
  const builderLogPath = path.join(paths.dir, `stage-${stage}.worker.log`);
  const builderDonePath = paths.builderDone(stage);
  await harness.dispatch({
    stage, runId, attempt, role: watch.role, skill: watch.skill, skillDir, promptPath,
    artifactPath: paths.watch(stage), verdictPath: null,
    runDir: paths.dir, allowedVerdicts: [],
    inputs: inputFiles.map((f) => f.path), findings: openFindings, allFindings,
    watch: true, builderLogPath, builderDonePath,
  });
  return { promptPath, artifactPath: paths.watch(stage) };
}

// ---------------------------------------------------------------------------
// Blind implementation review: a cold, plan-agnostic post-run audit triggered
// from evaluation results (iffy run) or periodically (every Nth completed run).
// It receives NO plan, requirements, handoff or stage artifacts - only the repo.
// ---------------------------------------------------------------------------

export async function buildBlindReviewPrompt({
  runId, trigger, attempt = 1, skillText, contractText = '', outputPath, cwd = null, previousErrors = [],
}) {
  const triggerJson = JSON.stringify(trigger);
  return `# Implementation Loop — Blind implementation review (post-run audit)

Run: \`${runId}\` · Skill: \`${blindReviewMeta().skill}\` · Triggered by: ${trigger.map((r) => `\`${r}\``).join(', ')} · Attempt: ${attempt}

You are the **blind reviewer** — an independent, cold, plan-agnostic reviewer of the finished implementation. Apply the skill below to the repository and form your own engineering judgment: reconstruct what was built from the code, diff, commits and tests alone, and assess whether it is correct, safe and solid.

## Strict blindness rule (this is the value of the review)
- Do **not** read, request or reference the plan, requirements, approval handoff, evaluation, verification, watch reports or any other artifact in the run folder: no \`01-requirements.json\`, \`02-plan.json\`, \`03-plan-review.json\`, \`04-implementation.json\`, \`05-implementation-review.json\`, \`06-findings.json\`, \`07-verification.json\`, \`04-watch.json\`, \`06-watch.json\`, \`approved-plan-handoff.json\`, \`messages/room.ndjson\`, prompts or logs. If any is offered, decline it.
- Work only from the repository at \`${cwd || 'the run working directory'}\`: \`git log\`, \`git diff\`, commit history, source, tests and commands you run yourself.
- Your only write is the output JSON file at the exact path below; never edit code, tests, commits or run artifacts.

## Output JSON
Write one JSON object to \`${outputPath}\` matching the schema in \`contracts/blind-review.json\`:
- \`runId\`: \`${runId}\`
- \`audit\`: \`"blind-implementation-review"\`
- \`triggeredBy\`: \`${triggerJson}\` (exactly the trigger reasons given here)
- \`date\`: ISO date
- \`assessment\`: one of \`"Solid"\`, \`"Functional but needs hardening"\`, \`"Incomplete"\`, \`"Needs rethinking"\`
- \`summary\`: short overall impression
- \`findings\`: array of \`{ "id": "BR-01", "severity": "critical|significant|minor", "area": "...", "evidence": "file:line / command output", "observation": "...", "recommendation": "..." }\` (empty array when none)
- \`functionalVerification\`: what you actually ran and observed (commands + outcomes)
- \`observations\`: array of non-blocking notes

Write the file at the exact absolute path above; the runner validates it against \`contracts/blind-review.json\`.
${previousErrors.length ? `\n## Previous attempt rejected — auto-repair\nYour previous blind review output was rejected by the runner:\n${previousErrors.map((error) => `- ${error}`).join('\n')}\n\nFix the JSON so it satisfies the contract schema, then write it again at the same path.` : ''}

---
## Contract: contracts/blind-review.json

\`\`\`json
${contractText}
\`\`\`

---
## Skill: ${blindReviewMeta().skill}

${skillText}
`;
}

export async function dispatchBlindReview({
  harness, runId, trigger, skillDir, paths, previousErrors = [], cwd = null,
}) {
  const blind = blindReviewMeta();
  const skillFile = path.join(skillDir, 'SKILL.md');
  let skillText;
  try { skillText = await fs.readFile(skillFile, 'utf8'); } catch { throw new Error(`blind review skill not found: ${skillFile}`); }
  let contractText = '';
  try { contractText = await fs.readFile(path.join(CONTRACTS_DIR, 'blind-review.json'), 'utf8'); } catch { contractText = '(contracts/blind-review.json missing)'; }
  const prompt = await buildBlindReviewPrompt({
    runId, trigger, attempt: 1, skillText, contractText, outputPath: paths.blindReview, cwd, previousErrors,
  });
  await fs.mkdir(paths.dir, { recursive: true });
  await fs.writeFile(paths.blindPrompt, prompt, 'utf8');
  await fs.rm(paths.blindReview, { force: true });
  await harness.dispatch({
    stage: 8, runId, attempt: 1, role: blind.role, skill: blind.skill, skillDir,
    promptPath: paths.blindPrompt, artifactPath: paths.blindReview, verdictPath: null,
    runDir: paths.dir, allowedVerdicts: [], inputs: [], findings: [], allFindings: [],
    watch: false, blindReview: true, trigger, cwd,
  });
  return { promptPath: paths.blindPrompt, artifactPath: paths.blindReview };
}
