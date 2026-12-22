# Database-Role Plan Review Notes

Use this reference when a plan introduces a restricted application LOGIN, changes RLS/auth transaction context, hardens a migration journal, or proposes a runtime-role database fixture. The review questions are evidence-based checks against repository source and SQL semantics, not document-format checks.

## Source audit

1. **Map every forced-RLS table and every no-GUC path.** Read the migration that enables/forces RLS and its policy expression. Grep application code for each table, including auth/session/signup/login/invite/account flows, app lifespan/startup upserts, public/webhook/scheduling routes, and control/operator reads and writes. A NOBYPASSRLS login with direct grants cannot satisfy FORCE RLS; a direct grant manifest cannot substitute for tenant context.
2. **Check the actual route transaction context.** Trace the route dependency and middleware chain: a tenant ContextVar bound by one dependency can leak into a nested SQLAlchemy Session created on the same connection. Verify every call site against source; do not infer that an auth route has no GUC from its name. Confirm the helper binds validated internal UUIDs from database lookups, never public IDs, request text, headers, or token text.
3. **Confirm the helper wraps the whole target operation.** For an insert followed by a readback or a join to a non-RLS table, the scope must cover both the write and readback. Check that each helper-adjacent membership/condition query either runs inside the scope with an intentional role or has exact direct non-RLS grants.
4. **Verify transaction-local role switching and error cleanup.** `SET LOCAL ROLE` and `set_config(..., true)` belong inside an existing transaction on the same connection. If the transaction is aborted by SQL error, do not issue cleanup SQL that masks the original exception; propagate it and let the enclosing transaction rollback clear transaction-local state. On a usable transaction, restore the login role and clear both GUCs. A pool-size-1 test must cover success, handled error, failed insert, and rollback; assert `current_user = session_user` and empty/null GUCs on the next checkout.

## Effective privileges and journals

- Trace the login role through every `SET ROLE` / `SET LOCAL ROLE` edge. A `SET TRUE, INHERIT FALSE` membership in a tenant execution role still exposes that role's table, sequence, and journal ACLs when switched. Test negative writes through the effective role, not only direct login grants.
- A migration journal is a control table: if an application runtime role must read it for readiness, grant only the direct read required by that readiness path and test that the login role's direct select works while `SET ROLE` to the application role fails writes and DDL. Revoke `ALL PRIVILEGES` from `PUBLIC`, the application role, and the runtime role as applicable, then re-read ownership, membership paths, grant options, and `aclexplode`/`has_*_privilege` results.
- Table-level `REVOKE ALL` is not a guarantee against column-level ACL entries. Preflight for column privileges; if any exist on the journal or other protected table, include explicit column-level revokes or stop provisioning.
- Check default privileges separately. `ALTER DEFAULT PRIVILEGES ... GRANT ... TO app_role` can re-grant future tables or a recreated journal after hardening. Require a named post-migration recheck, or a separate approved default-ACL change; do not treat the current table revoke as permanent.
- Preserve migration-owner capability. A non-superuser owner/migration principal must still run migrations and update the journal after hardening; verify the role attributes, role-admin memberships, and extension privileges it needs. Conditional legal/auxiliary journals need read-only existence/ACL checks and, if present and effective roles can write them, the same deny pattern without widening the legal lane.

## Exact grant manifest requirement

Reject a plan whose manifest is only prose, a section reference that does not exist, or "minimum verbs observed by fixture." Before provisioning approval, require a concrete manifest with:

- schema-qualified table and column names and exact verbs (`SELECT`, `INSERT`, `UPDATE`, `DELETE` as exercised; no blanket `ALL`);
- exact function signatures with `EXECUTE` scope, if any;
- exact sequences and privileges, if any;
- role attributes, membership options (`ADMIN`, `INHERIT`, `SET`), grant options, schema `USAGE`/`CREATE`, ownership, and default-privilege state;
- journal deny/select SQL and any conditional legal-journal SQL;
- fixture assertions that compare actual effective privileges and role attributes to that manifest.

A plan that defers the manifest to a future preflight is safe only for read-only preflight and repo source/fixture preparation; it is not provisioning-ready.

## Fixture lane and workstation rules

- Read the repository's database-test policy before accepting a fixture. If workstation PostgreSQL or Docker is forbidden and the only allowed local lane is a coordinator-cleared shared test database, do not propose local role/DDL tests. The runtime-role fixture must run in the declared hosted CI workflow/job/service container with its scratch-database guard, or the plan must name an equivalent isolated database service owned by the repository.
- Name the exact lane: workflow and job, service container and image, lane environment variable, database/user/host, and the guard that rejects non-hosted execution. "CI only" without those details is not an executable fixture lane.
- PostgreSQL roles and extensions are cluster-global even when a scratch database is per-run. A fixture that needs a fresh runtime role and a migration owner must explicitly create/cleanup roles, grant required role-admin/extension privileges, and avoid collisions with roles pre-created by an earlier CI migration. Reuse an existing scratch-database fixture pattern after reading its setup and cleanup.
- Separate the read-only owner/migrate preflight lane from the fixture lane. The preflight can use a protected read-only transaction with names-only output and no DDL; it does not prove runtime-role behavior. Keep the shared live development database out of fixture seeding/reset/DDL unless the owner has explicitly scoped that mutation.
- Fixture evidence must boot the real application lifespan and route handlers, use distinct runtime and migration principals/URLs, remove admin fallback from the app environment, exercise the no-GUC auth/public/control paths, assert effective roles and journal denial, and restore environment state. A prepopulated SQL query, `/health` alone, or a local unit mock is not fixture proof.

## Read-only live verification against a shared populated database

Use this when a runtime-credential pilot wants to prove the real app SQLAlchemy/TLS/role/readiness path without authorizing writes or a second normal startup.

1. **Inspect startup for shared-data writes before accepting a normal API probe.** Read `configure()`, lifespan/startup hooks, and the stores they touch. If boot takes `FOR UPDATE` locks, terminalizes/recovery-writes active rows, runs migrations, or starts background workers, a second normal process against the shared database is a write hazard, not a read-only probe; reject it.
2. **Require a pre-configure verification-only path.** Gate it explicitly by env/receipt path before `configure()` and before importing/calling normal entrypoint configuration. It must never invoke lifespan/startup hooks, MCP threads, background workers, recovery, migrations, or data-dir/product writes, and exits nonzero with a scrubbed receipt on failure. Normal env-unset behavior must remain unchanged. Specify the exact receipt schema/failure classes and the allowlist/forbidden environment variables; strip the verification gate variable from normal full/api-only children.
3. **Use the actual engine and readiness handler in-process.** Create the engine through the app's real factory; if the factory caches by normalized URL, attach guards to that cached engine and assert a later factory call returns the identical guarded object. Mount the real readiness handler on a minimal FastAPI app and exercise it through in-process ASGI transport with no TCP listener or lifespan. Assert the handler's actual response shape (including any extra fields such as a service name), not a guessed subset.
4. **Layer and prove read-only defense fail-closed.** Connection setup must set psycopg2/SQLAlchemy session read-only/autocommit off; pool checkout must reject a non-read-only session; transaction begin must apply `SET TRANSACTION READ ONLY`; an assertion query must verify `SHOW transaction_read_only = on` before application queries. Unit tests must demonstrate guard rejection and that no write SQL is issued, plus prove no listener/worker/configure/recovery call occurs during the verification path.
5. **Keep negative TLS tests synthetic.** Use the same app SQLAlchemy/psycopg2 factory with local TLS fixtures and dummy credentials for wrong-CA and hostname-mismatch rejection before PostgreSQL auth bytes; never attempt a wrong-credential connection against live custody. Require raw client driver TLS state plus normalized role/database identity, not a backend diagnostic or `/health` alone.
6. **Extend the shared launcher contract for the probe mode.** Define the verification launch mode explicitly: no API/web/MCP spawn, no listener, no occupied-port preflight for ports already owned by live daemon processes, exact sanitized child env, and tests for both the verification mode and ordinary full-launcher synthetic dispatch. A mode name used only in an acceptance harness without a preparation contract leaves the live gate unimplementable.

## Verdict shape

When the plan has multiple gates, state separate verdicts: (1) source/design completeness and correctness, (2) early repo-only source/fixture preparation safety, (3) fixture execution lane and proof status, and (4) provisioning/live-authorization status. Put the exact manifest, fixture-lane, or preservation blocker at the stage where it bites, and keep existing approved scope distinct from implementation review.
