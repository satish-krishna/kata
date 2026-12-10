---
system: kata
repository: kata
source_commit: 8b43896a8d74ee70809a4fe1f9d68486de64ed9c
date: 2026-12-09
---

# Context: kata

## Purpose

Kata launches headless coding-agent jobs and watches each to the end. An engineer describes a job once, in a run-spec (what to do, where, which skills the agent may use, the limits it runs under), and Kata runs that same description the same way on a laptop, a teammate's machine or in CI. Kata does not build its own agent: it drives Claude Code in its non-interactive mode and controls what the agent starts with, what it is told it is for, which skills it gets, how its actions are approved and when to stop it. The operator can answer the agent's questions, approve its actions and send it messages while it runs. Four kinds of host rely on the one `kata` program: the Workbench desktop app for engineers, the Shokunin orchestrator and Dojo through the .NET package, other web hosts through the published run screens, and CI pipelines. The Workbench also has an AI-SDLC mode: screens over one git repository whose `intent/` folder holds hoshin's documents, where an engineer reads each system's knowledge base and moves a change from intent to spec, plan, build, review and pull request by running the skills of the hoshin plugin Kata ships and loads into every run. Kata decides from the files alone where a change stands and what it offers next; the skills do the writing, committing and publishing.

## Contents

- [Rules](rules.md): the rules the engine, the Workbench and the AI-SDLC mode enforce, and the rules retired at this refresh.
- [Capabilities](capabilities.md): what engineers, operators, orchestrators and CI can do today.
- [Domain terms](data-and-concepts.md): the words Kata and its AI-SDLC mode use.
- [Integrations](integrations.md): Claude Code, the hoshin plugin Kata ships, git, GitHub, the hosts and the local data folder.
- [Gaps and oddities](constraints-and-gaps.md): what Kata cannot do that a user could expect, and its leftovers and workarounds.
- [Workflows](workflows.md): the life of a run and the life of a change, as diagrams.
