# Synthetic dependency-injected verification

Use when an approved source-only slice requires tests with synthetic dependencies and forbids live vault, SOPS, TLS listeners, hosts, or secret values.

## Seams and production defaults

- Put replaceable seams at the I/O boundary: request/transport, CA file and X509 parsing, SOPS subprocess decrypt, and URL parse/derive.
- Keep production defaults pinned to the real `https.request`, `X509Certificate`, `spawnSync`, constants, and validated paths. Tests inject fakes and synthetic pins without network or subprocess calls.
- Do not weaken production default CA pins, paths, TLS options, or failure mapping to make fakes easier. Keep any test override in a scoped dependency or pure helper rather than changing the production validator's default.

## Security invariants that fakes cannot exercise

Pair behavior tests with source assertions for invariants such as:

- `rejectUnauthorized: true`, pinned `ca: [...]`, `agent: false`
- abort deadlines and response-size caps
- `windowsHide: true`, `encoding: 'utf8'`, `maxBuffer`, and no shell for subprocess readers
- no raw stdout/stderr or console logging in error paths

Match the exact source spelling or use a tolerant pattern; a regex written for one local formatting change can fail a correct implementation.

## Error redaction tests

Inject errors containing synthetic secret, password, token, CA, or response-body markers and verify `String(error)`, `error.message`, and `error.code` contain only the fixed code and none of the markers.

## Authored timeouts

When a test deliberately waits on a real deadline through an injected request, raise the test timeout for cumulative loops; otherwise the runner kills the test at the second case even though each call times out correctly.

## Read-only application probes and local PostgreSQL TLS fixtures

When an approved slice adds an env-gated verification-only branch to an application CLI:

- Dispatch on the gate env var at the top of `main()` before logging/argparse, `load_config`, or normal app-module imports. Validate mode, canonical target URL, pinned CA file hash/fingerprint, forbidden override env vars, and the safe receipt path before creating an engine.
- Use the real app engine factory with the same driver, install layered read-only guards (connect `set_session(readonly=True, autocommit=False)` plus `SHOW transaction_read_only` check, pool checkout rejection, transaction begin `SET TRANSACTION READ ONLY`), assert the cached engine is the same guarded object, then import the existing readiness handler and mount it on a minimal FastAPI app exercised with `httpx.ASGITransport` (no lifespan, configure, workers, recovery, listeners, or migration command).
- Patch every callable binding when faking: if the handler module did `from app.database import create_database_engine`, monkeypatching only `app.database.create_database_engine` does not replace `main.create_database_engine`; patch both and assert cached guarded identity.
- Validate receipt payload keys against the fixed schema in the writer so extra/secret fields cannot be emitted. Assert stdout is clean and stderr contains no URL/password/raw exception; do not require stderr to be empty when importing the existing app module emits unrelated logger INFO lines.
- A local TLS fixture for libpq/psycopg2 must speak PostgreSQL's SSLRequest preamble: accept TCP, read exactly eight bytes and require `struct.pack("!II", 8, 80877103)`, reply `b"S"`, then perform the TLS server handshake. Without the `S` reply libpq never starts TLS; the server sees `WRONG_VERSION_NUMBER` and the client reports `server closed the connection unexpectedly`, misclassifying the case as connection failure instead of `tls_rejected`. After the handshake, assert zero application/PostgreSQL protocol bytes for wrong-CA and hostname-mismatch cases.
- In a pytest tree whose conftest unconditionally validates `PDO_TEST_DATABASE_URL`, run pure synthetic tests with `--noconftest` when no conftest fixtures are needed, or pass a format-valid dummy URL that is never connected; report explicitly that no database connection occurred.

## Shared launcher read-only verification mode

When a source-only slice adds a verification-only mode to an existing dev launcher:

- Make the mode explicit (for example `launchMode: 'readonly-verify'`). Resolve the configured source first, then skip occupied-port checks and listener binds entirely for this mode; run no normal API, web, MCP, helper, migration, or worker child.
- Spawn exactly one child in the app directory with the pinned interpreter/project environment and exact approved argv (for example `uv run --no-sync --frozen python -m app.cli`); keep all credentials out of argv and environment dumps.
- Pass the verification receipt variable only to that child, at an absolute, nonexistent path supplied by the caller/harness inside its owned temp directory; validate absolute/nonexistent/control-character safety before spawn.
- Strip verification variables from every regular child environment even when inherited. For the verification child use a minimal whitelist (standard Windows/POSIX executable/path vars, validated database URL/mode, pinned uv environment, receipt path, bytecode/telemetry-disable flags), not a blocklist alone: provider keys, PostgreSQL vars, vault/bootstrap, SOPS/age, migration, foreign-database, and old verification vars must be absent.
- Real runner completion requires exit 0 plus a receipt matching the exact fixed success keyset and values. Reject missing/unreadable/extra-key/contradictory receipts and fixed failure receipts; keep failure codes redacted and never forward raw stderr/URL/password. The installed-command check and live child/receipt run belong to the separate live gate; source tests must not execute them.
- Keep injected factory seams at their declared arity (`startApi(prepared)`, `waitForApiReady(api, prepared)`, `startWeb(prepared)`); expose command/argv/cwd metadata through a pure spec helper plus real spawn factories, not undocumented extra arguments. Synthetic tests can inspect the helper while injecting one-arg spies.
- Occupied-port tests may bind an ephemeral `127.0.0.1:0` test socket and close it in `finally`; never probe or bind production/daemon/helper ports in source tests. Operator-helper source tests should import only pure validators/main-guarded modules, assert pinned profile/SSH/TLS/single-forward flags and absence of management ports via source assertions, and never call `run()` or bind the canonical port.
- If a later approved addendum supersedes an older task's file list (ignored local wrapper, stale local contract suite, local policy JSON), leave those files untouched; commit only the exact tracked paths and report omitted live/drop-recreate proof as source-phase limitations.
