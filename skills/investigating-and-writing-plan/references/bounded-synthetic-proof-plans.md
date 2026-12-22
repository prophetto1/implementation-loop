# Bounded synthetic proof plans

Use when a milestone's deliverable is a proof against live systems rather than code: one message must travel producer → channel → mailbox → reply, or one relay must demonstrate a restriction, without touching production data.

The plan is a contract with a start state, a closed budget, and a binary outcome per step. Everything below exists to keep a proof from silently becoming either a demo or a setup project.

## 1. Map the four roles before writing a step

| Role | What to lock |
|---|---|
| **Producer** | The real code path that emits the artifact (a template builder, an event serializer). Record its exact output shape — often body parts only, with no transport headers. |
| **Lane** | The transport that carries it, with its admitted identity, its restriction rule, and what the plan can demonstrate about that rule. Two lanes when a framework composes its own mail (application sender vs channel sender). |
| **Receiver** | The mailbox/inbox that stores it, plus the identifier the receiver assigns. |
| **Observer** | Where each assertion is read: provider response, stored headers, UI state, ledger row, structured log. A step with no named observer is not a step. |

Also name the artefacts that must survive untouched: shared environments, sample records, existing receipts. Cleanup later removes only what the run created.

## 2. Admit the lane before spending any fixture

A lane is admitted when the plan can show it enforces the recipient rule it claims. Two acceptable proofs:

1. **Documented lane rules** that name the permitted recipients and the refusal behaviour.
2. **Envelope negotiation with no message body** — `MAIL FROM:<sender>`, `RCPT TO:<recipient>`, `QUIT`. Never `DATA`.

Requirements either way:

- One designated, owner-supplied **deny address** outside the permitted set, and one permitted recipient, both probed in the same session.
- A `250` on the deny `RCPT TO` means the restriction does not exist. Record FAIL; do not downgrade it to a warning.
- Any **permanent 5xx** (`550` or `554`) is a valid refusal, recorded verbatim with its text; a provider is free to choose the code. A `4xx` is a transient deferral, not an enforced rule, and stops the run.
- No probe may attempt a recipient outside the permitted set, and the deny probe never carries content.
- Provider submission docs describe authentication, TLS and size limits; they are not a recipient allowlist. Absence of a documented rule means the lane must be probed, not assumed compliant.

Sender identities are separate from recipients. Enumerate every `From` the design will use, then probe each `MAIL FROM` against a permitted recipient. A framework that switches to its channel/product address under per-inbox settings has two identities; one delivered message proves only the one that carried it.

**Accounts are not a recipient policy.** A provisioned identity is deliverable, so three authenticated accounts do not mean three permitted recipients — the alert/notification identity usually has to be send-only. Express the rule as an allow map holding exactly the permitted recipient addresses plus a catch-all `REJECT`, evaluated first, with `mynetworks` empty and no `permit_mynetworks`: authentication grants submission, never delivery. Leave the send-only address out of the recipient map so its exclusion is structural rather than a special case.

**Enabling SASL does not require it.** A listener with `smtpd_sasl_auth_enable=yes` behind TLS still accepts unauthenticated clients unless something rejects them, so add a client-stage gate — `smtpd_client_restrictions = permit_sasl_authenticated, reject` — with `smtpd_delay_reject=yes` so the decision happens after `AUTH`, and `smtpd_tls_auth_only=yes` so no credential is offered in the clear. A `permit` ends only its own stage, so the sender and recipient stages still run; that is what makes the gate safe rather than a bypass. Assert that the permit appears in the client stage only, and that no alternate listener (port 25, a relay port) skips these stages — dump the service table and the listening sockets inside the container.

**Bind sender to login without a trailing reject.** `smtpd_sender_restrictions = reject_sender_login_mismatch` plus `smtpd_sender_login_maps` rejects a `MAIL FROM` that does not match the authenticated login; a matching sender falls through and the stage passes implicitly. Appending `reject` to that list rejects every *valid* sender and blocks the positive probes — the catch-all reject belongs in the recipient stage alone. A two-recipient allow map plus sender binding is **not** a pairwise sender→recipient matrix; state exactly which of the two you implemented instead of implying the stricter one.

Then assert the **effective per-listener** configuration on the service that actually answers the port (`postconf -P smtps/inet`, or the equivalent override dump), not the global default file, and prove every address against the map (`postmap -q` → permitted `OK`, send-only and deny `REJECT`).

**Count protocol attempts, not connections.** Each probe opens its own session; a second `MAIL FROM`/`RCPT TO` pair inside one connection is a second attempt against the budget. Say so in the plan, because it is the easiest way to spend an unnoticed extra attempt.

**Make "no outbound route" a topology, not a promise.** Put the mail, database and cache services on an `internal: true` network with no host bindings for the mail ports, and publish only the UI port on loopback. If the UI must be reachable, verify that the published port actually routes over the internal network and record which topology was used. Use the same hostname in container DNS and in the certificate SAN, with a locally generated test CA mounted into the disposable application containers and the fixture client and trusted through the runtime's CA path. Prove trust with both `-verify_return_error` and `-verify_hostname <name>`: chain validation alone accepts a certificate issued for a different name. Assert the listener's actual mode under the name that serves the port — implicit TLS on 465 needs `smtpd_tls_wrappermode=yes` in the effective per-listener dump, not merely a TLS security level. Mark the lane BLOCKED if trust cannot be established without rebuilding the pinned image. `verify_mode=none` converts a proof about a TLS lane into a proof about a plaintext one. Record the mail image tag and digest plus the config-file hashes before anything is created; a floating tag makes the run unreproducible.

## 3. Fixture ledger and inclusive budget

List every message the run will create, each with **one purpose** and a **distinct synthetic identifier** where identifiers drive association:

| Fixture | Direction | Purpose |
|---|---|---|
| primary alert | producer → receiver | the happy path and its association key |
| identical replay | receiver → consumer | dedupe on the stored identifier |
| new-identifier retry | producer → receiver | duplicate/ambiguity behaviour |
| agent reply | channel → visitor mailbox | outbound body and threading |
| visitor reply | visitor mailbox → channel | inbound threading |
| controlled rejection | channel → refused recipient | failure state on the owning system |
| recovery | producer → receiver during a bounded outage | catch-up behaviour |

Rules:

- Give the recovery fixture its **own** receipt/association identifier so it cannot collide with the primary one.
- State one **inclusive** cap covering delivered messages and every accepted or refused probe. Derive it from the table so the arithmetic is visible, e.g. `3 probes + 7 fixtures = 10`.
- A replay fixture is the **stored** message re-submitted, never a regenerated artefact: a rebuilt message is a new message with a new identifier. Where the receiver is the mailbox itself, an IMAP `APPEND`/`COPY` of the stored message replays it with no SMTP session and no extra delivery: count it once, and confirm two stored copies sharing the identifier plus an unchanged downstream message count.
- Anything beyond the cap needs a new approval and a new evidence package.

## 4. Sequencing

Order steps so later uncertainty cannot destroy earlier proof:

1. lane admission and sender probes;
2. primary delivery and ingestion (identity, association key);
3. outbound reply, with decoded inspection by the recipient;
4. inbound reply and threading on the same conversation;
5. status/lifecycle action with its required explicit parameter;
6. controlled failure on the owning path;
7. bounded outage and recovery;
8. identical replay (dedupe);
9. **last**: the case whose outcome may be ambiguous and hold the handoff.

Why the ambiguous case goes last: a HOLD on an unresolved association question must leave the earlier PASS evidence intact and reportable, not stranded behind it.

## 5. Outcomes and evidence

Per step, exactly one of: **PASS** (with the artefact that proves it), **FAIL** (a recorded deviation is a FAIL), **BLOCKED** (missing approval, prerequisite or upstream behaviour), **NOT RUN**. Never summarise FAIL or BLOCKED as "works" or "partial success".

Evidence package (redact addresses, strip tokens, never retain SASL payloads or generated passwords, keep bodies as hashes plus assertions):

- `assertions.json` — status, observed value, timestamp, artefact, and the step's position in the run order;
- `lane-proof.json` — refused deny recipient, each accepted envelope sender, the no-`DATA` transcript, attempt count against the cap;
- lane configuration as evidence — image tag plus digest, compose and config hashes, the effective listener dump, and the map lookup for every identity (permitted → `OK`, send-only and deny → `REJECT`);
- raw delivered message plus its SHA-256, and a headers file (`Message-ID`, `In-Reply-To`, `References`, `Reply-To`, `From`, `To`);
- engine state read from its API with credentials stripped;
- owning-system ledger rows for any failure test;
- screenshots for UI-visible transitions;
- a README stating what ran, what did not, and every FAIL/BLOCKED with its cause.

## 6. Pitfalls that cost a revision

- **Citing a similarly named file as the renderer.** Trace the call chain from the service to the mailer action to the template actually rendered; a template with a plausible name is not proof of what ships.
- **Asserting one system's ledger from another system's failure.** The system whose transport failed owns the state; the other side records nothing and that absence is expected, not a defect.
- **Treating a builder as a transport.** Builders emit bodies; identifiers, `Reply-To` and provenance headers are added downstream. Record what the receiver stored.
- **Relying on a provider's docs for a policy.** Probe the lane or get documented lane rules.
- **Changing the monitored URL to simulate a trigger or recovery.** A provider monitor only proves automatic recovery if the same saved check, with unchanged settings, observes the response change at a fixed URL. Use a stateful fixture or overwrite a fixed object; editing the URL tests the editor, not the monitor.
- **Using an echo fixture without byte-checking its response.** Third-party echo services often insert spaces, newlines or wrapper fields. Compare the exact bytes and the keyword that will be configured before creating the monitor; a body that merely parses as JSON can still make every healthy check fail.
- **Assuming one sender identity.** Enumerate them from the helper that selects the address.
- **Letting the run widen itself.** If a prerequisite is missing, return BLOCKED with the exact missing inputs and the smallest controlled alternatives; starting a relay, minting a provider token or borrowing a production mailbox to "get past" a gap is a different, unapproved act.
- **Cleaning up shared state.** Never stop shared services, delete shared volumes or mailboxes, or remove sample records. Scope removal to artefacts the run created and retain the redacted proof until review.
- **Reusing an unrelated record as the failure test.** A document that records success is corroboration for the happy path only.
- **Putting the transient failure rule behind the allow rule.** For a controlled rejection, the deny entry must be evaluated *ahead* of the allow entry on the listener that actually serves the port, and it must be restored in a trap that runs even when the send or the readback fails, with the map's hash re-asserted afterwards. A rule left behind is a permanent, unapproved change to the lane.
- **Verifying a replay only by what the consumer did not do.** Confirm the second copy exists in the receiver's store (two messages sharing the stored identifier) *and* that the downstream message count is unchanged — that pair is the evidence the consumer skipped the replay before creating, not after.
- **Broad cleanup.** `down -v` for the named project only; no system or volume prune and no image removal, because the same host usually runs someone else's environment.
- **Capturing the AUTH exchange or a generated password.** Redact at capture, not at publication: a transcript that contains the SASL payload has already leaked it.
