# Capabilities: kata

## Capabilities

| ID | Capability | Status | Actors | Limits | Related systems | Screenshots |
|---|---|---|---|---|---|---|
| cap.init-spec | Create a starter run-spec, in the personal or the project folder, that refers to the published run-spec schema for editor help. | supported | Engineer (command line) | Refuses to overwrite a file unless forced (C14). | — | — |
| cap.validate-spec | Check a run-spec for mistakes without running anything. | supported | Engineer, orchestrator, CI | C1 to C9, C16, C17 | Kata.Workflows | — |
| cap.list-catalog | List the skills and plugins a run could be given, from personal and project folders and Kata's built-in kit, whose hoshin replaces any installed one. | supported | Engineer, Workbench | C20, C165, C198 | Claude Code | — |
| cap.preview-run | See everything a run will start with and its eight settings, with where each comes from, before it runs; from the Workbench or as JSON from `kata preview`. | supported | Engineer, orchestrator | C72, C166, C167, C197 | Claude Code, Kata.Workflows | — |
| cap.switch-off-given | Switch given items off for one run or a saved job, and see afterwards whether Claude honored each switch. | supported | Engineer | C73 to C76 | Claude Code | — |
| cap.run-job | Run a job to completion and read its live event stream, with its outcome given as a fixed exit code. | supported | Engineer, orchestrator, CI | C4, C12 to C15, C59, C91, C92, C199 | Claude Code, CI | — |
| cap.hoshin-in-every-run | Use the hoshin skills and checks in any run, on any machine, without installing hoshin, or switch them off for a run. | supported | Engineer, orchestrator, CI | C197, C198 | hoshin plugin | — |
| cap.answer-and-approve | Answer the agent's questions and approve or refuse its actions while it runs, including a plan it asks to carry out. | supported | Operator | C7 to C13, C168 | Claude Code | — |
| cap.steer-run | Send a live run messages that the agent reads before its next step, and see when each was read. | supported | Operator | C90, C92, C93 | Claude Code | — |
| cap.cancel-run | Cancel a live run, from the Workbench or with a line on the program's input. | supported | Operator, orchestrator | Exit 130 (C14). | Kata.Workflows | — |
| cap.isolate-run | Run the agent on a separate copy of the repository's branch, kept afterwards for review. | supported | Engineer | C18, C169 | Git repositories | — |
| cap.bundle-job | Package a job and every skill it needs as a portable folder that runs on a machine with nothing installed. | supported | Engineer | C19 | — | — |
| cap.compose-workbench | Compose a run-spec with a form, pick skills from what is installed, load and save spec files, and watch the run live beside it. | supported | Engineer (Workbench) | C171 | — | — |
| cap.library | Save jobs to a library, rerun a saved job with a fresh task, and keep reusable context snippets. | supported | Engineer (Workbench) | — | — | — |
| cap.run-history | Browse past runs with how each ended, whether it was steered, and its transcript. | supported | Engineer (Workbench) | C93, C140, C141 | — | — |
| cap.close-guard | Be asked before closing the Workbench while a run is live, and cancel every run on a confirm. | supported | Engineer (Workbench) | C172 | — | — |
| cap.version-line | See the Workbench's and the shipped hoshin's versions on every screen, and copy them for a bug report. | supported | Engineer (Workbench) | C200 | hoshin plugin | — |
| cap.choose-mode | Choose between composing a run and working a change at start, remember the choice, and switch from the toolbar. | supported | Engineer (Workbench) | C193 | — | — |
| cap.open-repository | Open a git repository in the AI-SDLC mode (by picker, typed path or a `?folder=` link), see its systems, their knowledge base and their changes with stage, task and open-finding counts. | supported | Engineer (Workbench, AI-SDLC) | C173, C174, C201 | hoshin plugin | — |
| cap.knowledge-base | Read each system's policies and every file of each repository's context folder, with whether the context is fresh, out of date or unknown, and build or refresh it with the context skill. | supported | Engineer (Workbench, AI-SDLC) | C190, C192, C195 | hoshin plugin | — |
| cap.new-change | Describe a new change and have the intent skill interview the engineer as product owner and write its intent. | supported | Engineer (Workbench, AI-SDLC) | C195 | hoshin plugin | — |
| cap.work-a-change | Read a change's intent, spec (with its rules and scenarios), plan, build log and review on their own tabs, and take the actions its stage offers: accept, revise with feedback or reject a document, write the next one, build, review and Done, each run previewed before it starts. | supported | Engineer (Workbench, AI-SDLC) | C175 to C184 | hoshin plugin, GitHub | — |
| cap.build-progress | Follow a build's tasks as the build log records them, each with its scenarios, comment and commit, plus the spec scenarios no task covers and log lines that could not be read. | supported | Engineer (Workbench, AI-SDLC) | C185, C187 | hoshin plugin | — |
| cap.review-findings | Read the review's rounds and findings, each open or fixed, and jump from a finding's place to that line in the changed files. | supported | Engineer (Workbench, AI-SDLC) | C186 | hoshin plugin | — |
| cap.changed-files | Browse what the change's branch changed, all, committed or uncommitted only, filtered to one task's files, with each file's hunks. | supported | Engineer (Workbench, AI-SDLC) | C191 | Git repositories | — |
| cap.run-checks | Run the plugin's checks that apply where the change stands and read each problem by file and line. | supported | Engineer (Workbench, AI-SDLC) | C188, C201 | hoshin plugin, Node.js or Bun | — |
| cap.follow-agents | See which runs are working and which wait on the engineer, open the waiting one, and answer, approve, steer or cancel it from the change page. | supported | Engineer (Workbench, AI-SDLC) | C171, C178, C196 | Claude Code | — |
| cap.changes-cli | Read and change a repository's changes as JSON for other hosts: readiness, repository, change, knowledge, diff, status edits, run-specs of skill runs, and checks. | supported | Orchestrator, Dojo | C194 | Kata.Workflows | — |
| cap.dotnet-steps | Launch, validate and preview runs from a .NET workflow host, stream a run's events and send answers, decisions, messages and cancel, with the `kata` program shipped for five platforms. | supported | Shokunin orchestrator, Dojo | C14 | Shokunin, Dojo | — |
| cap.runner-package | Host Kata's run screens and change screens in another Angular app through a published package that the host backs with its own transport. | supported | Host application (Dojo) | — | Dojo | — |
