# Plan Gate Hardening

Use this reference when a plan includes HTTP routes, a draft/publish data model, an import/rollback path, least-privilege database access, or activation-gated readiness. These are the checks a reviewer will run mechanically; do them before handoff.

## Route topology

- A framework's route sorter is authoritative. For Next App Router, run the installed sorter against the exact planned route set before writing DTOs, commands, tasks, or acceptance examples.
- A catch-all segment must be last. `/resource/[...slug]/publish` is unmountable. Use a read-only by-slug catch-all (`GET /resource/by-slug/[...slug]`) that returns the stable resource ID, then mount child actions under `[resourceId]` (`/resource/[resourceId]/publish`).
- Preserve user-facing URLs independently of the API resource shape; the reader URL does not have to match the mutation route.
- Add a route-contract test that enumerates the planned route strings, calls the framework sorter, asserts no throw, checks each route file's exported verbs, and fails if any catch-all segment has a child segment.
- After any route revision, reconcile the endpoint table, DTOs, command examples, task list, and acceptance steps in one pass. Stale paths are a gate failure.

## Draft/publish data model

- Keep stable identity, pointers, version, and import ownership on the page row. Put every publish-visible field (title, nav title, description, notice, section, topic, ordering, search order, render policy, provenance, Markdown) on the revision.
- A draft title/topic/order move must be invisible to the published tree, list, reader, and search until publish. Test the move before publish, after publish, and after restore.
- Enforce same-page pointers with a composite foreign key: revisions get `UNIQUE (id, page_id)`, and each page pointer is `(revision_id, page_id) REFERENCES revisions(id, page_id)`.
- Use a deferred constraint trigger or equivalent commit-time guard so a published pointer must reference a `published` revision and a draft pointer must reference a `draft` revision. Every read join must also include `revision.page_id = page.id`.
- Define pending-draft behavior on restore. Recommended: restore supersedes the pending draft and creates a new draft or published revision; never merge silently.
- Reserve old migrated/archive slugs, the empty alias, and any manual-only slug against API creation. The API must not reuse a legacy redirect or alias.

## Import and rollback

- The importer must use explicit filesystem snapshot functions, not mode-selecting read exports. A supposedly filesystem-only importer that calls `getDocsPage()` can switch to the database mid-run.
- Read each source once through the realpath/allowlist guard. Compute the source hash and the displayed Markdown from the same in-memory buffer; store both hashes. If the parser re-opens the file, a source change between hash and render can import mismatched provenance. Test a mocked second read with different bytes and fail closed.
- Record exact per-run effects: page slug, action, before/after published revision, before/after draft revision, before/after page version, before/after source hash, whether the page was created, and conflict code. Counts and a conflict JSON blob cannot reconstruct rollback state.
- Roll back an updated page by appending a **new restoring revision** copied from the prior revision and marking it published. Do not point the page back at a superseded revision; that violates the pointer-status guard. Mark the run's published revision superseded in the same transaction.
- For an inserted page, rollback should soft-retire it (clear pointers, set a retirement marker, keep revisions and audit), not delete it. Keep import ownership true for untouched rows so a later import can reactivate them.
- A reactivated page's prior published pointer was cleared when it was retired, so reactivated rollback must return to retired state with cleared pointers and supersede the just-published revision. It is not an updated-page restore.
- Make the retirement/reactivation cycle repeatable and test it: insert -> rollback retires -> re-import reactivates -> rollback retires again -> re-import reactivates. An owner/API edit must set import ownership false and make later imports skip; rollback must refuse drift instead of overwriting it.
- Make local-only and production targets explicit. Default dry-run; require an exact database-name confirmation; refuse non-loopback targets unless a separate production flag is set; keep credentials in environment variables, never argv or logs.

## Least privilege

- Revoke the docs objects from `PUBLIC`, `anon`, `authenticated`, and Supabase `service_role` explicitly after creation. Do not rely on default ACLs and do not alter global default ACLs for unrelated tables.
- Grant the runtime only the verbs it needs: SELECT/INSERT/UPDATE on pages and revisions; SELECT on aliases; SELECT/INSERT on operation receipts; SELECT on import runs/items. No DELETE anywhere; no UPDATE/DELETE on receipts; no runtime writes to import audit tables.
- Prove the effective matrix with the actual runtime role and a fresh bootstrap, including `has_table_privilege` false assertions for receipts/import tables and `service_role`. Do not touch other features' grants.
- Browser-authenticated writes need the existing origin policy tested for valid, wrong, and absent Origin. Bearer credentials may be exempt; session/basic credentials are not.

## Readiness and verification

- Do not add new tables or migrations unconditionally to an existing readiness array. Gate them behind the activation flag (for example, `DOCS_SOURCE=postgres`). Filesystem mode must stay healthy on a database where the new migration has never run.
- Test four states: filesystem before migration; postgres with missing tables/migration; postgres with an empty corpus; postgres complete. Name the expected ready/not-ready result for each.
- Name the exact working directory for every command. `pnpm --dir backend` from inside `backend/` points at `backend/backend`; run it from the repository root or drop `--dir`.
- Acceptance must build an isolated fixture from a candidate source snapshot, not serve the live checkout's `.next`. The disposable harness owns cluster creation, migrations, roles, import, env injection, isolated build, server startup, tests, and teardown.
- Pass generated passwords and API keys only through the child process environment. Redact them from commands, logs, and failure output. State that the harness never reads a deployed owner URL.

## Revision discipline

- When a reviewer rejects a revision, add a correction section that names each finding and the section that now resolves it. Do not leave contradictory old contracts in place.
- Reconcile every cross-reference after the revision: route table, file list, DTOs, command examples, tests, task list, acceptance, completion criteria, and hashes.
- Re-check the branch head before finalizing; concurrent commits can move `HEAD`. Record the implementation baseline and the current head separately when an unrelated commit landed after the reviewed baseline.
