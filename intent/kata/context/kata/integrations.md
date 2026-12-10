# Integrations: kata

## Integrations

| System | Direction | Mechanism | Shared identifiers | Purpose |
|---|---|---|---|---|
| Claude Code | both | Kata starts its non-interactive mode, sends the task and later messages on its input, reads its live output and start report, and reads its personal, project, local and organization settings and installed plugins. | Plugin names, skill names, tool names | The agent that does the work. It must be installed, signed in and at version 2.1.311 or later (C91). |
| hoshin plugin | outbound | Kata carries a copy of the plugin inside its own program and adds it to every run's kit; AI-SDLC runs use its skills (context, intent, spec, plan, build, review); Kata runs its check scripts with Node.js or Bun and reads the documents the skills write. The copy is refreshed from the hoshin repository when Kata is built. | System, change, task, scenario and finding IDs | Owns the documents and the work on them; Kata decides stages and offers from those documents (C175 to C188, C197, C198, C201). Kata 4.7.0 ships version 3.0.2; the tests run the same copy. |
| Node.js or Bun | outbound | Started only to run the plugin's checks, each limited to 60 seconds. | — | Needed by the AI-SDLC mode (C201). |
| Git repositories | both | Kata reads repositories in process for isolation, run change summaries, the view of what changed and context freshness, and makes isolated copies; the hoshin skills commit, branch and push through the git program. | Commit IDs, branch names | Where the work lives (C169, C170, C190, C191). |
| GitHub | outbound | The Build and Done runs' agents push and open pull requests with GitHub's command-line tool under the engineer's sign-in, each push and pull request approved by the operator. | Branch, pull request address | Publishing a change (C183, C184). Kata itself stores no credential and starts no GitHub program. |
| Shokunin orchestrator | inbound | The .NET package's workflow steps write run-specs, start `kata run`, read its events and map its exit codes; they also validate and preview specs. | Correlation key `<workflow>::<step>`, `kata.done` event | Runs many jobs as workflow steps. |
| Dojo | inbound | Uses the .NET package's changes client over `kata changes`, and hosts the published run and change screens. | System, change | A second host for the AI-SDLC mode and for runs (C194). |
| CI pipelines | inbound | Start `kata run` unattended and branch on its exit code. | Exit codes | Unattended jobs (C14). |
| Kata's local data folder | both | Files under the Kata home folder. | Run IDs, saved job names | Holds saved jobs, run history transcripts, context snippets, isolated worktrees, per-run private folders, the Workbench's mode choice and zoom level. |
