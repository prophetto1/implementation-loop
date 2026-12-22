---
name: organizing-and-writing-requirements
title: Organizing and Writing Requirements
description: Use after an ideation phase spread across one or more agent conversations and before investigating-and-writing-plan. Mines the transcripts and records, extracts requirements, preferences and locked owner decisions, reconciles conflicts, and writes one canonical Requirements document that becomes the foundational intent source for the planning skill.
---

# Organizing and Writing Requirements

## Overview

Turn hours of ideation across several agent transcripts into one canonical **Requirements document** — the foundational intent source that the `investigating-and-writing-plan` agent reads before investigating any code.

This skill closes the ideation phase. It does not design architecture, APIs, schemas, tasks or code; those belong to `investigating-and-writing-plan` and the plan that follows it. Its job is to make sure nothing the owner said is lost, everything he decided is captured accurately, and the next agent can start from certainty instead of re-reading five hours of chat.

**Announce at start:** "I'm using the organizing-and-writing-requirements skill to extract requirements and decisions from the transcripts and write the canonical Requirements document."

**Pipeline position:**

1. Ideation / discussion (owner + one or more agents)
2. **This skill → Requirements document**
3. `investigating-and-writing-plan` → implementation plan
4. `evaluating-plan-before-implementation` → feedback, plan upgraded, approved
5. `executing-approved-plans` → implementation
6. `evaluating-implemented-plan` → post-implementation audit

## When to use

- The owner has been discussing a feature, system or change across one or more conversations and wants it built.
- Requirements live in transcripts, notes, Library records or mockups but no single requirement document exists.
- A planning agent is about to run `investigating-and-writing-plan` and needs a clean intent source.
- Existing requirements are stale or scattered and must be rebuilt from the owner's latest direction.

## Inputs — gather everything first

Collect all sources that contain owner direction, in the widest useful window:

- **Transcripts** from every relevant session and harness (agent sessions, terminal logs) — including the current conversation. List each source: harness, session id/title, date, topic.
- **Owner words / memory records** (decision records, memory exports, question registers).
- **Library records**: decisions, proposals, reports, design mockups (by number), research.
- **Issue-tracker cards/comments** and repo docs related to the effort (existing PRDs, specs, ADRs, READMEs, `docs/`).
- **Current system state** only as context for terms and constraints — not as authority over the owner.

Never paste credentials, secrets or private third-party content into the Requirements document.

## Method

### 1. Inventory the sources

Write down every transcript and record you will mine: who spoke (owner vs which agent), date, topic, and where it is stored. Note gaps (a missing transcript, a session you cannot read) explicitly instead of guessing.

### 2. Mine each source

Read for, and extract:

- **Owner decisions** — anything the owner settled ("do it this way", "we're not doing X", explicit approvals).
- **Requirements** — capabilities the system must have, stated or clearly implied by the owner's intent.
- **Preferences and desires** — tone, behavior, pacing, defaults, things he "would like", style rules (label as preferences, not hard requirements unless he made them mandatory).
- **Constraints** — platform, privacy, compatibility, budget, deadlines, legal, tooling.
- **Non-goals and rejected options** — what he explicitly does not want.
- **Acceptance examples** — scenarios he described as "when I do X, I expect Y".
- **Terminology** — names he uses for concepts (keep his words).
- **Open questions** — genuine unknowns raised and not answered.
- **Agent proposals** — ideas from agents; keep separate, never record as decisions unless the owner approved them.

### 3. Attribute, date and reconcile

- Attach every item to its source: speaker, quote (or tight paraphrase), transcript/record link, date.
- **Latest explicit owner direction wins.** Anything older that conflicts is marked superseded and listed as such.
- Where different agents recorded different interpretations of the same decision, report the divergence and resolve it against the owner's own words.
- Never promote a suggestion into a decision. If it is unclear whether the owner accepted it, list it as an open question.

### 4. Write the canonical Requirements document

One Markdown file, saved in the owning project's repo (for example `docs/requirements/YYYY-MM-DD-<topic>.md`) or the project record — one canonical location, linked from the issue-tracker card. Use this structure:

1. **Intent and problem** — what the owner is trying to achieve, why now, what he will do with it.
2. **Outcomes and success** — user-visible results and how they will be recognized.
3. **Scope, non-goals and deferred** — in scope now, excluded, later.
4. **Actors, roles and permissions** — people, agents, systems; who can do what.
5. **Entities, states and data rules** — things the system tracks and their lifecycle.
6. **Functional requirements** — numbered `R-01`, `R-02`, … each testable and traced to its source; group by area; priority Must / Should / Could; short rationale.
7. **Constraints and non-functional requirements** — privacy, security, accessibility, performance, compatibility, migration, observability.
8. **Locked owner decisions** — numbered `D-01`, … with the owner's key wording, source link and date.
9. **Preferences and working agreements** — stated likes/dislikes and defaults that shape the solution.
10. **Open questions** — numbered `Q-01`, … each with why it matters, the recommended default, and what happens if it stays unanswered.
11. **Assumptions to verify during investigation** — facts assumed but not yet confirmed in code/data.
12. **Glossary** — the owner's terms and their meaning.
13. **Source index** — every transcript, record and mockup consulted.
14. **Readiness checklist** — see the gate below, ticked.

Keep requirement statements atomic and verifiable ("The page lists every project agent, including stopped ones" — not "the page should be good"). Do not embed implementation design; say what must be true, not how to build it.

### 5. Close gaps with the owner — minimally

Ask only for decisions that are genuinely missing or contradictory after mining the transcripts. Never ask what the transcripts already answer. Use one `ACTION NEEDED` line per decision: the question, why it matters, the recommended default, and what happens if ignored. Record his answer in the document as a dated decision.

### 6. Readiness gate

Do not hand off until all are true:

- Every requirement is atomic, testable and traced to a source.
- Locked decisions are separated from proposals and preferences.
- Conflicts and superseded direction are marked, not silently dropped.
- Open questions each have a recommended default and an owner-facing ask if needed.
- Someone with no memory of the discussions could read the document and understand exactly what is wanted and why.
- No architecture, data model, task breakdown or code is embedded.

### 7. Hand off

State plainly: **this document is the intent source for `investigating-and-writing-plan`**. Save it, link it from the issue-tracker card / project record, and report the path, revision/hash, counts (sources mined, R/D/P/Q/N numbers), decisions still needed from the owner, and what could not be read.

After the plan is approved, changes to requirements are owner decisions: record them as a new revision of this document and note which plan/decision they supersede.

## Rules

- Mine broadly; write tightly. Never paste raw transcripts into the document.
- Preserve the owner's exact wording for decisions; paraphrase elsewhere.
- Latest owner direction outranks older notes and agent recollections.
- No hidden assumptions: if it was not said and not decided, it is a question or an assumption to verify.
- This skill ends at requirements. Investigation, architecture, contracts, tasks and code belong to the next skills.
