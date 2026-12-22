# Implementation Loop - prior art and comparisons

Names, sources and one-line relevance to the Implementation Loop (deterministic runner + per-stage contracts + three-agent team thread). Saved 22 Dec 2026.

## 1. Deterministic runner + contracts per step

- **12-Factor Agents** — Dex Horthy / HumanLayer — https://github.com/humanlayer/12-factor-agents
  Own your control flow; small focused agents; structured outputs; compact context; human-in-the-loop at natural breakpoints. Closest published argument for our runner + contracts.
- **Advanced Context Engineering for Coding Agents** — HumanLayer — https://github.com/humanlayer/advanced-context-engineering-for-coding-agents
  Research -> Plan -> Implement with review between phases.
- **GitHub Spec Kit** — https://github.com/github/spec-kit
  specify -> plan -> tasks -> implement; templates, constitution, checklists; spec-driven development.
- **AWS Kiro** — https://kiro.dev
  Spec-driven IDE: requirements.md (EARS) -> design.md -> tasks.md; steering files and agent hooks.
- **BMAD Method** — https://github.com/bmad-code-org/BMAD-METHOD
  Role chain Analyst -> PM -> Architect -> Scrum Master -> Dev -> QA with a fixed document handed off at each step.
- **MetaGPT** — arXiv:2308.00352 — https://arxiv.org/abs/2308.00352
  SOP-driven multi-agent software company; structured role artifacts; publish-subscribe message pool.
- **ChatDev** — arXiv:2307.07924 — https://arxiv.org/abs/2307.07924
  Role-phase software team (design, coding, testing, documenting) with communicative dehallucination.

## 2. Role teams / orchestrator in a shared conversation

- **Microsoft Magentic-One** — arXiv:2411.04468 — https://arxiv.org/abs/2411.04468
  Orchestrator with task ledger + progress ledger, stagnation/loop detection; closest to "contracts + orchestrator".
- **AutoGen / Microsoft Agent Framework** — https://microsoft.github.io/autogen/
  GroupChat and team orchestration patterns.
- **CrewAI** — https://github.com/crewAIInc/crewAI
  Roles, tasks, outputs; task guardrails; CrewAI Flows for deterministic event-driven control.
- **OpenAI Agents SDK** — https://github.com/openai/openai-agents-python
  Manager pattern vs handoffs; guardrails; tracing.
- **OpenAI - A practical guide to building agents** — https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/
  Manager and decentralized handoff patterns.
- **LangGraph multi-agent concepts** — https://langchain-ai.github.io/langgraph/concepts/multi_agent/
  Supervisor, swarm, hierarchical teams; checkpointer state.
- **Google A2A protocol** — https://github.com/a2aproject/A2A
  Agent-to-agent protocol; Agent Cards as declared capabilities/contracts.
- **Anthropic Agent Skills** — https://www.anthropic.com/news/skills and Agent SDK subagents
  SKILL.md + references (progressive disclosure); subagents and hooks.

## 3. Evaluator / reviewer loops (published practice)

- **Anthropic - Building effective agents** — https://www.anthropic.com/engineering/building-effective-agents
  Evaluator-optimizer and orchestrator-worker patterns; clear evaluation criteria.
- **Anthropic - How we built our multi-agent research system** — https://www.anthropic.com/engineering/multi-agent-research-system
  Lead agent + subagents + rubrics; multi-agent costs ~15x tokens.
- **Reflexion** — arXiv:2303.11366; **Self-Refine** — arXiv:2303.17651
  Iterative self-evaluation / refine loops (academic roots of evaluator-optimizer).

## 4. Practitioner setups close to ours

- **Every - Compound Engineering** — Kieran Klaassen — https://every.to/source-code/compound-engineering
  Plan -> work -> review -> compound; fresh review agents; learnings folded back into docs.
- **Gas Town** (Steve Yegge) — https://github.com/steveyegge/gastown
  Multi-agent coding workflow with roles (Mayor, Witness, Refinery, Polecats), git worktrees, issue graph.
- **Beads** (Steve Yegge) — https://github.com/steveyegge/beads
  Issue tracker / dependency graph for coding agents.
- **Aider architect mode** — https://aider.chat/2024/09/26/architect.html
  One model designs (architect), another edits (editor) — the two-role split idea.
- **Claude Code plan mode / subagents / hooks** — Anthropic docs
- **OpenHands** — https://github.com/All-Hands-AI/OpenHands (also OpenHands/OpenHands)
- **Agentless** — arXiv:2407.01489 — localize -> repair -> validate pipeline without agents.

## 5. The dissenting view

- **Cognition - Don't Build Multi-Agents** — Walden Yan — https://cognition.ai/blog/dont-build-multi-agents
  Argues single-thread, full-context agents over parallel multi-agent; supports one continuous builder session + chat for visibility only.

## The watchtower / witness pattern

- Gas Town's **Witness** (continuous monitor of workers) is the closest named pattern for our **watchtower** skill; Anthropic's subagent/tracing docs and Magentic-One's progress ledger cover the observation/ledger part.
