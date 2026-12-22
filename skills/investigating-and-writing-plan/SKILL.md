---
name: investigating-and-writing-plan
description: Use when you have a spec or requirements for a multi-step task, before touching code — especially when the API, data, frontend, and observability surface must be locked before writing tasks
---

# Investigating and Writing Plans

## Overview

Produce a canonical implementation plan only after repo reality, system seams, and required surface area are verified.

This skill owns deep internal investigation, contract locking, task writing, and the final plan-validity check before external evaluation.

**Announce at start:** "I'm using the investigating-and-writing-plan skill to verify repo reality, lock the plan contract, and write the implementation plan."

**REQUIRED READ:** Read this file in full before drafting. Do not rely on memory, samples alone, or a partial skim.

**Companion reference:** For route topology, draft/publish data models, import/rollback, least-privilege grants, and activation-gated readiness, read `references/plan-gate-hardening.md` before locking the plan contract.

**Companion reference:** When the milestone's deliverable is a bounded proof against a live system (a mailbox round trip, a relay restriction, a replayed webhook), read `references/bounded-synthetic-proof-plans.md` for the lane-proof recipe, fixture ledger, sequencing and evidence package.

**Companion reference:** When planning a checked-in disposable-database/API test lane, a shared test runner, a migration rehearsal lane, or a credential/evidence preflight, read `references/test-lane-plans-and-preflight.md` for content-bound candidate manifests, derived-input probing, exact-receipt cleanup with crash recovery and locks, full-collection classifier contracts, and content-bound check registration.

**Companion reference:** When planning a dedicated least-privilege database runtime LOGIN or reviewing RLS/auth adoption for an existing app, read `references/scoped-runtime-role-plans.md` for no-GUC path tracing, forced-RLS blockers, exact grant manifests, separate-principal fixtures, and legal-lane boundaries.

## Compact owner-review drafts

When the owner asks for a one- or two-page plan for review, do not inflate it into the full task-level contract yet. Mark it `Draft for owner review; not approved`, and cover the decision surface only: goal, topology, ownership and access, frontend/API surface, delivery sequence, acceptance, risks, and open decisions. Hold per-file task steps, code snippets, and TDD detail until the owner resolves the open decisions; then write the full implementation plan.

## Contract review closure (multi-document API/plan drafts)

When a reviewer returns findings across a spec, API contract, and plan, close these before re-hashing:

- Recount topology from the route table and repeat the same numbers in all three docs: operations, distinct paths, reads, writes. A stale write count beside a route table that contradicts it is a finding; derive counts mechanically.
- Cross-check every response field against the migration DDL. Missing persisted columns (for example acceptance criteria) survive prose review; fixed-width SQL `lpad(...,4,'0')` truncates IDs at 10,000 (`10000→1000`) — allocate the sequence once and pad to a minimum width. State where request/retry IDs live (event rows/receipts) and align claims/completions attribution fields with what the contract says they store.
- Verify the existing read helper's transaction behavior before claiming a snapshot read: a helper that only runs `pool.query` has no transaction and plain `BEGIN` is READ COMMITTED. Use a repeatable-read read-only helper or a single SQL statement for multi-row projections, and keep lock/receipt order identical in every doc (order lookup read → transaction → advisory lock → replay/conflict → row locks → checks/writes → response validation inside transaction → receipt → commit).
- Fence and version semantics: a fence is a concurrency epoch, not a secret; broad reads expose it, so shared static credentials cannot isolate sessions with the same actor ID. Promise only delayed-old-fence rejection; require active binding/session match when a real session credential exists. Require `expectedVersion` on non-commutative actions even with a fence (release/status/complete) to reject delayed intents after an intervening state cycle; claim response is the authoritative snapshot. Distinguish missing/malformed field (422) from well-formed stale fence (409); replay before state/version checks; canonicalize key casing and resource aliases before fingerprinting; validate the success response inside the mutation transaction before receipt commit; preserve caller cursor on empty event pages.
- Read the actual Dev launcher before planning a proof: a launcher may force a dev-auth bypass and strip worker/owner env, so unsetting a parent variable cannot reach bearer auth. Plan an isolated loopback process with explicit env; mint test tokens and browser-login credentials in memory (no plaintext credential file, no argv/output), derive the DB URL from existing owned config with exact host/project/role/CA validation, verify shared build output idle, and scope cleanup to the proof process/fixtures. Use a real Playwright owner session (ephemeral login cookie) or loopback-scoped owner Bearer for actual API-backed screens; tag fixtures via existing fields, keep only redacted records, and distinguish real screens from mocked page-chrome fixtures. In PowerShell use `pnpm.cmd` when `pnpm.ps1` is blocked by execution policy.

## Pre-plan readiness checks

When the owner says to investigate and come back before starting, treat the turn as read-only recon: do not create a plan file, edit the repo, or begin implementation. When the owner says a feature is independent of another active lane, keep the product scope separate but still map shared technical collisions (migration chain, shared entrypoints, governance/classification registries) as explicit coordination gates; do not merge the other lane's product scope into the plan or pause the independent feature for unrelated lane decisions. Report what you read, the current-tree conflicts (dirty shared files, untracked migrations, active lanes), baseline gaps that change the plan's shape, and numbered owner decisions with a recommendation and unaffected defaults. Name limitations in source access (for example a requirements page behind login) and the source you used instead. Ask for the go-ahead after the owner answers.

## Planning-only assignments and proof-first milestones

When the owner (or a coordinator relaying the owner) says "write the plan, hold code", the assignment has a narrower contract than a normal plan:

- **Probe third-party layout/constraint behavior before locking a visual plan.** When a plan depends on geometry or constraint semantics of a pinned UI library (resizable panes, nested splitters, gutters), build a throwaway standalone harness in scratch against the exact installed version, run it in a headless browser, and record widths, ARIA/keyboard behavior, pointer clamps, restoration, and page/console errors. Cite that measured result in the plan; do not reason from library documentation memory. For proposed screens requested by a handoff, label static mockups **illustrative** (not product captures), build them from the accepted baseline artifact whose path and SHA-256 you cite, crop assets correctly before compositing, and inspect them with vision before handoff. Name active file owners and the minimal post-handoff hunk instead of editing an owned header or shell file during planning.
- **One authorized artifact.** Create exactly the named path and nothing else. When the assignment is exact-path + revision + draft-only, do not create a hash sidecar or any companion file even if neighboring plans have one; report the exact SHA-256 in the handoff and leave existing approval bytes untouched. Do not amend the decision, direction or proposal files the plan supersedes; reconcile them in a table inside the plan ("superseded for the queue scope, its boundary rules carry forward") and state that the amendment is the owner's call. Rewriting the historical record to match the new plan destroys the evidence that the direction changed.
- **Every prerequisite that needs approval is named in the plan, not executed.** Test mailboxes, relays, tokens, credentials and runtime config go in a prerequisites table with an explicit "not this" column (not the production alias, not the prod credential, not port 587). The plan proves you know what the first approved step costs before anyone takes it.
- **Do not plan a dead control for a missing authority.** When a requested selector action (for example signed-in organization creation) has no existing authorized endpoint or role contract, trace the real endpoint/role gap and lock only the real working actions in the first patch; record the missing API/authorizer as an explicit pending owner decision for a separate approved revision. Never add a disabled placeholder, guessed authorizer, or unapproved API to make the spec look complete.
- **A milestone whose deliverable is a proof, not code, still gets a full contract:** numbered steps each with a pass/fail assertion, the exact producer and consumer seams under test, a data/custody boundary, an observability read (what is logged and where the failure is visible), a pass/fail evidence package naming what is redacted, and a rollback that revokes every credential it consumed. Bound it with a time box and state that it makes no availability claim.
- **Screen the evidence you inherit.** An existing receipt proves the channel it exercised and nothing else; say which gaps it leaves and refuse to let a later report cite it for the untested path.
- **Mark the draft `Draft for owner review; not approved`**, carry a revision id, and close the handoff with the exact identifier (SHA-256 of the file), the checks you actually ran, and the numbered owner decisions still open. Stop there; do not begin implementation because the plan is written.
- **When execution is blocked and the owner wants an alternative design, write it as a standalone addendum.** Keep it beside the evidence rather than in the frozen plan, key it to the frozen plan's digest, and state in it that it does not amend that plan. Each addendum revision carries its own digest and closure log; the approval bytes never change, so the alternative is what iterates.
- **Frozen review bytes get a bound correction set, never an in-place rewrite.** When the owner orders a reviewed plan revision preserved byte-for-byte but wants specific contract points corrected, create only the named corrections file bound to that revision's exact SHA-256, with exact replacement passages anchored to the reviewed sections/lines and all other text left untouched; do not touch prior revisions, approved plan/sidecar, source, fixtures, or other records. Return the correction file's exact SHA-256 and any remaining material contradiction/tradeoff; keep custody unapproved.
- **Fingerprint the declared candidate by file content, not porcelain status.** Separate the API evidence scope from the full feature-candidate source scope, hash every file's raw bytes in both at start and end, list every active owner who can write those paths, and treat another lane's visible hunks as a pending affirmative scope decision until the owner records include or exclude. A change to an already-dirty file leaves porcelain unchanged and silently invalidates a single-candidate claim.
- **A planned command gets its inputs from existing owned configuration; never invent new secret/env key names in a plan.** Derive alternate endpoint forms in memory from the existing owned credential, keep existing callers intact, and validate inside the known SOPS child environment with a booleans-only probe and no DB connection or config write. For disposable test databases, scope cleanup to exact per-run receipts with a per-receipt lock and fail-closed recovery; for evidence, require a final result receipt, full collection set, matching complete JUnit, exit-code consistency, and reason-aware expected-failure signatures. See `references/test-lane-plans-and-preflight.md`.
- **Focused revisions preserve every prior version and hash after the final write.** When a
  reviewer asks for a focused `vN` at a new named path, create that path only and leave the
  reviewed version untouched; report its SHA-256 and a numbered mapping of requested changes.
  Compute and verify the digest in a separate read/hash call after all writes have settled — never
  in the same parallel tool batch as edits to that file, where the hash can reflect pre-edit bytes.
  If the reviewer cites a different digest, report the on-disk digest and preserved prior-version
  state plainly rather than normalizing it away.
- **Unavailable proof is a hold, not a reason to bypass or overclaim.** When capture routes require
  sign-in and the current environment has no authorized synthetic fixture/identity, record the
  concrete fixture gap (`baseline-unavailable`) and hold final rendered proof pending that fixture.
  Do not use production/retired remote APIs, human accounts, DB/auth grants, secrets or process
  overrides to manufacture a run. If the reviewer permits source edits while proof is held, keep
  product checks and component/code-review evidence separate and never call the act complete.
- **Do not propose a heavier enforcement lane than the task authorizes.** When an app already has a
  build/test entry used by CI, plan a concise guard and an isolated scratch fixture test through
  that entry instead of inventing a new governance law, control-plane registration, workflow YAML,
  temporary allowlist or planted product-tree probe unless the repo's existing gate explicitly
  requires it. No staged partial commits where review forbids staging.
- **When review forbids staging or commits, write rollback as preimage custody.** Before edits,
  export per-file preimage copies and reverse patches outside the repository with SHA-256, record
  the base tree and unrelated dirty/untracked hashes, and restore only scoped files from those
  preimages. Per-wave commits are not a valid plan under a no-staging review; use index-based gate
  path selection only after scoped staging is explicitly authorized.
- **Protect user-verified dirty hunks as exact ranges, not only whole-file hashes.** When an act
  must edit a shared dirty file, record each unrelated dirty hunk's line range and text checksum,
  keep edits outside those ranges, and verify the hunk text is unchanged after the edits and again
  before handoff; never reformat the file. A whole-file preimage restores the dirty work only if the
  hunk itself was protected during normal edits.
- **Pin behavioural evidence to the artifact that will run, not to the newest checkout.** When the plan describes a deployed or pinned build, read the code at that build's tag and record its exact identifier (image digest or equivalent); then `git diff --stat <tag> HEAD -- <each cited file>` and re-read the differing files at the tag, because line numbers shift and semantics can drift while the release stays fixed. State in the plan which files were identical and which were re-read at the tag. Citations taken from HEAD while the artifact runs an older tag are a defect even when every line is true of HEAD. When that artifact is extracted to a disposable snapshot, verify the snapshot against `git ls-tree -r --name-only <ref>` (zero missing paths; generated caches are the only allowed extras) and hash-check sampled cited files against `git show <ref>:<path>` before relying on it — a command exit or file count is not completeness.
- **Read the parallel lane's shared contract before locking yours.** When another prepared lane is drafting identity, schema, or interface fields at the same time, locate its latest packet or source map first (workspace, shared decisions, or the lane's scratch directory). Consume its exact type names, field names, and enum literals; do not invent a parallel envelope or identity field. Put any necessary additive field or refusal-code change in a clearly labelled delta requiring that lane's or the director's concurrence, and align the rest to its contract.
- **Acceptance is binary, and each step carries its own state.** Record PASS with the artifact that proves it, FAIL (a recorded deviation is a FAIL), BLOCKED, or NOT RUN — never let a variance stand in for a pass, and never summarize FAIL or BLOCKED as "works". A test that fails only on a host assumption (POSIX PID 1 liveness, backslash escaping in an assertion, shell-script execution) is still a recorded FAIL for that check: state the mechanism and the separate behavior evidence, never relabel it PASS. An ambiguous observation that no approved policy resolves blocks the handoff: name the policy decision instead of inventing a mitigation for it.
- **A negative capability claim needs the inherited path read.** Before writing "X is not supported", read the class it inherits from and the helpers or mixins it includes, and grep the dispatcher that consumes it. A subclass-only grep produces confident false negatives on inherited filter, auth and validation behaviour.
- **Separate failure assertions by owning system and path.** Each failure test asserts the ledger, status or log owned by the system whose transport actually failed; never assert one system's ledger from another system's error. Distinguish an immediate synchronous rejection from an asynchronous bounce report the owning system may never record — testing one and claiming the other is how a plan's failure story turns out to be fiction.
- **Bound test plans to an isolated subject.** Send fixtures from the pinned builder or an isolated process rather than repointing a shared environment's settings, and send them from an identity the relay has verified to a recipient allowlist that physically cannot reach anyone else — a credential alone is not a boundary. Cleanup removes only artifacts the test created: no stopping shared services, no deleting shared volumes, mailboxes or sample records, and the redacted proof is retained for review.
- **Prove the lane's recipient restriction without sending mail.** Accept either documented lane rules or SMTP envelope negotiation that stops before `DATA` (`MAIL FROM`, `RCPT TO`, `QUIT`) against one designated owner-supplied deny address outside the permitted recipients. A `250` on the deny `RCPT TO` is a failed restriction, not a pass with a caveat, and no probe may attempt a recipient outside the permitted set. A provider's submission documentation rarely contains a recipient allowlist — treat "we will restrict it" as unproven until the lane answers for itself. A permanent 5xx (the provider picks `550` or `554`) is the valid refusal and is recorded verbatim; a `4xx` is a deferral, not a rule, and stops the run. Enabling SASL on that listener does not by itself require authentication: name the client-stage gate that rejects unauthenticated clients, and note that a `permit` ends only its own stage so the sender and recipient checks still run.
- **Establish every sender identity the framework will actually use, before the first fixture.** A composed message usually has more than one `From`: the application's mailer sender and the channel/product address a helper selects when per-inbox settings are enabled. One delivered alert proves only the identity that carried it, so probe each envelope sender separately and record both. Read the helper that chooses the sender rather than assuming the global setting applies.
- **Take replay and duplicate identifiers from the receiving system.** Builders and templates emit bodies, not transport headers: the `Message-ID` exists only after something composes and submits the message. Record the identifier the receiving mailbox actually stored, replay from that stored message, and treat a composer or relay rewrite as an observation — block only when no approved replay method carries the stored value.
- **Count the run cap inclusively and put the destructive case last.** A stated attempt budget covers refused and accepted probes as well as delivered fixtures; an uncounted probe is a budget breach. Order the steps so status, failure and recovery evidence is complete before any case whose ambiguous outcome would hold the handoff, so a HOLD preserves the completed PASS evidence instead of stranding it.
- **Corroboration is not evidence for the opposite outcome.** An existing record that documents a success cannot be cited as a failure test; if no recorded failure exists, say so and hand that assertion to a separately approved run outside the milestone's budget rather than depending on someone confirming the record from memory.
- **Verify external service/storage paths before locking them in a plan.** When the feature requires private object storage or another provider resource, inspect the owned SOPS/workspace configuration and source for the authorized Dev bucket/prefix/endpoint/credential before naming one. If absent, record the exact remaining prerequisite with the files checked and never invent a bucket, path, or secret name. Distinguish implementation verification from activation: a configured private object store is required for the real Dev storage proof and activation, while a restricted disposable storage adapter/fixture can verify application upload/download behavior, actor authorization, digest/idempotency and retry safety before activation; keep link-only artifacts working first. To list encrypted config key names without exposing values, decrypt through the existing SOPS flow and print only keys (for YAML `cut -d: -f1`; for JSON list keys in memory), never full decrypted output.
- **Record custody from the live shared checkout before reporting it.** Another agent may commit or stage while you work in the same checkout; re-run `git status` and `git log -1 --stat -- <your paths>` before handoff and report the observed commit/ownership split instead of an earlier snapshot. If a plan attachment lives on another session's claim (for example claim-scoped `planRefs`), do not mutate the claim or use the owner to force it; report the path/hash and the exact authorized claim-transfer/attach step. When another owner's dirty files sit in the same worktree, verify each cited path against the pinned commit (`git diff --name-only <pin> -- <cited paths>` empty) and cite it from the pin with `git show <pin>:<path>`; describe the working-copy state only as observed in-flight, never as shipped.

## The Rule

No implementation tasks until the plan can declare its full surface area.

If you cannot name the APIs, data changes, observability, frontend surface, ownership boundaries, and zero-change cases, you are not ready to write the implementation plan.

No major decision may remain implicit. The architectural shape of the work must be locked before implementation begins.

Use any skill, mcp, or read-only investigation needed to verify repo reality. A plan that cannot produce the required contracts, or whose claims do not survive the `Plan Validity Gate`, is not ready for handoff.

**Substance-only rule:** Plan validity depends on functional and technical correctness, completeness, risk, and verifiability. Header fields, heading names or order, tables, templates, metadata, sentence counts, exact inventory counts, and preferred internal file or component organization must not contribute to pass/fail. Exact names or paths matter only when they materially affect runtime behavior, compatibility, authorization, data integrity, deployment, integration, user experience, scope, or verification.

## Investigation Workflow

1. Read the intent source first.
   - Requirement doc, approved example plans, product notes.
   - Prefer intent docs before current implementation; use current code to verify reality.

2. Verify the live seams in code.
   - Which UI is actually mounted?
   - Which endpoint, table, or service is the current system of record?
   - Which compatibility path must survive during migration?
   - Which existing files already own the behavior?
   - For React/SPA state fixes, map component mount lifetime across route, tab and layout branches before naming the state owner. If the owner must sit above a conditional branch or in a clean file outside the active plan's allowed list (for example a stable layout wrapper), name that exact path, its observed hash and the dirty-file line-level overlap as an explicit owner decision; never assume the existing allowed paths cover it.
   - Before adopting a monorepo checkout as the plan baseline, run its contract/build gate. If it cannot run because governance files, dependencies, or generated state are missing, do not plan new work inside that checkout; declare a standalone lane or make the cleanup an explicit precondition task.
   - For database work, trace the actual runtime role grants, migration-ledger/fresh-bootstrap tests, and launcher env that make the schema usable. A table existing is not proof the app can write it. If the plan proposes a dedicated restricted runtime LOGIN, inventory real no-GUC auth/startup/public/control handlers and lifespan writes before accepting grants or tenant-role membership; a forced-RLS handler with no tenant GUC blocks a role/config-only design and needs a separately decided compatibility slice. See `references/scoped-runtime-role-plans.md`.
   - For a new slice in an existing API family, enumerate every gate that must admit the new surface before writing tasks: auth/request-policy error map, route-export contract test, idempotency receipt and version helper, runtime grant list and verify mode, hardcoded migration lists in bootstrap/DB test lanes, and browser/page-chrome fixtures. A feature can be correct in its new files and still return 405/503 or go untested because one registry or test lane was missed.
   - Which already-committed plans depend on the same seam, and do their field assumptions match the schema you are locking?
   - Read enough of every relevant file to verify each relied-upon claim in context. Search results, partial snippets, and inferred neighboring paths are not proof.

2a. Lock the compatibility, write, and authority contracts before drafting.
   - For scheduler/dispatcher cutovers, lock a durable per-run/per-item discriminator captured at creation (missing/malformed => legacy); a version/capability flag alone is not one, because in-flight items also carry it and need their legacy recovery. Prove readiness inside the production transaction and lock boundary from the actual run-now/tick/recovery paths; never accept caller- or fixture-supplied readiness or publish a pending/later-phase item early. Test duplicate ticks, rollback visibility, parallel same-phase joins, replay/expire, and unchanged legacy recovery.
   - Trace every field the new path requires from its normal production producer, not fixture SQL. If the normal create/update schema cannot declare it (for example required inputs) or an ambient value is currently a placeholder (for example a host working directory), name the additive contract and the existing authority seam explicitly; do not invent a second binding or let fixtures be the only producer.
   - Before proposing removal of a route, nav builder, registration function, or allowlist entry, grep every consumer. A single list/nav function is often the only surface that registers unrelated pages; deleting it silently de-registers pages the plan promises to keep.
   - For every write, name the persistence keys it needs: tenant/project, actor, target row, and operation ID. If the path does not carry one, require it in the body or state exactly where it is derived and where that read happens relative to locks. A body-only idempotency hash lets the same operation ID replay against a different target; bind method, path, project, target, and body.
   - If the current surface is edited by a person (Markdown, spreadsheet, form, helper command), say explicitly who loses that editing path. Do not convert an owner-edited workflow into a read-only API surface unless the requirement says so; make the first milestone include one editable record when edit is part of the product.
   - Map credentials to stable actor roles and reserve acceptance/decision authority explicitly. A shared admin API key is owner authority, not a worker identity; workers need their own credential and scoped actions.
   - For any service-to-service or agent credential, verify the whole authority chain before locking it: which middleware path prefixes resolve that credential, whether the target route's dependency accepts machine callers at all (a session-only dependency silently 401s them), the role→capability mapping and any single-assignment or fixed-roster constraint, the supervisor/bootstrap prerequisite, and where the token is provisioned and revoked. A task written as "mint a token" routinely hides a bootstrap chain and a one-principal-per-role slot collision; put both in the plan's task order instead of discovering them at run time.
   - When adding machine access to an existing endpoint family, check whether an existing human UI consumes the same routes through session auth. Prefer an additive, separately guarded route family over swapping the dependency — swapping it breaks the human caller, and a plan that names only the new caller never surfaces that regression.
   - When the new surface reads another product's records, default to a live read and name the availability coupling as an accepted risk. A synced copy is a second system of record: it needs reconciliation for status, correction, deletion and failed syncs, and it must be chosen deliberately, not implied by "the existing app shows the list".
   - For imports from human-authored sources, write a precedence table for headings/categories and a status-value mapping, fail loudly on unknown values, and re-derive counts from the actual source before locking them. Do not default unknown categories to a catch-all or trust a review's counts without checking the file. Enumerate every actual heading and anchor before freezing IDs: an unlabelled heading is a real category and needs an explicit mapping, and repeated Details anchors need a stable ordinal suffix to satisfy a unique source-ref index.
   - When an already-committed sibling plan depends on the same table or seam, reconcile field assumptions before implementation. A table with a similar name is not proof that it satisfies the other plan's ownership or tenant rules; record the literal compatibility decision instead of deferring the collision.

3. Lock the required plan contract.
   - Read the `Required Plan Contract` section in this file.
   - Cover every materially relevant functional and technical surface concretely, including verifiable zero-change claims where needed.
   - Match the level of substantive specificity shown in the embedded examples. Their headings, order, tables, and other formatting are illustrative only.

4. Add higher-rigor locking when the feature spans multiple systems or migrates an existing flow.
   - Locked acceptance contract
   - Locked platform API surface
   - Locked observability surface
   - Frozen seam contract for compatibility-sensitive paths
   - Explicit risks and completion criteria

5. Stop if any major decision is still implicit.
   - Unknown endpoint shape
   - Unknown mounted UI target
   - Unknown system of record
   - Unknown migration or observability impact
   - A material functional decision, dependency, risk, or verification path is still missing or ambiguous

6. Force the dependency cascade for every required capability.

   If the plan requires a capability that does not exist yet — tracing an untraced flow, diagnosing an opaque handoff, auditing an unrecorded decision — the plan must declare the full infrastructure chain to create it. "It doesn't exist today" is never a justification for "No changes."

   The cascade rule: **if a required capability implies a new owned runtime seam, the plan must also declare every dependency that seam requires:**

   - **API contract** — endpoints to create, update, or query the new seam
   - **Persistence contract** — tables or rows to store the seam's state
   - **Observability contract** — traces, metrics, and structured logs on those endpoints
   - **Caller surface** — frontend or backend code that invokes the new endpoints
   - **Verification path** — tests and acceptance criteria proving the seam works end-to-end

   A plan that says "No platform API changes" or "No observability" must survive this test: *does the feature require a capability that no existing traced runtime can see?* If yes, the plan is incomplete — it must declare the seam and its full dependency chain before any tasks are written.

   Common failure mode: a flow that goes browser → external service (e.g., hosted Supabase Auth) bypasses every traced runtime the app owns. The plan cannot say "No observability" just because the current code has none. It must create the observability surface.

   If investigation reveals that the feature's real owned backend/runtime seam does not match the default platform assumptions in this skill, the plan must state that inconsistency explicitly before task-writing begins. Do not force `platform-api`, database, or frontend work into the plan just because those are common defaults. Lock the actual owned seam first, then declare zero-cases for the irrelevant surfaces.

7. Turn the locked contract into TDD tasks.
   - Write executable tasks that make the intended behavior, affected seams, dependencies, and verification path clear. Task formatting, fixed duration, and commit cadence are not validity criteria.

8. Run the Plan Validity Gate.
   - Re-open this skill file.
   - Run the `Plan Validity Gate` defined below.
   - If the gate fails, revise the plan and run it again.
   - Do not hand off the plan for external evaluation until this gate passes.

8a. After review rejection or revision, keep the record coherent.
   - Add a revision section that names each blocking finding and where the plan now resolves it; do not append contradictory corrections under the old contract.
   - Re-check every skill reference, sibling plan, or summary that still describes the previous revision. A stale reference will make the next session repeat decisions the revision already changed.
   - Preserve exact source counts and source mappings only after re-deriving them from the current files; a reviewer's count is evidence to check, not authority.
   - When the reviewer is another agent session, treat its output as claims to re-derive, not prose to merge. Verify every load-bearing correction against the repo or the live system, then record each one as accepted (with what confirmed it), disputed (with the measurement that contradicts it), or unverified (with what would settle it). The sibling's confident wrong line enters the plan as fact if you copy it; the ones worth watching are overstated facts ("the app is down") and claims of things seen that a fresh check does not reproduce. Keep the prior revision beside the new one so the correction history survives.
   - Keep one closure log per revision, one row per finding, each pointing at the section that resolves it, so closure can be verified without re-reading the document. When a later revision supersedes an earlier row, mark that row superseded in place and name the newer log — two live statements that disagree are read as a defect, not as history.
   - Keep the document title and revision marker in step with the body. A title still naming an earlier revision is the first mismatch a reviewer reports.
   - Re-hash per revision and report the digest with the revision it supersedes; a revision without a digest cannot be matched to the bytes under review.
   - If the repository keeps a hash sidecar beside the plan (for example `<plan>.hash.json`), update its `plan_hash` and `approval_status` in the same edit; a sidecar pointing at the previous bytes fails the next gate.
   - Mark the superseded revision in place only when the owner has not ordered it preserved: change its status line to "Superseded by revision N — do not implement" and leave its body untouched. When the owner explicitly requires the prior revision preserved byte-for-byte for independent review, do not edit or mark that file at all; record its existing SHA-256 in the new revision's header and state there that the new draft supersedes it for review only. A file still marked "draft awaiting approval" will otherwise be implemented by a session that reads it first.
   - Write the revision notes as a mapping: every blocking finding, the section that now resolves it, and the owner decisions the revision resolves or leaves open. When consolidating duplicate surfaces, preserve the labels users already see and fold the new membership rule into the existing registry or table — a single-source consolidation must not rename a page or add a second pattern list beside the one it replaces.
   - Editing a long revisioned document: if an overwrite is refused because the file was last opened through a paginated view, write the new revision to a sibling path and move it over the target, or patch the specific spans. Retrying the same overwrite cannot succeed.

## Verification Command Reality

Before writing tasks, run or inspect the exact verification command. A command that loads runtime secrets but does not provision the disposable test database is not a test command. Name the repository's real entry point and expected output; if it cannot run, the plan is not ready.

For removal or relaxation plans, enumerate every enforcement site and call-site count. A route guard is not the only enforcement layer; stores, UI controls, and tests often repeat the rule. For migration plans, read the live head and sibling plans/worktrees, then choose the next free revision at implementation time. Distinguish the committed head from the working-tree head: a migration-head command such as `alembic heads` reads untracked migration files too, so compare it with `git ls-tree --name-only HEAD <migrations-dir>` and never chain a migration to another lane's uncommitted revision unless the plan names that lane's landing order. If the sibling revision is still untracked, pin the migration after it and add a commit gate that checks `git ls-tree --name-only HEAD <migrations-dir>` before the migration commit; do not touch the sibling file or commit ahead of it. In a shared dirty checkout, list which owned paths are clean and which shared registration files another act has modified; prefer extending an owned module over editing a shared entrypoint, and stop for coordination if a shared edit is unavoidable. When extending an existing FastAPI router that already carries a prefix, a separately included subrouter inherits that prefix; declare any new static subpaths inside the existing router before the dynamic `/{id}` route (or verify the mounted path with a route test) instead of assuming a clean sibling top-level path. If a required gate input lives in a shared dirty governance/classification file, name the coordination gate in the plan; never overwrite that file or cite an unrelated classified check to manufacture a pass. For destructive cleanup, require dry-run by default, separate runtime and test database variables, refuse test lanes, and require a durable audit record. When the plan changes an existing database schema and the repo ships a disposable local-cluster pattern (a script that boots a throwaway local PostgreSQL from pinned tool binaries on a free loopback port and removes it), prove the draft migration there from scratch space rather than against a shared credential database; name the repository's admission gates that must change (migration runner/ledger, runtime-role grant verification, hardcoded migration lists in database test lanes) and record per-check pass/fail with the PostgreSQL version and file hashes — see `references/test-lane-plans-and-preflight.md`. Before naming legacy wiring or client-state contract tests as acceptance, sample them read-only against the baseline: old contracts often already fail because they assert removed component names or superseded props. Record the measured baseline failure, exclude those checks from this act's acceptance, and do not repair them as drive-by work.

## Where to Look

Start your investigation at these locations. Read what exists before deciding what to add.

If these default investigation paths do not match the actual backend/runtime seam for the feature, call out the mismatch explicitly in the plan and pivot to the correct seam rather than silently inheriting the default scaffold.

| Area | Start here |
|------|-----------|
| Platform API routes | `services/platform-api/app/api/routes/` — every existing endpoint lives here |
| Platform API entry point | `services/platform-api/app/main.py` — router registration |
| Observability / OTel | `services/platform-api/app/observability/` — existing instrumentation |
| Database migrations | `supabase/migrations/` — chronological, filename-prefixed |
| Database schema (current) | Run `supabase db reset` or read the latest migrations to understand live tables |
| Frontend pages | `web/src/pages/` — top-level routes and page components |
| Frontend components | `web/src/components/` — shared and domain-specific |
| Frontend hooks | `web/src/hooks/` — data fetching and state |
| Frontend services/libs | `web/src/lib/` — API clients and utilities |
| Approved example plans | `docs/plans/` — use these to calibrate expected specificity |

## Quick Reference

| Area | Must be known before tasks |
|------|----------------------------|
| Platform API | Every endpoint added, modified, or consumed; new request, response, auth, and touched tables or RPCs; modified what and why |
| Observability | Every trace span, metric, and structured log; name, where, purpose; zero case justified |
| Database | Every migration; what it creates or alters; whether existing data changes |
| Frontend | User-visible behavior, actual mount points, state handling, backend integration, compatibility requirements, and materially affected ownership seams; not vague surface names |

## Common Mistakes

- Writing tasks before checking the mounted UI and actual system of record
- Treating "No platform API changes" or "No observability" as a shortcut instead of a verified conclusion
- Planning a migration without locking the compatibility seam
- Checking the schema but not the runtime grants, fresh-bootstrap/migration-ledger tests, or launcher env that make it usable
- Treating a passing fresh-database migration rehearsal as proof that a persistent dev or production database is migrated. Read each live ledger (`supabase_migrations.schema_migrations` or the project equivalent), compare every local migration file version and name, and check for an older out-of-order missing entry; distinguish manual dev application from CI/CD production auto-apply, and verify runtime privileges on new sequences as well as new tables.
- Copying a sibling plan's assumed columns into a new schema without reconciling the two plans
- Hiding scope in phrases like "update upload flow" or "add admin page"
- Locking an external or vendor action from its name instead of its handler: an endpoint called `toggle_*` may invert state when the named parameter is omitted, so the locked call is the verb plus the required parameter read from the controller (`POST …/toggle_status` with an explicit `status`), never the prose paraphrase. The same applies to the event names, signature headers and filter capabilities a plan depends on.
- Choosing a meaning for an ambiguous phrase in the brief instead of resolving it in source: when the brief says "the receipt link", read the producer and record both the interpretation and the fact that settled it, because the artifact the owner has in mind may not be sent at all and the first task would otherwise target something that does not exist.
- Writing browser-visible paths from the framework's route directory without checking the app's `basePath` or router auth wrappers; a `/inquiries` page can serve at `/admin/inquiries`, a public API path can back a sign-in-gated `/web/...` page, and legacy aliases may redirect into the auth branch. Read the router/page navigation and list the served URL plus auth state before naming acceptance steps or capture routes.
- Treating a repo-wide pre-existing `tsc` baseline as this act's typecheck or fixing unrelated donor diagnostics inside the act; record the measured baseline diagnostics and compare exact normalized records (file, line, column, code, message) while separately running the app's real component typecheck.
- Treating a machine credential as available because the role exists, without checking that the route's auth dependency, middleware prefix, roster size and supervisor requirement all admit it
- Assuming the samples are enough without reading the full reference file
- Handing off a plan before running the `Plan Validity Gate`
- Stating a `Plan Validity Gate` result as a conclusion while skipping its checks; the gate is an execution, not a section to fill in
- Making claims in the plan that have not been re-verified against repo reality
- Overstating certainty where the investigation only supports a weaker claim
- Treating search results, partial snippets, or inferred neighboring paths as proof without reading enough context to verify the claim

## What This Prevents

- Building against an endpoint that does not exist
- Instrumentation getting skipped because it was never named
- Migrating a backend flow while the UI still reads from a different table
- Scope creep disguised as implementation detail
- High-quality task structure built on top of an under-specified plan
- Plans that say "modify the upload flow" without specifying which files, which functions, or what the new behavior is
- Shipping code with zero observability because "we'll add it later"
- Plans whose documented claims do not match repo reality
- Plans that look structurally complete but are substantively wrong

## Required Plan Contract

Read this section completely before drafting. The plan must communicate every materially relevant functional and technical contract clearly enough to implement and verify. No exact header, heading sequence, table, template, or section placement is required.

The examples below are drawn from the approved user-storage implementation plan. They are not placeholders. Use them to calibrate the expected level of substantive specificity; their formatting is illustrative and non-binding.

### Header

Every plan must make the following clear somewhere in the document. The heading, placement, and presentation are optional:

- Feature name
- Goal
- Architecture
- Tech stack

#### Example

<!-- EXAMPLE START -->
```markdown
# User Storage Signup Verification Implementation Plan

**Goal:** Build the full signup-verification storage feature: policy-backed default quota for new users, quota-aware uploads and quota display in the authenticated product, and a superuser storage policy plus provisioning monitor so a new signup can be verified end-to-end.

**Architecture:** Keep `services/platform-api` as the runtime storage control plane and extend it with superuser-only storage administration endpoints. Move new-user quota assignment from the hard-coded `50 GB` literal in SQL to `admin_runtime_policy`, preserve the current `Default Project` provisioning flow, migrate browser uploads away from the legacy Supabase `ingest` edge path to `/storage/uploads`, and have storage completion write through to `source_documents` so the current assets/parsing UI continues to function.

**Tech Stack:** Supabase Postgres migrations and RPCs, FastAPI, React + TypeScript, OpenTelemetry, pytest, Vitest.
```
<!-- EXAMPLE END -->

### Objective

Every plan must state the implementation outcome in concrete terms. It should be narrower than the goal when the goal is broad, and it must not be replaced by architecture, task lists, or acceptance criteria. An `Objective` heading and any particular placement are optional.

#### Example

<!-- EXAMPLE START -->
```markdown
## Objective

Implement the storage signup verification slice so a superuser can set the default quota, a new user receives that quota at signup, the authenticated Assets page displays the quota, and uploads through the migrated platform path update the visible asset list and quota summary.
```
<!-- EXAMPLE END -->

### Manifest

The plan must cover every materially relevant functional surface below. A `Manifest` heading and any particular ordering are optional.

#### Platform API

Declare every endpoint that will be added, modified, or consumed.

For each new endpoint, lock:

- verb and path
- auth requirement
- request shape
- response shape
- which table, RPC, or service it touches

For each modified endpoint, lock:

- what changes
- why it changes

If there are zero platform API changes, state that explicitly.

##### Example

<!-- EXAMPLE START -->
```markdown
### Platform API

| Verb | Path | Action | Status |
|------|------|--------|--------|
| GET | `/storage/quota` | Read the authenticated user's quota summary | Existing - no contract changes |
| POST | `/storage/uploads` | Reserve upload slot and issue signed upload URL | Existing - add `source_type` and `doc_title`; require precomputed `source_uid` for `storage_kind='source'` |
| GET | `/admin/storage/policy` | Read the global default new-user storage quota | New |

#### New endpoint contracts

`GET /admin/storage/policy`

- Auth: `require_superuser`
- Request: no body
- Touches: `public.admin_runtime_policy`

#### Modified endpoint contracts

`POST /storage/uploads`

- Change: add `source_type` and `doc_title` to the request contract and require a precomputed `source_uid` for source uploads.
- Why: the current browser ingest flow computes a content-addressed `source_uid`, and the new platform upload flow must preserve that identity model so the compatibility bridge can continue populating `source_documents`.
```
<!-- EXAMPLE END -->

#### Observability

Declare every trace span, metric, and structured log that will be added.

For each item, lock:

- type
- name
- where it emits
- purpose

For each observability surface, declare allowed and forbidden attributes. PII (user_id, email, filenames, object keys) must never appear in trace or metric attributes. Structured logs may carry PII only when access is restricted to superuser-auditable paths.

If there is zero observability work, state that explicitly and justify why.

##### Example

<!-- EXAMPLE START -->
```markdown
### Observability

| Type | Name | Where | Purpose |
|------|------|-------|---------|
| Trace span | `storage.upload.reserve` | `services/platform-api/app/api/routes/storage.py:create_upload` | Measure reservation latency and over-quota failures |
| Metric | `platform.storage.upload.reserve.count` | `storage.py:create_upload` | Count successful reservation attempts |
| Structured log | `admin.storage.policy.updated` | `admin_storage.py:patch_storage_policy` | Audit old value, new value, and operator reason |

Observability attribute rules:

- Allowed attributes: `storage.kind`, `source.type`, `requested.bytes`, `actual.bytes`, `quota.bytes`, `used.bytes`, `reserved.bytes`, `limit`, `status`, `result`, `http.status_code`, `has_project_id`
- Forbidden in trace or metric attributes: `user_id`, `email`, `reservation_id`, `source_uid`, raw filenames, full storage object keys
```
<!-- EXAMPLE END -->

#### Database Migrations

Declare every migration and lock:

- filename
- what it creates or alters
- whether existing data is affected

If there are zero migrations, state that explicitly.

##### Example

<!-- EXAMPLE START -->
```markdown
### Database Migrations

| Migration | Creates/Alters | Affects Existing Data? |
|-----------|----------------|------------------------|
| `20260321120000_storage_default_quota_policy.sql` | Seeds `storage.default_new_user_quota_bytes`, adds `current_default_user_storage_quota_bytes()`, replaces `handle_new_user_storage_quota()` to read policy | No - existing users keep their current quota rows |
| `20260321130000_storage_source_document_bridge.sql` | Adds `doc_title` and `source_type` to `storage_upload_reservations`, replaces the storage reservation/completion RPC contract to carry that metadata | Yes - backfills safe values for pending reservations only; no quota rewrite |
```
<!-- EXAMPLE END -->

#### Frontend Surface Area

Declare the affected frontend behavior and implementation surface, including when relevant:

- pages, routes, and actual mount points
- components, hooks, services, or state owners whose responsibilities materially change
- backend contracts the frontend consumes
- loading, error, empty, permission, and success behavior
- for desktop surfaces: activation path (tray/hotkey/normal window), window lifetime (hide vs quit), and the shortest real user loop
- compatibility paths or existing user-visible behavior that must remain intact

Exact component counts, file counts, and preferred internal decomposition are not validity criteria. File paths are useful when known, but a different internal organization is not a defect unless it changes scope, ownership, integration, deployment, or observable behavior.

If there are zero frontend changes, state that explicitly.

Counts and file paths in this example are optional planning aids, not pass/fail criteria.

##### Example

<!-- EXAMPLE START -->
```markdown
### Frontend Surface Area

**New pages:** `0`

**New components:** `3`

| Component | File | Used by |
|-----------|------|---------|
| `StorageQuotaSummary` | `web/src/components/storage/StorageQuotaSummary.tsx` | `ProjectAssetsPage.tsx` |
| `SuperuserStoragePolicy` | `web/src/pages/superuser/SuperuserStoragePolicy.tsx` | `SuperuserWorkspace.tsx` |

**Modified pages:** `2`

| Page | File | What changes |
|------|------|--------------|
| `ProjectAssetsPage` | `web/src/pages/ProjectAssetsPage.tsx` | Add visible quota summary above the live assets workbench |
| `SuperuserWorkspace` | `web/src/pages/superuser/SuperuserWorkspace.tsx` | Replace placeholder panels with storage policy and provisioning monitor tabs |
```
<!-- EXAMPLE END -->

### Higher-Rigor Locking For Multi-System Work

Cover these substantive contracts when the feature spans multiple layers, preserves compatibility, or carries high drift risk. Their content is required when relevant, but the headings and order are optional.

Do not treat the underlying decisions as optional when the work crosses user/admin boundaries, migrates an existing flow, preserves a compatibility seam, or depends on exact operational behavior.

#### Pre-Implementation Contract

State that no major product, API, or observability decision may be improvised during implementation.

##### Example

<!-- EXAMPLE START -->
```markdown
## Pre-Implementation Contract

No major product, API, or observability decision may be improvised during implementation. If any item below needs to change, the implementation must stop and this plan must be revised first.
```
<!-- EXAMPLE END -->

#### Locked Product Decisions

List the decisions that must not drift during implementation:

- mounted UI target
- system of record
- admin surface location
- migration boundary
- compatibility ownership

##### Example

<!-- EXAMPLE START -->
```markdown
### Locked Product Decisions

1. There is one global superuser storage administration surface, not a per-user admin UI.
2. The superuser surface lives inside the existing `SuperuserWorkspace.tsx`, not a new top-level route.
3. The current app still reads user-visible asset state from `source_documents`. For this phase, `source_documents` remains the compatibility list spine.
4. The backend, not the frontend, owns the compatibility bridge from `storage_objects` to `source_documents` when `storage_kind = 'source'`.
```
<!-- EXAMPLE END -->

#### Locked Acceptance Contract

Write the end-to-end proof that determines completion. Use concrete user-visible steps and concrete expected states.

##### Example

<!-- EXAMPLE START -->
```markdown
### Locked Acceptance Contract

The implementation is only complete when all of the following are true:

1. A superuser can set the default new-user quota to `5 GB`.
2. A brand-new user signs up with a new email.
3. On the Assets page, the user sees `0 used / 5 GB total / 5 GB remaining`.
4. The user uploads a `1 GB` file through the migrated storage upload path.
5. The user then sees `1 GB used / 4 GB remaining`.
6. The superuser provisioning monitor shows that signup completed with no missing records.
```
<!-- EXAMPLE END -->

#### Locked Platform API Surface

When the plan spans multiple endpoints, user/admin boundaries, or contract-sensitive migrations, restate the API surface in a locked section so implementation cannot silently add or drop endpoints.

##### Example

<!-- EXAMPLE START -->
```markdown
### Locked Platform API Surface

#### New superuser-only platform API endpoints: `3`

1. `GET /admin/storage/policy`
2. `PATCH /admin/storage/policy`
3. `GET /admin/storage/provisioning/recent`

#### Existing platform API endpoints modified: `2`

1. `POST /storage/uploads` — add `source_type`, `doc_title`; require precomputed `source_uid`
2. `POST /storage/uploads/{reservation_id}/complete` — add `source_documents` write-through

#### Existing platform API endpoints reused as-is: `4`

1. `GET /storage/quota`
2. `DELETE /storage/uploads/{reservation_id}`
```
<!-- EXAMPLE END -->

#### Locked Observability Surface

When observability is material to the feature, restate the locked traces, metrics, logs, and attribute rules in one place.

##### Example

<!-- EXAMPLE START -->
```markdown
### Locked Observability Surface

#### New traces: `9`

1. `storage.quota.read`
2. `storage.upload.reserve`
3. `storage.upload.sign_url`

#### New metrics: `10 counters`, `4 histograms`

1. `platform.storage.quota.read.count`
2. `platform.storage.upload.reserve.count`
3. `platform.admin.storage.policy.update.count`
```
<!-- EXAMPLE END -->

#### Frozen Seam Contract

If the feature preserves or migrates a compatibility-sensitive seam, describe the seam explicitly and rule out tempting but wrong implementations.

##### Example

<!-- EXAMPLE START -->
```markdown
## Frozen Source Upload Contract

The current edge ingest flow computes `source_uid` before upload and the existing app depends on that identity model. The new storage upload path must preserve it instead of improvising a different ID scheme.

Do not implement this with `file.arrayBuffer()` for large browser uploads. A `1 GB` test file would force a painful full-buffer read in the browser.
```
<!-- EXAMPLE END -->

#### Explicit Risks Accepted In This Plan

List the risks that are intentionally accepted so they are not rediscovered mid-implementation as "surprises."

##### Example

<!-- EXAMPLE START -->
```markdown
## Explicit Risks Accepted In This Plan

1. Browser-side SHA-256 hashing remains acceptable for this phase because the current ingest path already computes content-addressed IDs client-side for browser uploads.
2. The app continues to rely on `source_documents` as the visible asset list spine in this phase; a future plan can remove that compatibility layer after the product moves fully to `storage_objects`.
```
<!-- EXAMPLE END -->

#### Completion Criteria

State the conditions that must all be true before the work can be considered complete.

##### Example

<!-- EXAMPLE START -->
```markdown
## Completion Criteria

The work is complete only when all of the following are true:

1. The locked API surface in this plan exists exactly as specified.
2. The locked traces, metrics, and structured logs exist exactly as specified.
```
<!-- EXAMPLE END -->

---

## Writing Tasks

Once the contract is locked, write executable tasks. Do not write tasks while any materially relevant functional decision, dependency, risk, or verification path remains unresolved.

### Task Granularity

Break the work into clear implementation and verification actions. Use TDD where appropriate, but task duration, numbering, headings, field order, and commit-message format are not plan-validity criteria.

Each task must still make the intended change and verification path clear enough to execute.

### Remember
- Name functionally significant files, seams, or ownership boundaries when known
- Describe concrete behavior rather than vague actions such as "add validation"
- Make each task runnable on its own: dependency installation, module declarations, and scaffolding belong in the task that first needs them, not a later setup task.
- Exact commands with expected output
- Reference relevant skills by name (do not use @ syntax — it force-loads files and burns context)
- DRY, YAGNI, TDD

## Plan Validity Gate

Before handing off the plan, answer these questions:

1. Is this plan accurate against the actual requirements and current repo reality?
2. Is this the strongest justified plan available right now?

You do not get to answer yes by intuition. You must verify it.

### The gate is executed, not written

The gate is a set of checks you run, not a paragraph you compose. Writing "every named seam was
read" or "accounts for the regression risk" into the plan while any check was skipped is a false
verification claim: the plan then passes review on structure and fails in implementation.

Collect the evidence for each claim before you write a gate result:

- For every new registry entry, read the consumer that dispatches on it. A registry module is not
the execution path, and an id the dispatcher does not know is a run-time failure, not a plan detail.
- For every route you name, read the mounted prefix in the router registration or a live request,
not the browser route. The two differ routinely, and the browser route is the one you have in mind.
- For every count or catalog claim, re-derive it from full output. A truncated query result is a
slice, not a total.
- For every verification command you name, run it or read its script and state which. If you could
not, write "not run" and do not claim the gate passed.

If any of those is missing, the gate has not been run — revise the plan and run it again.

### Required checks

#### 1. Requirement fit
- Does the plan fully answer the stated task?
- Does it solve the actual requirement, not a distorted version of it?
- Does it avoid hidden scope cuts or silent scope expansion?
- Does it state the concrete implementation outcome clearly, regardless of heading or placement?

#### 2. Repo-reality fit
- Do the plan's claims match the actual codebase?
- Are the named files, seams, routes, tables, services, and ownership boundaries real?
- Are zero-change claims actually true?
- Do functionally significant names, paths, and ownership boundaries line up with actual repo reality?
- If the source is a PR or commit snapshot, diff it against current HEAD and inspect deletions as well as additions; a source older than HEAD can remove later route registrations, middleware, or settings while implementing the named feature.

#### 3. Strongest-justified-plan check
- Did you check whether a better approach exists inside the repo and within the investigation scope required by this task?
- If this task explicitly required external or OSS investigation, did you complete it and record the result?
- If an alternative was rejected, is the rejection stated and justified?
- Is the chosen plan stronger than the visible alternatives based on the investigated evidence?

#### 4. Contract completeness
- Are all materially relevant functional and technical areas covered?
- Are major decisions explicit?
- Are the functional contracts, dependencies, and locked surfaces internally consistent?
- Does the document say exactly what the worker actually intends to propose?

#### 5. Handoff readiness
- Can this plan be evaluated externally without the evaluator discovering obvious omissions, false claims, overstated certainty, or unstated assumptions?

### Failure rule

If any answer is no, uncertain, contradicted, or weakly justified:
- do not hand off
- revise the plan
- run this gate again

### Pass rule

Only hand off the plan when both of these are true:
- the plan is accurate against requirements and repo reality
- no better justified plan is currently available from the investigated evidence

## Execution Handoff

Only hand off the plan after it passes the `Plan Validity Gate`.

When the plan is complete and approved, hand it to the implementer (human or agent) with:

1. The plan document path
2. A reminder to read the plan fully before starting
3. A reminder to follow the plan exactly — no improvisation on locked decisions
4. A reminder to stop and revise the plan if a locked decision turns out to be wrong
