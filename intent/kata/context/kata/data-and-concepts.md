# Domain terms: kata

## Domain terms

| Term | Identifier | Meaning |
|---|---|---|
| Kata / run-spec | run-spec (`kata-runspec.schema.json`) | One saved, reproducible description of an agent job: task, working folder, skills, limits, permission posture. |
| Run | runId | One execution of a run-spec, from start to a single final outcome. |
| Event | KataEvent (`kata-events.schema.json`) | One line of a run's live stream: started, text, tool use and result, turn, questions and answers, approvals, messages, and one final event. |
| Built-in kit | `builtin` | The plugins Kata carries inside its own program and unpacks into its data folder: the kata workflow plugin, which a run-spec asks for, and hoshin, which every run loads. |
| Empty room | `auth.bare` | Starting the agent with none of the engineer's personal settings or skills loaded, so a run behaves the same on any machine. On by default; off for AI-SDLC runs. |
| Retasking | — | Telling the agent what it is for in this job, by adding to or replacing its standing instructions. |
| Kit | `plugins` | The exact set of skills and plugins a run is given, assembled fresh for that run and thrown away afterwards. |
| Leash | `leash` | The limits on a run: turn cap, wall-clock time, spending ceiling, and optional isolation of its file changes. |
| Outcome code | exit code | The number a run ends with, which tells CI or an orchestrator why it ended (finished, out of time, out of budget, nobody answered, cancelled). |
| Bundle | — | A self-contained folder holding a run-spec plus copies of every skill it needs, so it runs on a machine with nothing installed. |
| Operator | — | The person or program watching a run who can answer the agent's questions, approve or refuse its actions, and send it messages. |
| Steering / operator message | `say` line | A message the operator sends a live run. The agent reads it before its next step and carries on. A run that took at least one message is a steered run. |
| Permission posture | `permissions.mode` | How the agent's requests to use tools are approved: skipped entirely, decided by written rules plus the operator, or decided by Claude's own safety classifier. |
| Worktree isolation | `leash.isolation` | Running the agent on a separate copy of the repository's branch, so its edits do not touch the engineer's working files. |
| Given | — | Everything a run starts with besides its task: hooks, skills, plugins, standing instructions and tool servers, each from a named source (personal, project, project-local, plugin, organization, Kata, run-spec). |
| Switch off | `given.off` | Leaving one given item out of one run. The run-spec records only the items switched off. |
| Lock | — | A reason a given item cannot be switched off (or, for a replaced plugin, back on), shown with the item. |
| Replaced plugin | — | An installed plugin of the same name as one the run's kit brings, held off for the run so the two copies never load together. |
| Start report | — | What Claude says it actually loaded when a run starts. Kata compares it with what was asked for. |
| Run preview | `kata preview` | What a run would start with and its settings, computed before it runs. |
| Mode | `Settings.mode` | Which half of the Workbench opens: composing runs (workbench) or working changes (sdlc). |
| Repository (AI-SDLC) | root | The one git repository the AI-SDLC mode opens; its `intent/` folder holds every system's documents. |
| System | system | A product documented under `intent/<system>/`, with its policies, its context folders and its changes. |
| Change | `<system>/<change>` | One piece of product work, a folder under its system holding `intent.md` and, as it moves on, `spec.md`, `plan.md`, `build-log.jsonl` and `review.md`. |
| Stage | HoshinStage | Where a change stands, decided from its files: intent draft or rejected, ready for spec, spec draft or rejected, ready to plan, plan draft or rejected, ready to build, building, built, reviewed. |
| Pipeline step | HoshinStep | One of intent, spec, plan, build and review, each done, current or ahead of the change's stage. |
| Offer | HoshinOffer | An action a change's stage allows, saying whether it starts a skill run or is a status edit Kata makes, and whether it takes the engineer's note. |
| Note | — | The engineer's text for a run: feedback for a revision (required), or instructions for writing, building, reviewing or Done (optional). |
| Status | `status` front matter | Draft, accepted or rejected, on an intent, a spec or a plan; the only state Kata edits. |
| Build log | `build-log.jsonl` | One line per task status change as the build skill works; a task stands where its last line puts it. |
| Task | `T<n>` | One numbered step of the plan, planned, in progress, red, green, done or blocked. |
| Scenario | `R<n>.<m>` | One scenario of the spec's rules; a scenario no task names is shown as not covered. |
| Review round | `## Review <n>` | One pass of the review skill over the change, adding numbered findings. |
| Finding | `F<n>` | One problem a review found, with a severity (high, medium, low), a concern (spec, bug, convention), a place and its text; open until a round lists it as fixed. |
| Context folder | `intent/<system>/context/<repository>/` | A repository's business knowledge as the context skill writes it; fresh, out of date or unknown against its `source_commit`. |
| Knowledge base | — | The screen over every system's policies and context folders. |
| Checks | `check-*.ts` | The hoshin plugin's own document checks, run by Node.js or Bun, each passed, with problems, or unable to run. |
| Run prefix | `hoshin/<system>/<change>/` | The start of the run-spec name of every run of a change, by which the screens tie a run to its change. |
| Done | — | The run that pushes a reviewed change's branch and opens its pull request, unless one is open. |
