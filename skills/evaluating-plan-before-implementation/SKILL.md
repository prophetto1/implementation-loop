---
name: evaluating-plan-before-implementation
description: >
  Use when an implementation plan has been drafted and needs to be assessed before execution begins —
  both for functional completeness (does it cover the behavior and technical consequences required?) and
  for holistic quality (is this actually a good plan?). This is the pre-implementation gate that prevents
  executing a plan that is functionally incomplete or architecturally unsound. Trigger when the user says things
  like: "review this plan", "is this plan ready", "evaluate my implementation plan", "does this plan
  look right", "should we go ahead with this plan", "is this plan solid", "check this plan before we
  start", or any situation where a drafted plan needs approval before handing it to an implementer.
  Also trigger when a plan has been rejected and revised and needs re-evaluation, or when you suspect
  a plan may look complete but remain functionally or architecturally questionable.
---

# Evaluating a Plan Before Implementation

## Overview

A plan that follows the format can still be a bad plan. A plan with good ideas can still omit
material functionality or technical consequences. Both must be assessed before handing work to an implementer.

This skill is the pre-implementation gate. It sits between plan creation and plan execution in the
lifecycle, and it asks two questions in sequence:

1. **Is this plan functionally complete?** Does it cover the behavior, contracts, dependencies,
   risks, and verification needed to execute safely?

2. **Is this plan actually good?** Is the architecture sound? Is the API design sensible? Is the
   data model going to hold up? Are there risks nobody acknowledged? This is engineering judgment.

A plan must clear both checks before it's approved for implementation. Header fields, heading names
or order, tables, templates, metadata, exact counts, inventories, sentence lengths, and preferred
internal file or component organization never contribute to pass/fail. A functionally incomplete
plan cannot be approved merely because it is well formatted, and a functionally complete plan cannot
be rejected merely because it uses a different document structure.

**Announce at start:** "I'm using the evaluating-plan-before-implementation skill to assess this
plan for functional completeness and holistic quality before execution."

**REQUIRED READ:** Read this file in full before evaluating any plan.

## When to Use

- A plan has been drafted (by you, another agent, or a human) and needs approval before execution
- A plan was rejected, revised, and needs re-evaluation
- You suspect a plan looks complete but is functionally or architecturally questionable
- You want to catch problems before they become implementation problems
- The user asks whether a plan is ready to hand off to an implementer

## Finalization pass (Implementation Loop stage 3, attempt 3)

Normally the evaluator only reviews and never rewrites the plan: the builder gets two plan trials (attempts 1 and 2). If both are rejected with `REWORK`, the evaluator takes over on the finalization pass (attempt 3). On that pass `REWORK` is unavailable and you must finalize the plan yourself:

1. Edit `02-plan.json` directly in the run directory to resolve every remaining open finding and every partial/missing coverage row. Keep the stage-1 requirements and their `R-xx` IDs unchanged. This in-place edit is the authorized exception to "do not edit the author's artifact".
2. Compute the `sha256` of the finalized `02-plan.json` after your last edit.
3. Write `03-plan-review.json` with verdict `APPROVED`:
   - `evaluation.verdict` = `APPROVED`, `findings` = `[]`;
   - `evaluation.coverage` has a row for every `R-xx` with status `covered` (or justified `excluded`) and evidence pointing at the finalized plan;
   - `evaluation.priorFindings` dispositions every open prior finding as `addressed`, with evidence tied to your finalized plan (or why it is no longer a finding);
   - `evaluation.planHash` and `approval.planHash` both equal the new `sha256`;
   - `evaluation.counts.requirements`, `covered`, `missing` agree with the coverage rows;
   - `finalization: { "finalized": true, "editedPlan": true, "summary": "<what you finalized>" }`.
4. `note` and `ruleApplied` state that this was the finalization pass and summarize what you finalized.

The finalized plan is then returned to the builder for a cursory check; if the builder has no objections, implementation starts. You are approving work you finalized yourself, so make those edits carefully and keep the plan contract-valid.

## When NOT to Use

- You need to write a plan from scratch — use `investigating-and-writing-plan`
- You need to verify an inherited or stale plan — use `taking-over-investigation-and-plan`
- Implementation is already complete and you need to audit it — use `evaluating-implemented-plan`
- You want a plan-agnostic code review — use `blind-implementation-review`

---

## Phase 1: Functional Coverage Audit

This phase checks whether the plan exposes enough substantive information to implement and verify the work safely.
The standard is the functional and technical contract defined in `investigating-and-writing-plan`.
Document structure is irrelevant: coverage may appear under any heading, in any order, or in prose, lists, tables,
diagrams, or another clear form.

### 1.1 — Identify the artifact, then read it in full

Before reading for content, settle what you are reviewing: the plan's path, its
`sha256sum`, and its line count. A chat summary, a step list pasted from another
session, a design note, or your own earlier composition is not the plan. Reviewing a
summary produces "missing" findings that the real file already answers, and the author
correctly discounts the whole review. If the summary is all you were given, say that
explicitly, ask for the plan path, and do not issue a verdict on the file until you
have read it.

Read the entire plan before auditing individual sections. You need the full picture to assess
whether functional claims reference each other consistently.

### 1.2 — Audit intended outcome and architecture

The plan must make the following substantive information clear somewhere in the document:

| Check | Pass criteria |
|-------|---------------|
| Intended outcome | Concrete user-visible or system behavior is stated |
| Architecture | Key ownership, runtime, data-flow, and compatibility decisions are explicit |
| Technology context | Relevant technologies and existing system constraints are identifiable where they affect execution |

**Fail conditions:** The intended outcome is vague or missing. Architecture is only a restatement of the goal rather than a declaration of structural decisions. Material ownership or runtime boundaries remain implicit. Missing or differently named header fields are never fail conditions.

### 1.3 — Audit functional coverage

Each materially relevant functional surface must be covered concretely enough to implement and verify.
The heading name, placement, and presentation do not matter. Concrete prose is valid; vague prose is not.

#### Platform API

| Check | Pass criteria |
|-------|--------------|
| Endpoints declared | Every new/modified endpoint listed with verb and path |
| New endpoint contracts | Each has: auth requirement, request shape, response shape, touched tables/RPCs |
| Modified endpoint contracts | Each states: what changes and why |
| Zero-case justified | If "No platform API changes," the justification must survive scrutiny — does the feature truly need no new or modified endpoints? |

**Common functional coverage failures:**
- Endpoint listed in the table but no contract below it
- Auth requirement missing or stated as "TBD"
- Request/response shapes are too vague to implement or verify
- "Updates the upload endpoint" without saying what changes or why
- An opt-in response variation described only as "an explicit request header" is not a contract; require the exact endpoint/verb, header name and value, default unchanged response, `Vary`, projected field allowlist, and a parity test between old and new clients

#### Observability

| Check | Pass criteria |
|-------|--------------|
| Items declared | Every trace span, metric, and structured log listed |
| Each item has: type, name, emit location, purpose | All four fields present for each item |
| Attribute rules declared | Allowed and forbidden attributes stated |
| Zero-case justified | If "No observability," the justification must explain why the feature's runtime path is already adequately instrumented |

**Common functional coverage failures:**
- "Add tracing" without naming specific spans
- Metrics declared without specifying counter vs histogram
- No attribute rules (allowed/forbidden) stated
- Zero-case accepted without checking whether the feature's runtime path is actually traced

#### Database Migrations

| Check | Pass criteria |
|-------|--------------|
| Migrations declared | Each with filename, schema effect, and data impact |
| Data impact stated | For each migration: does it affect existing data? How? |
| Zero-case justified | If "No migrations," the feature must truly require no schema changes |

**Common functional coverage failures:**
- Migration listed without a filename
- "Adds a table for X" without specifying columns, types, or constraints
- Data impact not addressed
- Schema changes implied by other sections (e.g., new API endpoint writes to a table) but no migration declared
- Revision ID checked only against the current checkout's head; another active feature or
  integration branch may already own that revision

#### Edge Functions

| Check | Pass criteria |
|-------|--------------|
| Required work or justified zero-case | Needed functions are described with name/action/auth, or the plan's no-change conclusion is substantively justified |

#### Frontend Surface Area

| Check | Pass criteria |
|-------|--------------|
| User-visible behavior declared | The affected flow, states, permissions, and expected outcomes are clear |
| Runtime integration declared | Actual mount point, state owner, and backend contract are clear where material |
| Compatibility stated | Existing behavior or seams that must survive are identified |
| Zero-case justified | If "No frontend changes," the feature must truly have no UI impact |

**Common functional coverage failures:**
- "Add a new component" without stating what behavior it owns or where it mounts
- The frontend assumes a backend contract the plan never defines
- Loading, error, empty, permission, or success behavior is materially missing
- Vague descriptions like "update the dashboard" without identifying the affected behavior and integration seam

### 1.4 — Audit higher-rigor contracts (when applicable)

If the feature spans multiple layers, migrates an existing flow, preserves a compatibility seam,
or crosses user/admin boundaries, the underlying contracts are not optional even though their headings are:

- No-improvisation boundary for major product and technical decisions
- Locked product and ownership decisions
- Testable end-to-end acceptance behavior
- Complete platform API contract when multiple endpoints or auth boundaries are involved
- Operationally useful observability contract when observability is material
- Frozen compatibility seam where migration risk exists
- Explicit risks and accepted limitations
- Functional completion criteria

For each applicable contract, check:
- Is the underlying decision or behavior present?
- Is it specific enough to be verifiable after implementation?
- Does it reference concrete functional artifacts or conditions rather than vague outcomes?

For receipt/evidence, recovery, attribution, compatibility and fixture seams, check concretely:
- A receipt must be proven by a native result or fresh same-turn per-message nonce bound to exact recipient/registration/agent/run/stage/attempt/fence/session/turn/tool call; pipe writes, MCP flushes, queued results, generic ACKs and unrelated transcript lines cannot establish receipt. Require discard and wrong-turn/wrong-session/wrong-attempt tests, and per-message proof when one fetch returns a page.
- Cursor recovery must state its scope (registration/agent/run), advance only a contiguous confirmed prefix, retain fetched-unconfirmed items across later messages and restart, and persist pending idempotency keys — including pre-attempt claim and registration keys — before network mutation so an unexpired lease is recoverable by replaying the original grant. Specify which mutations are reconstructible without plaintext payloads and how interrupted local actions surface.
- Action attribution must distinguish messages merely available in a turn from grounded causal input: populate input_message_ids only from a native/observed link; record available context with its own provenance; cover a tool call before a peer message, an unrelated peer message, and failed/denied calls.
- Wire compatibility must pin exact response shapes for every configuration mode (legacy-only, new-only, mixed, neither); never fabricate a legacy target in a new-only response; test one-use grants across both paths and the neither-configured refusal.
- An acceptance fixture must name the real production-adjacent seam that supplies inputs while the production workflow still uses its old dispatch path, and label synthetic harness/inference evidence distinctly from deployed or live-model qualification.
- Feasibility probes of installed harnesses (for example ACP initialization) are not proof of the native tool/turn evidence; keep the actual tool-capture and hosted qualification gates open until observed.

### 1.5 — Audit tasks (if present)

If the plan includes implementation tasks:

| Check | Pass criteria |
|-------|--------------|
| Tasks identify the affected behavior and seams | No vague "update the service" |
| Tasks are executable | Dependencies and ordering are clear enough to perform the work |
| Verification is specified | Commands, acceptance steps, or other evidence show what success means |
| Tasks cover the full functional contract | No declared material behavior or technical consequence is missing from the tasks |

### 1.6 — Cross-reference consistency

This catches the most dangerous contract failures — functional claims that contradict each other:

- Does every endpoint in the manifest have corresponding tasks?
- Does every migration create tables/columns that the endpoints reference?
- Does every frontend integration claim reference a backend contract that exists in the plan?
- Do completion criteria reference things that are actually declared in the manifest?
- Do the plan's enumerated vocabularies agree in all three places — prose list, type union, and
  database CHECK constraint? Compare them mechanically. A status or role present in the migration
  but missing from the prose list (or the reverse) passes review and fails a constraint at
  runtime, and the plan is the cheapest place to catch it.

- **Every acceptance item must be satisfiable by the plan's declared scope.** When a DoD item
  claims a whole generated artifact or index is clean, count its entries/rows. A plan that
  creates two missing entries does not satisfy "no missing files"; narrow the item or make the
  cleanup its own act.

**A plan where the API section says one thing and the frontend section assumes another is
functionally inconsistent even if both passages individually look fine.**

### 1.7 — Baseline drift and collateral surfaces

A plan is a snapshot of the repository as its author saw it. Check whether the repository
moved underneath it, and whether the things it plans to remove have readers the author
did not see.

- **Diff the baseline against HEAD.** The plan names the commit it inspected. Run
  `git log --oneline <baseline>..HEAD` and `git diff --name-only <baseline>..HEAD`, then
  intersect the changed paths with the files the plan edits or deletes. Any commit inside
  that intersection must be reflected in the plan or explicitly reconciled.
- **Check every named edit target is tracked in HEAD, not merely present locally.** A repo can
  carry wrapper, contract-suite, or policy files through `.git/info/exclude`/`.gitignore`; a
  plan that says to modify those files has no tracked ownership. Run `git ls-files -- <paths>`
  and `git check-ignore -v <paths>` for every existing edit target, and treat ignored local
  files as out-of-scope custody rather than executable plan tasks (require a tracked
  replacement or an explicit owner ownership decision). Approve separable tracked slices only
  after confirming their paths are clean/absent and not ignored.
- **Diff the operational baseline against the live system, especially when another lane has completed a shared cutover.** Check the current selected config/catalog pointer, catalog hash, authorized process/PID tree, locks, receipts, and rollback custody. A plan layered on an accepted base plan can still cite that base plan's original hash/PID/pair as current after the base cutover has completed; its pre-adoption rollback target and stop/verify sequence must name the current selected pair and operator-authorized process tree, not the preserved historical backup. A clause that only rebases candidate hashes does not cure hardcoded stale stop/check/rollback steps. See `references/shared-cutover-plan-review.md`.
- **Check migration revision IDs across active refs.** A plan can be based on a head that a
  feature or integration branch has already replaced. Run `git ls-tree --name-only <ref>
  services/api/migrations/versions/ | tail` on every active branch and choose the next free
  revision after the final integrated chain, not merely after the current checkout. A plan
  that hardcodes a revision while adding a note telling the implementer to renumber later is
  not locked; report it as a finding.
- **Enumerate consumers before accepting a removal.** When a plan removes a route, a nav
  builder, a registry entry, a migration constant, or a config key, grep every reader —
  including readers added after the plan was written. A nav-building function is commonly
  the only surface for pages the plan promises to keep; deleting it de-registers them
  while the routes keep working, which is the kind of failure a route-level review misses.
- **Enumerate every enforcement site for a rule the plan removes.** A prohibition is commonly
  enforced in a store method, a route guard, a UI disable, and tests that assert the message.
  Removing one site leaves the rule live and can turn the intended response into a 500; grep the
  symbol and the error text across backend, frontend, and tests before accepting any removal.
- **Trace every executable verifier inside a harness body and its failure artifacts.** Updating
  the shared wrapper or primary helper is not enough: a post-body verification script can carry
  its own host/URL guard, and an evidence file written only inside the body disappears when setup
  fails; read the full call chain and require the plan to cover both the verifier and pre-body or
  failure-path metadata.
- **Check each verification command against the repository's harness.** A command the test lane
  rejects — wrong environment variable, a database the guard forbids, a helper the repo has
  retired — is a coverage defect even when it reads like a normal test invocation. Plans that
  copy a lock-file-plus-raw-pytest pattern fail the harness's disposable-database guard. Conversely,
  verify the workflow sets every opt-in enable variable the test checks: a test whose skip gate is
  an unset environment variable exits green while proving nothing.
- **Place a startup verification hook before the earliest database or network access it claims to gate.** A hook described as "after `configure()`" is too late if `configure()` itself opens or commits through the runtime datastore (for example orphan-session recovery). Read the real entrypoint and configuration body; require the verifier before every DB-touching startup step, or split configure, so the actual client check owns the failure receipt/classification and no raw configure error escapes before the hook.
- **When normal startup mutates shared data or starts workers, reject the normal API as the live-probe vehicle.** If `configure()`/lifespan runs recovery writes (`SELECT ... FOR UPDATE` plus commit), migrations, or starts background workers, a second normal process against a shared database is a write hazard. Require an env-gated pre-configure verification branch that never calls `configure()`/lifespan or starts workers/listeners and instead exercises the existing readiness handler in-process with the actual app engine/TLS client and layered session/transaction read-only guards. Define a dedicated launcher mode with no web/API/MCP spawn and no occupied-port preflight for live daemon ports, strip its gate env var from normal child environments, and prove the ordinary launcher contract separately with synthetic dynamic tests. See `references/database-role-plan-review.md`.
- **Make fixture parameters satisfy the validator under test.** If a helper explicitly accepts only one port or profile value, an occupied-port or failure test cannot inject a different temporary value unless the test path explicitly bypasses or overrides validation. Either test the canonical value with a sentinel while the owner helper is absent, or add a reviewed test-only injection path; do not write a test that is rejected by the validator before reaching the behavior under test.
- **Scope recovery and negative probes to resources the executor owns.** When another operator owns a live listener or helper (for example a shared management or vault forward), a plan's recovery test must not require that foreign resource to be absent or authorize stopping it. Require only the repository-owned helper/port to be absent and leave cross-shared absence proof to the owning operator's coordinated step.
- **For a frontend refactor or retirement in a governed repo, audit the rendered-state proof
  contract and its control plane before accepting the verification section.** A plan can list
  screenshots and still fail: the contract may require a proof record plus source manifest,
  every registered appearance for a shared token authority, a verification ID and close-phase
  gate env, and deliberate inspection of every capture. The control plane — not the plan's
  prose — owns the minimum coverage. Read the gate and control JSON, then check the plan names
  those artifacts and env vars explicitly. If the plan permits a `no-baseline` comparison,
  require it to state that the final post-change captures, source manifest and proof record are
  still mandatory; no-baseline settles only the comparison class, not the proof.
- **Check every registration point for a profile, enum value, or flag the plan adds.** A value
  added only to the dispatch switch is rejected by the parameter's `ValidateSet` before the
  command body runs; a repository may also keep byte-identical copies of the same runner that
  must both change. Grep the value's name across the whole script and its copies, not just the
  switch arm, and name every file that must move in the same commit.
- **Verify a few of the plan's "current state" claims.** Two or three spot checks settle
  whether the author actually looked: a named constant, a test's expected count, the auth
  entry point, the transaction helper. State which held as confirmed. Expect some to be
  right — a reviewer who assumes every unverified claim is wrong burns the author's time.
- **Cross-check the verification subset against the plan's own inventory.** A plan that
  enumerates fourteen modules needing a fixture change and then defines a focused lane that
  runs five of them cannot support its "expected: PASS after every fixture supplies a project"
  claim. Either the subset covers the inventory or the gate must be the full suite; say which.
- **Verify the stated referential-action direction before accepting a deletion order.** A plan
  that justifies ordering with "memberships must be deleted before the project" is wrong when
  that foreign key is `ON DELETE CASCADE`, and silent about the `RESTRICT` key that actually
  forces the order. Read the constraint definitions; a reversed rationale survives review and
  teaches the next editor the wrong rule.
- **For any destructive cleanup step, require the lane contract.** A one-time retirement or purge needs: the named connection variable, a refusal when pointed at a test or non-target database, dry-run default, and a durable audit record naming what was deleted. A plan that omits any of these is not safe to run against real data, however careful its guard list.
- **For multi-phase cleanup or shared-lock recovery, require one always-acquired lock and fail-closed external ambiguity.** Every public destructive phase must acquire the same run lock nonblocking; reject a lockless/`--lock-held` operator flag or token bypass. Validate only stable identity fields across phases (not an initial mutable state/digest), require independent catalog absence/terminal proof for each resource, and bind final receipt/state digests after re-reading under the lock. A Management API/DDL timeout is not rollback: leave the state pending/blocked unless an explicit settled response or catalog evidence proves ownership and outcome. If a disposable database is dropped before cluster-scoped roles/users, require the approved surviving connection and exact catalog query that proves identity and absence; password expiry and name-only drops are not deletion proof.
- **Count the implementations of every seam the plan names.** "Modify `persist_reply`" or
  "hook the handler" reads as one site and is often two: a websocket ingress and a
  server-owned runner can both persist the same kind of event, and a hook wired into one
  leaves the other path broken while the review reads clean. Grep every definition of the
  symbol and require the plan to name each ingress and the single boundary they converge on.
- **Verify the lane, not just its registration.** `git worktree list` can report a path that
  is not on disk, and a branch with zero commits ahead of its base is not approved work
  whatever its name suggests. Check the directory exists and run
  `git log --oneline <base>..<branch>` before accepting "use the approved worktree" as an
  executable step.
- **Trace generated-artifact targets before accepting "regenerate X".** A generator may write a
  tracked public mirror and an untracked canonical file, or re-add a path deleted from git.
  Check `git ls-files` and the generator's output constants; name which output is committed and
  which must be removed.
- **Name the test and generated-output collateral in the exact-path scope.** A refactor that
  changes component markup will break tests that assert source text or class names, and a build
  that regenerates style manifests or theme CSS rewrites tracked files. If the plan's C3 exact-path
  list covers only product components, the implementer's necessary test updates and regenerated
  configs become scope drift at close. List the `tests/**` files and generated outputs in the scope,
  or explicitly require the build to leave them byte-identical and the tests untouched. When the
  change removes a selector (`data-testid`, a heading role, a class), grep the entire e2e and
  component-test tree for it: a live-fixture layout spec on the same route is the usual miss, and
  the one spec the plan names does not cover it. A moved component can also break path-keyed
  baseline or audit JSON and docs even when every import and boundary check stays valid; grep
  the old path across baseline files, audit scripts, and docs and include the new-path entries
  in scope.
- **Diff every pre-existing dirty file the plan claims as its own.** A path can carry another
  act's changes. A plan that names paths rather than hunks will sweep cohabitant work into the
  commit; require hunk-level staging or a coordinated commit before accepting the scope.
- **Treat enumerated sets as drift-prone, and require set-based assertions.** A plan that
  states "the current destinations are five" or "the fixture has N routes" is describing a
  snapshot another lane can invalidate. Check the count against the branch the plan will
  rebase onto, not against main, and require tests to assert membership (a set) rather than
  a hard-coded ordered array — otherwise the second lane to land fails the first lane's
  assertion and the fix looks like a regression.
- **Classify every deletion at its mount sites.** Before accepting "remove the duplicate heading
  or component", open each mount site. A heading that is a focus target
  (`Ref<HTMLHeadingElement>`), names a subject (a file, issue, or routine), or sits in a tab panel
  is not a page-title duplicate; deleting it breaks a focus contract and tests the plan calls
  untouched. Count the true duplicate set yourself — plans both over-count panes and miss the
  route-file heading that really repeats the page name. Apply the same test to a global chrome
  change: an `<h1>` added to a shell header becomes a second h1 on every route that already renders
  one, including routes the plan declares unchanged.
- **Don't let a consolidation rename a page.** Before locking the surviving label, compare every
  surface that names the same page — rail, shell title table, context band, content toolbar. When
  they disagree, preserve the label users already see and change the table, not the page. A
  de-duplication that silently changes visible text is an unrequested product change; put it in
  the owner's decisions, not in the implementation.
- **Consolidate into the existing registry, not a parallel list.** When the change needs to know
  which routes own a behavior, mark the existing route/title/enum table with a flag. A second
  hardcoded pattern list recreates the duplicate-source-of-truth defect the plan exists to remove,
  and the two lists drift on the next route.
- **Close the already-provisioned path and the manual-row loophole.** A grant or bootstrap added
  only inside the create-if-missing helper never runs when the owner or row already exists, so
  existing installs stay broken; require the plan to name the heal path for an already-provisioned
  install. And if acceptance runs against a database that already carries a hand-created row, the
  proof is vacuous — require a fresh database or a code path that grants without the manual row.
- **Run acceptance in the runtime mode the product runs in.** A plan that proves itself through a
  development bypass — an auto-provisioned owner, fixture auth, an `internal_open` flag, a seeded
  database — can pass while the installed runtime still fails, because the bypass skips the very
  gate being fixed. Name the product mode and the exact runtime the acceptance uses; if they
  differ, the acceptance is evidence for the harness, not the product. If a check is labeled
  "signed-in", verify the active auth path: a dev auto-owner env (for example
  `DEV_LOCAL_ADMIN_EMAIL` with no session secret) makes admin APIs return the owner before reading
  cookies or bearer tokens, so an HTTP 200 proves the data path, not the session path; require a
  real login and fresh browser context or relabel the identity honestly.
- **Check that the first privileged actor can exist.** When a role is needed to grant the same
  role (host operator, admin, approver), trace the bootstrap: setup, first login, or an invariant
  derived from ownership. A grant API that requires an existing grantee is a deadlock on a fresh
  install, and a grant added only to the create-if-missing helper never runs for an owner who
  already exists. Also trace secret/bootstrap provisioning: if the launcher or candidate fetches
  the target secret before starting, it cannot serve the admin route that creates that secret;
  require an explicit dependency-free or SOPS-mode start for the named operator's transfer, then
  restart in the new mode.
- **For a new scoped override, name every consumer and fallback principal before approval.**
  Adding a per-environment or per-tenant project override changes more than the primary reader: a
  catalog/publisher or fallback cache may keep the old token or membership and fail or silently
  serve stale data; trace each consumer, verify its authorization on the new scope, and require an
  end-to-end refresh/render check. A publisher that aborts a whole snapshot on one failed metadata
  read must be explicitly covered. Require the cached-fallback proof in the degraded or recovery
  mode where live reads fail (for example transport stopped or explicit SOPS recovery), not only
  after a healthy start: exercise every selection and assert effective-ID-matched rows appear
  while mismatched or stale rows are suppressed. Also inspect every publisher/project-map
  structure that enumerates overrides: when adding one new override, require the map to carry
  every existing override and regenerate/assert existing rows and effective IDs, not just the new
  scope. A strict publisher drops omitted overrides silently.

- **Trace the effective database role, not only direct grants.** For a scoped-login or RLS plan,
  map the login role through every `SET ROLE` / `SET LOCAL ROLE` membership. A set-only membership
  in an existing application role inherits that role's blanket table and sequence ACLs when
  switched, including migration-journal tables and non-RLS/deferred tables; test negative writes
  through the effective role and require explicit revokes for journal or DDL ownership. GUC-based
  RLS policies trust client-set values, so a credential holder can set the tenant GUC after
  switching; the plan must not claim tenant containment against a leaked credential, only
  application-path isolation.

- **Trace every no-GUC database path before accepting a NOBYPASSRLS login.** Signup, login, session
  creation, organization/project bootstrap, startup inventory, public inquiry/webhook routes,
  platform/operator endpoints, and background harness/Celery paths may execute without a tenant
  GUC. Direct grants cannot satisfy FORCE RLS policies, and omitting grants breaks non-RLS tables;
  enumerate all such paths and require either an approved GUC + role-switch change, an explicit
  direct-grant manifest covering every dependency, or a separate credential. Never accept a claim
  that auth/bootstrap works using direct grants alone without tracing the actual reads and writes.

- **Separate the test migration/admin URL from the application runtime URL.** Test fixtures often
  bind both runtime and migration env vars to the same admin URL; reusing those tests proves the
  admin role, not a new low-privilege login. Require the fixture to set the application runtime URL
  to the new login while migration/admin remains on the admin URL, and require assertions on the
  app path's effective `current_user`/role behavior.

- **Prove normal launcher dispatch dynamically; a pure resolver plus static source assertions is
  not enough.** Run the normal entrypoint runner through injected fixture source and stub process
  factories: source resolves before any spawn, exactly the sanitized environment reaches both API
  and web, API readiness gates web, occupied-port preflight runs before spawn and leaves existing
  listeners untouched, and failures kill only owned children. Label fixture/stub proof distinctly
  from the live bounded API, which must use the same shared preparation with the actual database
  path.

- **Treat a shared management-screen alias as a separate owner-coordinated lane.** Before
  configuring an override, verify names-only that the old target view is empty immediately and
  stop on any existing named entry; add the real key only through the normal signed-in owner
  management action in a disposable candidate, never while the ordinary page serves a different
  config. Prove negative access to known original fixtures, Viewer no-write, all original non-Dev
  mappings, names-only fallback, cleanup, and paired config/catalog rollback; keep local or
  isolated candidate proof labeled as such and require one named operator for the actual shared
  pair write.

- **Do not accept "atomic" for a multi-file switch without a transaction mechanism.** Two
  independent files (such as an encrypted config and its cached catalog or pointer) cannot be
  replaced atomically by separate file renames; interruption between them leaves a mismatched
  pair. Require staged validation of both files, before/after hashes, a durable transaction
  marker, exact saved backup bytes, explicit rollback before any restart on failure at either
  step, and failure-injection proof after the first replacement. Require proof that the owning
  app and port are stopped and the old process tree is gone before writing, and include any
  ordinary code artifacts changed at the same boundary in the backup and rollback set.
- **For a dedicated database runtime LOGIN, demand the real runtime path, not role and endpoint checkboxes.** A NOBYPASSRLS login can have exact attributes, set-only membership in the existing tenant RLS role, and explicit non-RLS grants and still fail: signup/login/organization/account/invitation handlers may read or insert forced-RLS tables with no tenant GUC, and app-lifespan startup may upsert managed tables before `/health`. Require an inventory of every no-GUC handler plus lifespan/startup writes, an explicit per-object grant manifest, and an actual runtime-role fixture where migrations are authenticated under a separate principal and the real app boots and serves real HTTP bootstrap/read flows. A prepopulated query, healthy endpoint, earlier isolated port, or `SET`-only membership is not proof. If FORCE RLS blocks a no-GUC handler, approve only a separately decided compatibility slice (transaction-local GUC + `SET LOCAL ROLE` existing tenant role, or a new fixed security-definer authority contract) or reject the design; never accept BYPASSRLS, table ownership, direct forced-RLS grants, broadened tenant role, or hidden admin fallback. Treat the grant manifest as a required artifact, not a future promise: reject a reference to a nonexistent section or a generic "auth/bootstrap" list; require exact table/column/verb, function signature, sequence, and grant-option entries, plus explicit column-level revokes when preflight finds ACLs that table-level `REVOKE ALL` does not clear. Verify the transaction-local role/GUC helper wraps the full read and readback, skips cleanup SQL after an aborted transaction so the original error and outer rollback survive, and proves pool reuse; confirm nested sessions cannot overwrite validated IDs from an ambient request context. See `references/database-role-plan-review.md`.
- **Resolve the fixture lane against the repository's database policy before approving.** Name the exact hosted workflow, job, service container, and scratch-database guard when workstation Docker or loopback PostgreSQL is forbidden; separate that from the read-only owner/migrate preflight lane. Explicitly bootstrap cluster-global roles and the migration owner's required role/extension privileges rather than assuming a fresh database makes roles fresh or that a generic "CI only" claim is an executable lane. A local source/unit-test pass is not a database-fixture pass; never claim the fixture ran when only hosted CI can supply the lane.
- **Close the production packaging and activation boundary before accepting a release plan.** Name the runtime selector/flag and where it is configured in the deployment target, every image/archive/build input that must ship the new bundle, and both same-image and prior-image rollback mechanisms. Require an allowlist derived from actual build output (not a filename-pattern guess), evidence that covers all document/asset classes rather than one entry script, an exact pre/post activation route and API matrix, and a named durable receipt. Check build-archive scripts and pre-switch smoke, not only app source; a checkout-level test can pass while the signed image omits a package or the smoke only checks title text. For an exact-tree review, bind the verdict to commit tree, manifest tree and commit-diff path set, and recheck those identities at review close because the author can replace the candidate while you read it. See `references/production-release-plan-review.md`.
- **Give staged verdicts when downstream gates remain open.** When the plan explicitly holds provisioning or live proof behind an exact manifest, fixture, or owner gate, report the source/design verdict separately from the provisioning authorization, and state whether repo-only source/fixture preparation is safe without authorizing the blocked mutation. Do not collapse "source design is sound" and "role provisioning is approved" into one PASS, and do not invent a new owner approval gate when the recorded approval already covers the named scope.
- **For access-scope proofs, test denial against the existing protected stores the policy names,
  not only disposable control fixtures.** A throwaway control project proves cross-project denial
  in general, but acceptance must confirm known fixtures exist in each existing project the
  decision names (seed and clean up owned dummies where empty) and require permission denial there
  before moving real data.
- **Trace policy-shaped rules to their owner record before accepting the plan's account of them.**
  A plan that grants, removes, or preserves a role, gate, default, or bootstrap routinely restates
  the policy as fact. Locate the document that decided it — an owner-approved spec, a frozen plan
  with an approval hash, act evidence, or the decision register — and classify every rule the plan
  touches as owner-decided, documented mechanism, undocumented default, or contradicted. A rule
  with no record is an implementation choice, not an owner policy; a rule whose record exists is
  not the reviewer's to redesign inside this act. Report the undocumented ones as their own list:
  they are where a session silently becomes product direction, and the owner cannot approve what
  he cannot see. The register procedure and record sources live in the decision-memory service
  skill's policy-provenance audit reference.
- **Test the artifact the owner actually runs, not the checkout.** A repository dev server, a
  manually started process, and an installed controller/task can all answer the same port with
  different code and different state. Record the scheduled task's state and last result, the
  listening process's command line, and whether installed control files match the repo; accept
  the acceptance run only on the durable path the owner will use after a reboot.
- **When the installed artifact's schema and the checkout disagree, verify an exact installed-revision archive, not the checkout.** A read-only probe run from a newer checkout can fail on a migration-journal mismatch even when the installed service and stored dependency are healthy. Require an isolated Git archive of the exact installed commit, an overlay manifest pinning only reviewed probe/launcher/CLI files by path and SHA-256, and archived engine, readiness handler, and migrations left byte-identical; do not install newer application code or copy its migration directory. Bind a new receipt to the archive commit, overlay hashes, installed schema/head, and separately recorded checkout mismatch; preserve the prior failed receipt instead of overwriting it. Check whether the reviewed launcher forces a default project environment and specify the exact adaptation/proof that the child used the installed API environment/slot.
- **Verify the cited test body and the helper's real semantics.** Read the enclosing test: a line
  cited for "signed-up users are not operators" often lives in an unrelated test that creates the
  user through the store. When the plan locks a negative product rule ("signup never confers X"),
  require the assertion in the route test that owns that flow; a store-level test elsewhere is not
  evidence. Read the helper the plan says to reuse — an insert-only grant with a primary key, or a
  non-reentrant lock around the transaction, changes the task the implementer must perform.
- **Make every acceptance item a scoped count.** "Exactly one element renders the text X" is
  unsatisfiable whenever navigation repeats X. Require a scoped locator and a count an implementer
  can assert mechanically ("one `h1` inside `[data-testid=…]`"), and check that count against every
  rendered state, including detail panes that render their own heading.
- **Check every DML grant against the table a privileged helper reads its target from.** A plan
  that gives a scoped writer `SELECT, INSERT, UPDATE` on "the run schema tables" has quietly made
  its target table writable too: a `SECURITY DEFINER` writer function that reads the tenant,
  service id, or account from a run-meta row obeys an `UPDATE` on that row and redirects the
  privileged write to any other target. Require that table to be owner-written and SELECT-only
  for the scoped role, DML limited to the named working tables, no direct privilege on the
  protected table, a fixed `SET search_path` on every `SECURITY DEFINER` function, and
  `REVOKE ALL ON FUNCTION ... FROM PUBLIC` in the same transaction that creates it (PostgreSQL
  grants EXECUTE to PUBLIC by default). Validate the composed identifier length (prefix + run id
  ≤ 63 characters), not only the suffix regex.
- **For a monitor or scheduled-check proof, require stale-reading, retry and race rules.** Ask
  what the read API reports when checks stop or a reading ages — if the read path is frozen and
  computes no freshness, the plan must say so and capture one receipt between stopping the
  scheduler and cleanup showing the last reading with an old timestamp; a stale→unknown rule is
  a separate owner decision. Pin retry semantics: one probe per scheduled tick, whether a
  failure is recorded immediately or after a threshold, no in-tick retry or backoff unless
  stated, N consecutive failures producing N failed observations and one state transition, one
  recovery on the first healthy check. Replace "the API timestamp equals the latest
  observation" assertions with read-the-API-first then compare the newest observation at or
  before that read (or pause the scheduler for the compare); a live scheduler races the equality.

### 1.8 — Re-reviewing a revision

A revised plan is a new artifact, not a patched one. Re-review it in this order:

- **Confirm you are reading the revision.** Verify the supplied hash (`sha256sum <plan>`) and
  line count before anything else. Reviewing a stale copy is the one error nothing downstream
  can correct. Read the status line too: a plan marked superseded must not be executed — review
  the revision it names.
- **A plan that prints its own SHA-256 at the end is a circularity trap unless the footer is
  explicitly body-only.** A whole-file footer can never match the bytes that contain it. Accept a
  body-only footer only when it labels the exact prefix it hashes and the promoted sidecar hashes
  the frozen full copy; otherwise recompute after the last edit and make the sidecar the authority.
  Report a mismatch as a stale artifact, not as a typo.
- **If the hash is unchanged, report that and stop.** When the artifact hashes to the copy you
  already evaluated, the re-review is one line — same artifact, findings unchanged, hash and
  mtime as the evidence — plus the line targets the author still has to hit. Re-deriving the
  review from memory reads as a new assessment of work that was never done, and the author ends
  up fixing the same findings twice.
- **Close each prior finding explicitly**, naming the section that now resolves it. "Addressed"
  without a location is not a closure.
- **Re-scan the sections that changed** for contradictions with the unchanged ones. Fixes add
  constraints, lists, gates, and sequencing steps — exactly the material that collides with prose
  elsewhere. Two shapes recur: a vocabulary list that omits a value the CHECK constraint or type
  union adds, and a cutover sequence that forbids the very writes the pilot or acceptance steps
  require.
- **Re-run the cross-reference check on new material**: new endpoint bodies against the endpoint
  table, new types against the migration, new workflow steps against any embargo or freeze.
  Sections that already passed need no re-reading; every new sentence does.
- **Trace additive shared-contract changes to every strict consumer.** When a revision adds a field to a shared receipt, ledger, evidence schema, or classified record, grep for exact-key allowlists, terminal/status checks, fixture builders, tests, and frozen control-plane bindings before accepting "additive/backward-compatible." A new key can still be rejected by a strict parser or leave a terminal check reporting success while the new state is nonterminal; require an explicit consumer update plus named writer for frozen bindings, or a separate non-classified store.
- **When a correction file is bound to an unchanged base revision, verify both hashes and review only the replacement clauses.** Apply the correction as a patch: verify the base plan is byte-identical, read the exact replacement text, and treat explicitly superseded base wording as dead. Re-scan residual base references the replacement did not explicitly supersede for contradictions; cite the correction hash and replacement passage rather than re-auditing unchanged sections.
- **For an addendum to a frozen base plan, list every base acceptance gate not restated and confirm it remains in force or is explicitly superseded.** Addenda routinely omit negative TLS/refusal tests, page-load/fresh-context checks, or rollback and cleanup steps; dropping them silently turns a reviewed gate into an unverified assumption.
- **For TLS or connection-security gates, verify the actual client leg, not a backend diagnostic.** Behind a pooler or proxy, a backend `pg_stat_ssl` flag can be false while the client connection is TLS-active. Accept a gate only on exact client connection state (`psycopg2` `ssl_in_use` / SQLAlchemy driver connection info) plus exact database/role identity; require a read-only proof or targeted synthetic test proving healthy-client/inactive-backend accepted while missing/inactive client TLS is rejected before any operation. Normalize both candidate and configured X.509 SHA-256 fingerprints (strip colons, lowercase) before the pinned CA comparison; test exact and malformed/wrong forms and reject fallback to broad or system roots. Require a negative test through the same client driver with a wrong CA or hostname and a dummy credential that fails certificate validation before authentication; a vault HTTPS probe or backend diagnostic does not cover the application database driver.
- **State what the revision improved.** An author who closes findings accurately should hear it.
- **Verify the revision's own counter-claims.** A revision that answers a review can introduce a
  fresh wrong claim ("only five modules; the other uses the shared fixture"). Check each
  counter-claim against the code with the same rigor as the original finding — a correction that
  is itself unverified is worse than the gap it replaced.
- **Treat cited line numbers as pointers, not anchors.** Revisions shift the code they cite, and a
  plan can cite the right function at the wrong offset. Read the named function and confirm the
  behavior (the raise, the branch, the strip) rather than failing the plan over a drifted number;
  report the drift as a nit with the current line. A citation that lands in an unrelated function
  is a real finding.
- **Check governance artifacts that already reference the revision.** When implementation starts in
  parallel with review, an act header, frozen plan copy, or evidence directory may already exist.
  Confirm the act header's `plan_sha256` equals the artifact you are reviewing, that its approved
  scope matches the revision's, and that any `owner_confirmed` field matches what the owner
  actually said. A header asserting confirmation the owner has not given is a false governance
  record, not a formality.
- **Re-run the revision's named suites yourself, with the project's configured interpreter.** Use
  the repository's venv (for example `services/api/.venv/Scripts/python.exe` on Windows) rather
  than whatever `python` resolves to; a bare interpreter can lack pytest and make a working lane
  look broken. Record the actual counts, and say which lanes you did not run.
- **Walk the acceptance commands in order.** A procedure that demands a receipt "in the same
  process" while documenting two separate invocations is unrunnable. Mentally execute the
  documented steps against the harness and name the first one that cannot succeed; that is a
  material finding even when each step looks reasonable alone.

### 1.11 — Independent reviews of another session's artifact

When the plan/spec is authored by another live session:

- **Do not edit the author's artifact.** Write a separate `<artifact>-feedback.md` beside it (or in the designated review folder). The header records the reviewed path, sha256, line count, reviewer session, and verdict; state that the specification was not edited.
- **Wait for write stability.** An in-flight author can change the file while you read. Poll mtime and size until unchanged, then hash and read the complete file. Record the hash and line count in the review so a later revision can be distinguished from the reviewed copy.
- **Keep findings evidence-led.** Each finding names the section or file evidence, the consequence, and a concrete resolution; separate blockers from open questions. When asked to red-team the design, give attack path -> why the current design fails -> resolution -> minimal set to settle before implementation. State the threat model explicitly; same-user processes, ACLs, and credential stores are not a security boundary when agents can run shell commands under that user. When inspecting SOPS or protected configuration during a read-only review, print only explicit non-secret metadata (key names, project IDs, hashes, safe URLs); never dump a decrypted document or an opaque value blob, because a field with a benign name can contain nested credentials.
- **Review revisions in the same feedback file.** Mark the new hash and sections; add a status table for every prior finding (Addressed / Partially addressed / Open with section reference) and re-scan only changed sections for contradictions with unchanged ones. Preserve the original findings rather than silently rewriting them.
- **Compute every digest and keep the review artifact clean.** Never write a placeholder, speculative, or uncomputed hash into a feedback file; cite only hashes you actually computed or omit the hash. When the owner restricts edits to the named feedback file, append only there, confirm the authored plan is byte-identical, and report the post-write feedback hash.
- **Give conditional technical approval when only existing custody and live-fixture prerequisites remain.** If the corrected plan closes every substantive finding, state "Technically approvable conditional on ..." and consolidate the minimal named writer/fixture handoffs. Do not invent an additional permission gate or require a second approval beyond the existing owner/writer custody and exact live credential scope; list only what is genuinely not yet authorized and what exact live input remains. If the owner's current message already grants the boundary and names the operator or sole writer, treat that approval/designation gate as satisfied, record the receipt in the evidence handoff, and keep the implementation verdict separate rather than asking again.
- **A draft cannot authorize the scope it proposes.** A revision that adds paths, roles, scripts, or acceptance steps must identify the owner decision or existing named writer that already covers them; the plan's own prose is not a grant. Flag additions lacking a named grant and keep technical approval conditional on that custody, rather than implying the added scope is already approved.
- **Read parallel reviewer feedback when it exists** (for example an independent reviewer's notes beside another reviewer's), reconcile agreement and conflict explicitly, and do not report a finding as missed if the parallel review already covers it.
- **When a prerequisite-permission readback follows conditional approval, verify the specific evidence chain rather than reopening the review.** Read the corrected owner decision record, master register, prior provider receipt, and metadata-only preflight; cite the permission message identity, UTC time, selected profile path, and read-only status fields without exposing credential contents. Treat the decision as superseding stale "ownership unestablished" wording; do not add a new gate or claim fresh live acceptance from an earlier receipt.
- **Keep final handoffs limited to the exact scope the owner asked about.** Consolidate only the named writer custodial changes and exact live fixture/credential prerequisites still pending. Preserve the remaining acceptance limits explicitly (test-script scope, held candidate, fresh live run, separate out-of-scope browser/R2/hosted boundaries).

### 1.12 — STOP-WRITES and terminal evidence readbacks

- **A STOP-WRITES confirmation freezes only the exact files the reviewer owns.** Verify the candidate start and end manifests and the live files byte-for-byte, report the exact path, size, and SHA-256 for each, timestamp the confirmation in UTC, and state plainly that it does not reserve main, grant release approval, or speak for other writers. Separate files the reviewer may write (for example shared control plane/package/launcher/act header) from runner-owned paths whose hashes were only rebound in the control plane; do not imply authority over the latter.
- **Read baseline closure evidence by exact case IDs and keep result boundaries separate.** Parse the JSON case list and command-line node IDs; compare candidate before/after/source digests with the previously accepted focus evidence. Treat an earlier JUnit pass as historical evidence only and name the exact case it covers; a current attempt with malformed argv or missing terminal receipt is incomplete, not a pass/fail result. Report cleanup only from terminal receipts once truly terminal; never launch, retry, or touch the disposable database from a read-only review turn.

### 1.9 — Produce the functional coverage verdict

| Verdict | Meaning |
|---------|---------|
| **Functionally Complete** | All materially relevant behavior, contracts, dependencies, risks, and verification paths are covered with adequate specificity |
| **Functionally Complete With Gaps** | The plan is executable, but minor substantive clarifications remain that do not block implementation |
| **Functionally Incomplete** | Material behavior, decisions, dependencies, risks, or verification paths are missing or too vague to implement safely |

A plan that is Functionally Incomplete cannot be approved for execution. The missing substance must
be addressed first. Missing headings, preferred section order, tables, counts, inventories, metadata,
or task/report formatting never make a plan functionally incomplete.

### 1.10 — Comparing two candidate plans

When the owner pits two plans against each other — often yours against another agent's — review both
against this skill's conditions and answer the question he asked: which is more complete, and why.

- Grade both on the same axes: runtime depth (does the plan reach the dispatcher, decoder, and
  process layer, or stop at the registry?), connection lifecycle, source custody, verification
  evidence, rollback, and acceptance testability.
- Say plainly where the stronger plan is stronger and where your own artifact was wrong. Defending
  your plan, or grading on document structure, produces a useless comparison: the owner is choosing
  an implementation basis, not a winner.
- Separate scope differences from quality differences. A plan can be less complete because it covers
  less (a narrower pilot) and still be the better basis; say which kind of difference you are seeing.
- Do not merge the two documents. Recommend one and list the conditions it must still close.

---

## Phase 2: Quality Assessment

This phase is engineering judgment. The plan's functional shape is visible — now the question is
whether it's actually good. A plan can cover every material area and still propose the wrong
architecture, the wrong API design, or the wrong data model.

The evaluator must think like a senior engineer reviewing an architecture proposal, not an
auditor checking boxes.

### 2.1 — Architecture assessment

Read the plan's architecture declaration and the full manifest together. Ask:

- **Is this the right approach?** Given what the feature needs to accomplish, is the proposed
  architecture the simplest solution that works? Or is it overengineered? Or underengineered?
- **Are there simpler alternatives?** Could this be done with fewer endpoints, fewer migrations,
  fewer components? Is the plan building infrastructure that the feature doesn't actually need?
- **Does it fit the existing system?** Is the proposed architecture consistent with how the rest
  of the app works? Or does it introduce a "second way" of doing something that already has an
  established pattern?
- **Will it hold up?** Not at infinite scale — at the scale this project will actually reach in
  the next 6-12 months. Are there obvious bottlenecks or design decisions that will require
  rework soon?
- **Is the scope right?** Is the plan trying to do too much in one pass? Or too little, leaving
  critical pieces for "later" without a plan for later?

### 2.2 — API design assessment

For each declared endpoint:

- **Is the resource model right?** Are the endpoints organized around the right entities? Or are
  they awkwardly shaped — an endpoint that does too many things, or endpoints that split a
  natural operation into unnecessary pieces?
- **Are verbs correct?** GET for reads, POST for creates, PATCH/PUT for updates, DELETE for
  deletes. An endpoint that modifies data on GET is a design error.
- **Is the naming consistent?** Do paths follow the same conventions as existing endpoints?
  Plural nouns, consistent nesting, predictable structure?
- **Are request/response shapes clean?** Are they asking for the minimum necessary input? Are
  they returning useful, consistent responses? Or are there fields that seem unnecessary,
  redundant, or confusingly named?
- **Is auth appropriate?** Not just "is auth present" (that's Phase 1) but "is the auth
  boundary in the right place"? Could this endpoint's auth be more granular? Is it overly
  permissive?
- **Where does each key come from?** For every write, list the columns the persistence
  layer needs to form its keys — tenant, project, owner, operation receipt. If the request
  body does not carry one, the plan must say it is derived from the existing row and where
  that read happens relative to any lock. An unstated derivation makes the endpoint
  unimplementable without inventing an ordering the author never chose.
- **Is row scope derived by matching an authenticated identity to a free-text column?** If the
  rule is "a worker sees their assigned rows" and assignment is a hand-typed name on the row,
  the plan must state normalization (trim, case) and the no-match behavior. Without it a typo
  silently hides data from the only person supposed to see it, and no error is raised to
diagnose.

### 2.3 — Data model assessment

For each declared migration:

- **Is the schema design sound?** Are tables normalized appropriately? Are column types right
  for their data? Are constraints present where they should be (NOT NULL, UNIQUE, FK, CHECK)?
- **Will it perform?** Are indexes declared for columns that will be queried or joined under
  load? Are there obvious query patterns that will be slow against this schema?
- **Is the migration safe?** If this runs against a populated production database, will it
  succeed? Could it lock tables for too long? Could it fail partway and leave the schema in
  a broken state?
- **Is the data model extensible?** Not over-engineered for hypothetical futures, but reasonably
  accommodating of likely changes? Or is it so tightly coupled to the current feature that
  any evolution will require another migration?
- **Do composite foreign keys resolve?** A multi-column foreign key needs a matching unique
  constraint on the referenced columns; a primary key on `id` alone does not cover
  `(id, tenant, project)`. Confirm both the constraint and the scope columns with
  `select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid =
  '<referenced_table>'::regclass and contype in ('p','u')`. A plan can specify a composite
  FK correctly and still fail at migration time on a table nobody added that constraint to.

### 2.4 — Observability assessment

- **Is it useful?** If something goes wrong with this feature in production, would the declared
  traces, metrics, and logs actually help diagnose the problem? Or are they measuring the wrong
  things?
- **Is it complete?** Are there obvious failure modes that won't be visible? Timeouts, partial
  failures, auth rejections, data inconsistencies?
- **Is it proportionate?** Too little observability means debugging blind. Too much means noise.
  Does the declared surface match the feature's operational risk?

### 2.5 — Frontend assessment

- **Is the component decomposition sensible?** Are things split at natural boundaries? Or are
  components too large (doing too much) or too fragmented (unnecessary indirection)?
- **Is the API integration sound?** Does the frontend expect exactly what the backend promises
  to return? Are loading, error, and empty states accounted for?
- **Is the user experience coherent?** Does the flow make sense from a user's perspective? Or
  is it technically correct but awkward to use?

### 2.6 — Risk assessment

- **What could go wrong that the plan doesn't acknowledge?** Every plan has risks. A plan that
  lists none is not risk-free — it's risk-blind.
- **Are the accepted risks actually acceptable?** If the plan lists explicit risks, are they
  reasonable tradeoffs or wishful thinking?
- **Is there a rollback path?** If the implementation goes wrong, can the changes be reverted
  cleanly? Or would a failed deploy leave the system in a state that requires manual recovery?
- **Are there dependency risks?** Does the plan depend on external services, third-party packages,
  or infrastructure that could change, break, or be unavailable?
- **Is this scheduled or background work?** Identify the authorized consumer or runtime, the exact
  delivery and completion signal, and the crash/recovery boundary. Enqueue is not execution;
  sender-name or thread matching is not completion; advancing a schedule before the durable run
  exists is a skippable occurrence.

### 2.7 — Completeness assessment

- **Does the plan account for everything the feature needs?** Not just the happy path — error
  handling, edge cases, cleanup, logging, monitoring.
- **Are there implicit assumptions?** Things the plan takes for granted that may not be true?
  "The table already exists," "the user will always have a project," "this endpoint will be fast."
- **Is the acceptance contract actually testable?** Can you walk through the declared completion
  criteria and verify each one concretely? Or are some criteria vague enough to be declared
  complete without really proving anything?

---

## Phase 3: Produce the Evaluation

### Evaluation Content

Communicate the following substantive information in any clear form. Exact headings, order, tables,
verdict labels, and summary length are optional and do not affect the evaluation decision.

#### Plan Reviewed

State the plan path and a one-sentence summary of what it proposes.

#### Functional Coverage Verdict

State whether the plan is **Functionally Complete**, **Functionally Complete With Gaps**, or **Functionally Incomplete**.

If incomplete, list every material deficiency:

```markdown
### Functional Coverage Deficiencies

1. **Observability section missing attribute rules** — allowed/forbidden attributes not declared
2. **Frontend integration incomplete** — new UI is described, but its mount point and backend contract are not stated
3. **Cross-reference inconsistency** — `POST /storage/uploads` references `storage_reservations`
   table, but no migration creates this table
```

#### Quality Findings

Organized by severity, same pattern as blind-implementation-review:

**Critical** — Plan should not be executed until these are resolved:
- Architectural choices that will cause significant rework
- Data model designs that are incorrect or unsafe for production
- Missing material functional or technical decisions that hide important scope
- Security boundaries in the wrong place
- Cross-section contradictions that would cause implementation failures

**Significant** — Plan should be improved, creates real risk if executed as-is:
- API design that works but is awkward or inconsistent
- Missing error handling or edge case coverage
- Observability that exists but measures the wrong things
- Scope that's larger or smaller than it should be
- Risks that exist but aren't acknowledged

**Minor** — Worth improving but not blocking:
- Small substantive clarifications with a demonstrated effect on implementation or verification
- Low-impact maintainability concerns with a concrete technical consequence

Pure naming preference, task formatting, documentation layout, and style or convention differences
without a demonstrated functional or technical consequence belong only in Observations and must not affect approval.

**Observations** — Not problems, but worth the plan author knowing:
- Alternative approaches the evaluator considered
- Future concerns that aren't blocking but should be on the radar
- Patterns in the plan that suggest the author may have been uncertain about a decision

#### Alternative Approaches (when applicable)

If the evaluator identified a meaningfully different approach that could be better, describe it
briefly. This isn't about second-guessing every choice — it's about catching cases where the plan
went down a clearly suboptimal path.

Only include this section if the alternative is substantially different and defensibly better, not
just a stylistic preference.

#### Approval Recommendation

| Recommendation | When |
|----------------|------|
| **Approve** | Functionally complete, no critical or significant quality findings |
| **Approve With Notes** | Functionally complete, no critical findings, significant findings are noted but acceptable given constraints |
| **Revise — Functional Coverage** | Functionally incomplete — must address missing behavior, decisions, dependencies, risks, or verification paths |
| **Revise — Quality** | Functionally complete but critical quality findings — must address architecture, design, or risk issues |
| **Revise — Both** | Functional coverage gaps AND quality concerns |
| **Rethink** | Fundamental approach is wrong — plan needs to be reconsidered from the architecture level, not patched |

**Approve With Notes is conditional, not a soft pass.** Name the exact plan-text or scope edits
that must land before promotion; a false acceptance claim or an unresolved cohabitant-scope sweep
is a condition, not an observation.

End with a clear overall impression.

---

## Sizing the work (when the owner asks how long)

A plan review often ends with "how long will this take?" Do not answer with a single point
estimate produced by pricing each section of the plan. That is an inside-view decomposition:
it assumes sequential human work, ignores batching and learning, and usually prices the
governance tail as if it were product code. Read `references/task-size-estimation.md` for the
full model, and apply these rules:

- **State the frame first.** Owner-operator work (the owner bears the delay; minimize wall-clock,
  no vendor padding) and a client-facing quote (padding, risk premium, and scope protection can
  be rational) produce different numbers. Do not silently apply the vendor frame to the owner's
  own work.
- **Use a reference class, not a per-step sum.** Anchor on comparable work actually completed in
  this repo or on the owner's demonstrated throughput. If no reference class exists, say the
  estimate is uncalibrated rather than inventing precision.
- **Separate the units.** Diff complete, gate-green, independently reviewed, merged, and deployed
  are different milestones. The tail is often the majority; report which one the number covers.
- **Probe the unknown.** Spend 30–90 minutes on the riskiest surface instead of estimating it from
  prose. A probe is a better estimate than a decomposition.
- **If the owner pushes and the number moves materially, retract the first number.** A number that
  collapses under tone was a frame or inside-view estimate, not a measurement. Say which
  assumption changed and give the corrected range.
- **Never use engineer-days for agent-bench work.** Use agent-sessions or agent-hours calibrated to
  the actual bench, and do not multiply worst-case per-file estimates into a multi-week schedule.

---

## Execution Notes

- **Phase 1 gates Phase 2.** Don't evaluate the quality of an architecture whose material functional
  shape you cannot fully see. If the plan is functionally incomplete, say so and stop. The author
  supplies the missing substance, then you evaluate quality on the complete plan.
- **Be concrete.** "The API design could be better" is useless. "The `POST /uploads` endpoint
  accepts both `source_type` and `storage_kind` which appear to serve the same purpose — this
  should be one field" is actionable.
- **Don't rewrite the plan in the evaluation — unless the owner asks you to take over.** The
  evaluator's job is to identify what's wrong and why; drafting replacement sections mid-review
  turns assessment into authorship. When the owner explicitly says to take over and produce the
  next revision, that is a new assignment: write a new revision file beside the reviewed one, mark
  the old file's status line superseded in place ("Superseded by revision N — do not implement")
  without editing its body, keep the digest or hash sidecar in step, and add a revision-notes
  section that maps every blocking finding to the change that closes it. Never overwrite the
  reviewed artifact.
- **Prepare implementation contracts without editing before GO.** When the owner asks for
  pre-implementation prep while edits are held, return the exact file manifest, additive
  migration/DDL, endpoint/request/response contract, authorization/scope rules, test names,
  shared-file writes other owners must make, and actual conflicts/gaps. Do not touch product
  files until explicit GO; name the one-writer boundaries for concurrent repos/owners.
- **Separate code fixes from the review record.** When the owner authorizes fixing review
  findings in code before the author sees the review, leave the original finding text intact
  and append a resolution log: the code change, the regression test, the specification text
  still owed, and whether the fix is committed or only in the working tree. Do not let passing
  tests erase the finding or change a Revise verdict before the specification is revised; the
  author needs the defect and the closure side by side.
- **Lead with the defect, then the verdict.** When the owner asks why the change is needed at all,
  establish the current wrong behavior from code first — the duplicate render, the missing row, the
  403 path — with file and line, then state the verdict and the findings. The root cause is the
  owner's justification for spending; an evaluation that opens with process or document structure
  reads as auditing, not engineering.
- **Evaluate the plan that exists, not the plan you would have written.** Different engineers
  make different choices. A legitimate alternative approach is not a finding unless it's
  *substantially* better.
- **The plan's internal consistency matters as much as any single section.** A plan where the
  API, migrations, and frontend all tell the same story is more trustworthy than one where
  each section seems to have been written independently.
- **Acknowledge what the plan does well.** If the architecture is sound, say so. If the data
  model is well-designed, say so. The evaluator's job is accurate assessment, not just
  fault-finding.
- **Verify your own finding before filing it.** A finding that the plan contradicts the
  codebase is only valid once you have read that code path: the enclosing function, not
  a grep hit. Check what contains the call before asserting the plan is wrong. Retracting
  a finding costs a sentence; filing a false one costs the review's credibility.
- **Probe platform semantics before filing an API-behavior finding.** A claim about
  `fs::rename`, path resolution, or another OS API must be reproduced with a minimal
  runnable probe on the target host, not asserted from memory. If the author disputes
  with a probe, rerun it; if it holds, correct the review and record the correction
  rather than defending the finding.
- **Derive every count in a finding from full output.** A truncated grep or the head of a JSON list
  produces an absence claim ("the catalog stops at 5.2") that the author disproves in one command,
  and one false finding discredits the true ones. Re-run with a count or `len()` and state the total.
- **A newer owner decision outranks the document under review.** When a plan or a canonical
  record conflicts with a direction the owner has already set, report the record as stale and
  name the decision that supersedes it. Do not ask the owner to reconcile the two, and do not
  treat the older document as the standard the newer decision has to satisfy.

## What This Catches

- Plans that follow the format perfectly but propose the wrong architecture
- Plans with functional or technical gaps that would cause implementation confusion
- Plans where sections contradict each other
- Plans with unacknowledged risks that will surface during implementation
- Plans that overbuild or underbuild for the actual need
- API designs that are technically functional but poorly organized
- Data models that will need rework at moderate scale
- Observability that checks a box without actually being useful
- Acceptance criteria that are too vague to verify

## What This Does NOT Do

- This is not a plan rewrite by default. Evaluation produces findings; the author produces revisions — unless the owner explicitly hands you the revision, in which case follow the takeover shape in Execution Notes.
- This is not implementation verification. For that, use `evaluating-implemented-plan`.
- This is not debugging. If the feature is already built and broken, use
  `comprehensive-systematic-debugging`.

## Skill Family

| Skill | Timing | Purpose |
|-------|--------|---------|
| `investigating-and-writing-plan` | Before build | Create and lock the plan contract |
| `taking-over-investigation-and-plan` | Handoff/recovery | Verify and re-lock an inherited plan |
| **`evaluating-plan-before-implementation`** | **Before execution** | **Assess whether the plan is complete and good** |
| `executing-plans` | During build | Follow the approved plan |
| `evaluating-implemented-plan` | After build | Audit implementation against the approved plan |
| `blind-implementation-review` | After build | Plan-agnostic independent assessment |
| `comprehensive-systematic-debugging` | After failure | Find root cause including plan-reality divergence |
