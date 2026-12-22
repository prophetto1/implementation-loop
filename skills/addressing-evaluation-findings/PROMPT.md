# Invocation Prompt — Addressing Evaluation Findings

Paste this prompt (filling in the inputs) when handing work to a new session
or agent that needs to address evaluation findings. It enforces the skill's
phases without requiring the calling party to restate them.

---

## Prompt Template

```
Address the evaluation findings for [feature / plan name].

Inputs:
- Evaluation report: [path or inline reference]
- Original plan: [plan file path]
- Mode: [1: Plan Revision | 2: Implementation Remediation]
- Current branch/HEAD: [branch @ sha]
- Uncommitted changes: [yes/no — if yes, describe]

Use the addressing-evaluation-findings skill. Follow it exactly — do NOT
improvise the phases and do NOT skip the gates.

Non-negotiables:
1. Phase 0: confirm every input before starting. Missing any input = STOP
   and ask.
2. Phase 1: internalize the triangle (evaluation ↔ plan ↔ reality). You
   must be able to restate the plan contract from memory before Phase 2.
   Read the evaluation in full. Re-derive the plan contract by reading the
   plan file in full. Independently observe current codebase reality.
3. Phase 2: build the Finding Trust Matrix and run the Accuracy Gate.
   If ANY Critical finding is Contradicted or Obsolete → partial or full
   stop, report, wait for direction. If ≥ 50% of all findings are
   Contradicted or Obsolete → full stop, Evaluation Accuracy Report
   only, do not touch code or plan.
4. Phase 3: root cause before fix. The evaluator named the symptom; you
   must find the cause before writing a patch. 3+ failed fixes on the
   same finding = STOP and report (architectural problem). Mode 2:
   record an explicit plan-file decision for every Confirmed finding —
   either "plan updated: [what/why]" or "plan unchanged: [reason]". No
   silent pass-through.
5. Phase 4: every claim in your report must have a fresh verification
   command run in this session. No "should work" language. Run the
   substantive self-audit before writing the report. Any unresolved
   verification, scope, plan-contract, or evidence item = STOP; fix the gap or raise it.

Scope discipline (from executing-approved-plans):
- Never extend work beyond verified findings
- No refactoring, no cleanup, no "while I'm here"
- If you discover something else that needs fixing, STOP and report it —
  do not fix it under this skill

Return to chat with a clear disposition report covering findings, evidence, root causes, fixes, plan decisions, blockers, and next state. Exact headings, checkboxes, and status wording are optional. Do not claim completion while any substantive self-audit item remains unresolved; state the actual status clearly.
```

---

## Short Form (for reinvocations and handoffs)

When the context is already loaded and you just need to re-invoke the skill
on a new evaluation in the same session:

```
Use addressing-evaluation-findings on this evaluation.

Evaluation: [path]
Plan: [path]
Mode: [1 | 2]

Follow all 5 phases including Accuracy Gate and Pre-Report Gate. Return a clear, evidence-backed disposition in any readable format. Stop immediately on any substantive gate trigger.
```

---

## Notes on Usage

- **Always declare the mode explicitly** — the skill's Phase 3 branches on
  this. Omitting it forces the worker to guess, which is exactly the kind
  of improvisation the skill is designed to prevent.
- **Prefer a file path over inline for the evaluation** — the worker needs
  to read it in full, and inline evaluations are usually truncated.
- **Capture the branch/HEAD at invocation time** — Phase 4 may need the before/after git state to establish what reality was verified; no prescribed report placement is required.
- **Do not soften the non-negotiables** — the skill's value comes from the
  gates. A prompt that says "use your judgment on whether to stop" defeats
  the purpose.
- **Re-run the prompt after any Accuracy Gate stop** — if the evaluator
  re-produces a corrected evaluation, treat it as a fresh invocation and
  start from Phase 0 again.

---

## Related Invocation Patterns

- **Re-evaluation loop:** after the worker returns with "Ready for
  re-evaluation," feed the report back into `evaluating-implemented-plan`
  or `evaluating-plan-before-implementation` (depending on mode). If
  findings remain, invoke this skill again with the new evaluation.
- **Plan rejected (Mode 1):** if the Accuracy Gate fires with a materially
  wrong evaluation, do NOT discard the plan. Use the Evaluation Accuracy
  Report to fix the evaluator's input, then re-run the evaluation from
  scratch.
- **Debug handoff:** if Phase 3a root-cause investigation uncovers a bug
  unrelated to the evaluation findings, stop and hand off to
  `comprehensive-systematic-debugging` with the new finding. Do not try
  to address it under this skill's scope.
