# Scoped runtime database-role plans

Use when a plan proposes a dedicated least-privilege database LOGIN for an existing application, especially to replace an admin-backed runtime credential while an RLS tenant role already exists.

## Investigation order

1. **Read the real launcher and database factory first.** Identify the runtime URL env/slot, migration/admin URL slot, tenant-context binding helper, role-switch helper, and any fallback behavior. A healthy endpoint proves only the current credential path.
2. **Inventory every no-GUC path before approving grants.** Enumerate real request handlers and background/startup work that open a DB transaction without tenant context:
   - Signup, password/email-code/passkey login, organization creation, account and active-context reads, invitation acceptance, and workspace compatibility paths. Trace each transaction from `engine.begin()`/session open through every read/write of forced-RLS tables (default chat/session rows are a common hidden dependency).
   - Application lifespan/startup work and background workers. A startup inventory/provider sync may write non-RLS control tables before the app yields; missing direct privileges fail startup before `/health` can answer.
   - Public and control-plane routes with ordinary request sessions and no tenant GUC. Their tables may not have RLS, but they still need exact allowlisted direct DML. Derive the exact table/operation manifest from handlers, repositories, endpoint contracts, and fixture observations; never widen to all tables in a schema.
   - Separate legal/warehouse lanes with their own URLs, engines, migrations, ledgers, and role-boundary exceptions. A control-plane runtime login must not receive legal-lane URLs or direct grants, and legal sessions that intentionally skip tenant role switching stay untouched.
3. **Inspect existing authority/helper roles before proposing reuse.** A restricted NOLOGIN authority helper is reusable only if its actual table/column grants, policies, and fixed function signatures cover the target operation. If it is scoped to unrelated tables or read-only authority resolution, extending it is a new migration/function/security contract, not a role grant.
4. **Check forced-RLS semantics, not just role attributes.** Direct DML grants do not bypass RLS. `SET`-only membership in the existing tenant role does not bind the GUC it needs. Table ownership does not bypass `FORCE ROW LEVEL SECURITY` for a non-superuser/non-BYPASSRLS role. `BYPASSRLS`, ownership, broad RLS weakening, or a hidden admin connection are not least-privilege fixes.
5. **Check migration/admin separation.** Runtime role must own nothing, be unable to run Alembic/DDL/create objects, and never hold migration-journal access. Keep the admin/migrate credential separate and out of runtime fallback paths.

## If forced-RLS no-GUC handlers exist

State plainly that the role/config-only design cannot work. Do not approve a plan that claims it will.

Smallest compatibility dependency to propose for a separate decision:

- **Preferred bounded slice:** after the handler has authenticated the user and resolved/authorized the active organization/project, add one reusable transaction-scoped helper that binds transaction-local tenant GUCs on the same connection and runs `SET LOCAL ROLE <existing-tenant-role>`, scoped to the affected forced-RLS reads/writes, restoring/scoping the login role for unrelated work. Cover every no-GUC callsite found in step 2 (including invitation and fallback branches) and add negative tests. This changes auth transaction behavior, so treat it as a separate auth/RLS contract decision, not an implicit part of role approval.
- **Alternative larger slice:** add a dedicated NOLOGIN authority owner with fixed `SECURITY DEFINER` functions (fixed signatures, `search_path`, `row_security`, no PUBLIC execute, exact runtime EXECUTE grant, restricted source tables) following an existing authority pattern; require a migration, app callsite changes, ACL tests, and separate design approval.
- **Reject:** `BYPASSRLS` runtime login, table ownership, direct DML on forced-RLS tables, broadening the existing tenant role, adding permissive no-GUC policies, extending an unrelated authority role, or silently retaining an admin connection.

## Required proof fixture

- Run only in a disposable PostgreSQL/CI lane or isolated database, never the shared development lane or workstation PostgreSQL.
- Use two distinct authenticated principals and URLs: a migration/owner principal that creates fixture roles/grants, applies migrations, seeds, and cleans; and the actual fresh runtime LOGIN configured into the application. Assert the principals/URLs differ. A test helper that assigns one admin URL to both runtime and migration env is not proof.
- Assert role attributes, exact membership options, exact object/column/function ACLs, denial of `SET ROLE` to owner/admin/authority roles, no DDL/migration-journal access, and direct forced-RLS denial. For tenant requests, assert `current_user` starts as runtime login and becomes the existing tenant role inside the bound transaction, then resets.
- Boot the real application through its lifespan/startup path with the runtime URL and no admin URL; exercise real HTTP application-pass flows (signup, login variants, org creation, account/active-context chat reads, invitation flow, public inquiry/scheduling, control reads, startup inventory sync) through real handlers. Include negative tests that removing a required manifest grant fails closed and cross-tenant/legal access is denied.
- A prepopulated SELECT, health endpoint, role-attribute inventory, or receipt from an earlier isolated port does not establish runtime adoption; name the gaps those checks leave.

## Revision and handoff rules

- For a requested revision, write the new `-vN.md` beside the reviewed scratch plan, preserve the prior version's bytes and digest, and report the new file's SHA-256 computed in a separate read/hash call after the write.
- Cite actual source paths/lines and note if a cited file has a pre-existing dirty worktree modification; use worktree line numbers when citing that file.
- Keep read-only design work read-only: no repo edits, role/grant changes, credential decryption, vault/project changes, or service restarts. State the original running app, migration/admin secret, and fallback path remain untouched.
