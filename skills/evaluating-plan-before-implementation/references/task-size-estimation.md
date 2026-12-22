# Sizing work for an owner-operator

Use when the owner asks for a time estimate, a task size, or "how long" — after a plan review,
a status brief, or a request to schedule work. The goal is not a precise duration; it is an
honest range grounded in comparable work, with the risky items and the next probe named.

## Why naive estimates are wrong

- The model has no clock, no feedback loop, and no memory of how long its last edit took. It
  predicts a plausible duration from training text, not a measured one.
- Training text is dominated by negotiated estimates: vendors, consultancies, project plans,
  status reports. In those relationships padding is rational, so the model learns to produce a
  defensive quote even when the owner is doing his own work and bears the delay.
- Decomposing the plan and pricing each section is an inside view. It misses batching, learning,
  parallelism, and unknown unknowns; it also tends to treat every file as a separate project.
- "Days" conflates writing the diff, getting it green, review, and deployment. The last mile often
  dominates. A revision that says "98% done" can still have most of its risk left.
- Social pressure moves the number. A range that shrinks only because the owner pushed is not a
  measurement; it is a renegotiation.

## Choose the frame

| Frame | Objective | Padding | Typical user |
|---|---|---|---|
| Owner-operator | Minimize wall-clock subject to quality and safety | None for margin or blame; keep only real technical risk | Owner directing his own work |
| Client-facing quote | Commit a deliverable with scope protection | Risk premium, margin, change control | Client or external counterparty |

State the frame. Do not apply the client-facing quote's padding to the owner's own work; do not
apply the owner-operator's speed assumption to a client commitment.

## Procedure

1. **Name the deliverable and the milestone.** Is the question "when is the diff done?", "when is
   it gate-green?", "when is it reviewed?", or "when is it deployed?" Answer the milestone asked,
   not a blended number.
2. **Find a reference class.** Use actual completed work: comparable commits or acts in the same
   repo, the owner's recent throughput, a prior migration of the same kit. If none exists, say so.
3. **Count the work in patterns, not files.** "Twelve dropdowns" is one pattern applied twelve
   times; "five helper imports" is one small function. Separate the genuinely novel surfaces
   (upload state machine, portalled composer, a new data grid) from the repeats.
4. **Probe the riskiest surface.** Timebox 30–90 minutes. The result replaces the prose estimate
   for that surface and often changes the whole range.
5. **Give a range plus the risk list.** Example shape: "Diff: 3 hours; gate-green: 5–6; reviewed:
   6–8. The two unknowns are the upload panel and the composer; if either fights, add 2–3 hours."
   No false precision, no single point estimate.
6. **Record actuals.** When the work completes, store planned vs actual per task type. Future
   estimates must use that ledger, not a fresh decomposition from the same prose.

## Prompt patterns

- "Given these N files and these distinct patterns, what can be finished in 90 minutes, and what
  remains?"
- "Compare this to the last similar task in this repo. How long did it actually take, and what
  made the difference?"
- "What would make this take three times longer? Name the specific surface."
- "Do not give me a single number. Give me the next checkpoint, the riskiest item, and the range
  if the risky item behaves."
- "This is my own work; there is no client, no scope negotiation, and no reason to pad for margin."

## Pitfalls

- **Do not sum worst-case per-step estimates.** That produces a consulting schedule, not a
  forecast. Sum the expected path and keep the risk list separate.
- **Do not price governance ceremony as product work** unless the owner requires that ceremony.
  A plan review, a C1 proof, and an independent reviewer are real work, but they are not the same
  unit as the code diff; report them separately.
- **Do not convert "this is small" into a demand for a smaller number.** Agree with the mechanical
  part; name only the specific tail that could extend.
- **Do not treat a plan's wave count as a duration.** Waves are review and commit boundaries, not
  effort units.
- **Do not defend a number that moved under pressure.** Say the first estimate used the wrong
  frame or unit, and give the corrected one.
