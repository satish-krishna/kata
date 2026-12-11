# Kata

[![CI](https://github.com/satish-krishna/kata/actions/workflows/ci.yml/badge.svg)](https://github.com/satish-krishna/kata/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/satish-krishna/kata)](https://github.com/satish-krishna/kata/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A launcher for single, headless coding-agent runs.** You compose a *run-spec* — one precise, reproducible form for a job — and Kata runs it by driving `claude -p` to completion and observing it. The name is deliberate: a kata is a craftsman's drilled form, and a run-spec is exactly that — one exact form that runs identically on your machine, a teammate's, and a CI box.

![The Kata Workbench — a completed run](docs/images/03-observe-complete.png)

## What Kata is

Kata never owns the agent loop; it *rents* it (via `claude -p`) and controls the edges. A run-spec serializes four decisions plus a leash:

- **The empty room** — `claude --bare` loads nothing by default.
- **Tell it what it is** — an appended (or replacing) system prompt retasks the assistant.
- **A folder of exactly the right skills** — a disposable `--plugin-dir` assembled per run (the "kit").
- **The leash** — cap turns and wall-clock time, optionally contain writes in a git worktree, observe, check the exit code.

The `kata` binary is the single execution path the GUI, the Shokunin orchestrator, and CI all share.

## A look at the Workbench

The Workbench is a desktop app — Layout A: compose the run-spec on the left, observe the run on the right.

| Compose the run-spec | Observe a completed run |
| --- | --- |
| ![Compose pane](docs/images/01-compose.png) | ![Completed run](docs/images/03-observe-complete.png) |
| **Answer a mid-run question** | **Saved katas & run history** |
| ![Interactive ask](docs/images/02-observe-ask.png) | ![Library](docs/images/04-library.png) |

Before any run starts, Run opens a preview of what the run will start with: its settings and where each came from, the safety rules, the names of the environment variables it will see, and the hooks, skills, plugins, instructions and tool servers it would load, with a switch on each one that can be left out. After the run, the Observe pane shows what the run was actually given.

## Branding the Workbench

The Workbench takes its name, mark, fonts, corner radius and colours from a brand bundle, the same `brand.json` Dojo reads, so one folder brands both. Kata's sumi-ink look is just the built-in bundle (`app/src-tauri/brand/kata/`), and every brand has a light and a dark theme; the sun or moon in the status bar switches between them and the Workbench remembers the choice.

| Built-in brand, dark | Built-in brand, light |
| --- | --- |
| ![Kata, dark](docs/images/branding-kata-dark.png) | ![Kata, light](docs/images/branding-kata-light.png) |
| **Dojo's sample Harbor brand, light** | **Harbor, dark** |
| ![Harbor, light](docs/images/branding-harbor-light.png) | ![Harbor, dark](docs/images/branding-harbor-dark.png) |

To brand it, put a bundle folder where the Workbench looks, first match wins:

1. the folder named by the `KATA_BRAND` environment variable;
2. `~/.kata/brand/` (or `$KATA_HOME/brand/`);
3. otherwise the built-in Kata brand.

A bundle is `brand.json` plus the files it names. The Workbench uses `product` (`name` becomes the window title), `assets.logoMark` (the seal in the toolbar) and `assets.favicon`, `typography` (`sans`, `mono`, and an optional `stylesheet` of `@font-face` rules whose font files are inlined), `shape.radius`, all 35 colour tokens for both `themes.light` and `themes.dark`, and `defaultTheme`. Dojo's `modules`, `groups` and `terms` are accepted and ignored, so a Dojo deployment folder works unchanged; see Dojo's `docs/white-labelling.md` for the full shape.

The bundle is checked the way Dojo checks it: every colour is six-digit hex, every file stays inside the folder, and text pairs clear WCAG AA 4.5:1 and the focus ring 3:1 in both themes. A bundle that fails is never half-applied: the Workbench opens on a page listing every problem, and runs nothing until the bundle is fixed or moved away.

![A refused brand bundle](docs/images/branding-problem.png)

The installer, the app icon and the `kata` command keep Kata's name. In Dojo, the run screens (`@satish-krishna/kata-runner`) already take their colours, fonts and radius from Dojo's own brand.

## AI-SDLC mode

The same app has a second mode for taking a change from an idea to a pull request in one git repository with the `hoshin` plugin, which Kata ships and loads into every run: the repository's `intent/` folder holds each system's knowledge base and every change's intent, spec, plan, build log and review. Kata reads those files itself, decides where each change stands and what it offers next, and starts the plugin's skills through the same `kata run` path. Pick the mode on first launch and switch any time from the toolbar.

The change screens are laid out like a desktop agent app, and nothing shows twice:

- **The sidebar** lists what needs you (a run waiting on a question or a permission, across every change), the **knowledge base** (every file of each repository's context folder: overview, rules, capabilities, data and concepts, integrations, constraints and gaps, workflows and screenshots, plus the system's `policies.md`, with how many commits each context is behind), the **changes** with their stage, and the **agent manager**.
- **One tab row over the middle** is the only place a document opens: the change's **conversation** (its runs, with questions, permission checks and messages), then **intent, spec, plan, build and review**, each marked done, current or ahead. A change opens on the step it is at.
- **The composer** under the change does what it offers (accept, reject, revise with a note, write the next document, build, review, done). Every run opens its **run preview** first, where you see the settings and items it will start with and can switch items off. While a run works the composer offers only Cancel.
- **One pane**, beside the middle or below it, holds one tool at a time: the **changed files** of the change's branch against the default branch (all, committed or uncommitted, or only the files one task's commit changed, with each file's hunks), the plugin's **checks**, or the change's **runs**. Expand fills the window beside the sidebar; close puts it away. A review finding's `file:line` opens that line in the pane.

| Pick the mode | A change at its review step |
| --- | --- |
| ![Choosing between the Workbench and AI-SDLC modes](docs/images/sdlc-mode.png) | ![A built change on its review tab, with the open finding](docs/images/changes-review.png) |
| **A task's changed files in the pane** | **The pane below the middle** |
| ![The changed files of task T1 beside the build tab](docs/images/changes-files.png) | ![The changed files pane docked below the change](docs/images/changes-pane-bottom.png) |
| **The pane expanded** | **The knowledge base** |
| ![The changed files pane filling the window beside the sidebar](docs/images/changes-pane-expanded.png) | ![A context file of the knowledge base with its freshness and source](docs/images/changes-context.png) |
| **An intent draft, waiting on you** | **What a run will start with** |
| ![A change whose intent is a draft, with accept, revise and reject](docs/images/changes-intent.png) | ![The run preview before the spec run starts](docs/images/changes-preview.png) |
| **The run in the conversation, asking a question** | **Every run, in the agent manager** |
| ![The spec run paused on a question in the conversation](docs/images/changes-conversation.png) | ![The agent manager listing the working run](docs/images/changes-agents.png) |
| **A new repository with no context yet** | **Building context for a new system** |
| ![A new repository offering Build context](docs/images/changes-empty.png) | ![The Build context form naming the system](docs/images/changes-build-context.png) |

The same screens ship in `@satish-krishna/kata-runner` for web hosts (Dojo hosts them over `kata changes` through `Kata.Workflows`), branded through the `--kr-color-*` tokens.

### Optional: tickets from Jira or GitHub Projects

Switched off until you turn it on. With it on, a change can start from a ticket and the ticket moves on when you say so. Each system uses one tracker, never both: Jira (Cloud or Data Center, which Kata tells apart by asking the site) or a GitHub project (Projects v2, on GitHub.com or GitHub Enterprise Server). Kata talks to the tracker's web API itself.

- **Per repository:** `intent/<system>/tracker.json` names the tracker, its site and project, and the ticket fields to read, custom fields included. You choose the tracker and set its site and project in the ticket settings (the gear beside the repository), the first time too, and Kata writes the file for you; commit it so the team shares it. Fields are added in the file. Each field has an `as` heading for the intent run, a `default` for when the ticket moves, or both:

  ```json
  {
    "tracker": "jira",
    "host": "https://shop.atlassian.net",
    "project": "SHOP",
    "fields": [
      { "field": "Acceptance criteria", "as": "Acceptance criteria" },
      { "field": "labels", "default": ["ai-sdlc"] }
    ]
  }
  ```

  ```json
  {
    "tracker": "github",
    "project": { "owner": "acme", "number": 3 },
    "repository": "acme/shop",
    "fields": [
      { "field": "Priority", "as": "Priority" },
      { "field": "Iteration", "default": "@current" },
      { "field": "Size", "default": "M", "on": ["In Progress"] }
    ]
  }
  ```

  For GitHub, `host` defaults to `https://github.com`, `repository` lets you type `#42` for an issue, `statusField` names the single-select field a ticket's status lives in (`Status` by default), and `on` limits a default to moves into the statuses it names. A system set up before `tracker.json` keeps working from its `jira.json` until the next save, which replaces it.

- **Per machine:** the switch and your Atlassian email (Jira Cloud) are in the same ticket settings. Tokens are kept in the OS credential store under service `kata`, account `jira:<host>` or `github:<host>`, and never in a file, a run-spec, an event or a log. `KATA_JIRA_TOKEN` and `KATA_GITHUB_TOKEN` override the stored tokens; `GITHUB_TOKEN` and `GH_TOKEN` are never read. A GitHub project you own yourself needs a classic token with the `project` scope (and `repo` for private repositories); an organization's project also takes a fine-grained token with the Projects permission. Kata never runs `gh` for this, though you can paste the output of `gh auth token` if that login has the `project` scope.
- **New change:** type the ticket (`SHOP-7`, `#42` or `acme/shop#42`), press **Look up** to read it, and add your own notes if you want. The intent run gets the ticket as quoted material and records `ticket: <key>` in the intent.
- **Move ticket:** the change page shows the ticket's status and a link to it. **Move ticket** lists the moves the ticket can make now: Jira's transitions, or every other Status option of the GitHub project (an issue not on the project yet is added to it by the move). The move fills the `tracker.json` defaults it takes, and never overwrites a value the ticket already has. A ticket moves only when you click, and Kata never opens or closes a GitHub issue.

Other hosts get the same features through `kata changes ticket` (`status`, `show`, `moves`, `move`, `whoami`, `setup`, and `login`, which reads the token from standard input) and the `Ticket*Async` calls of `Kata.Workflows`. Creating tickets is not in this version.

**Jira**

| Start a change from a ticket | The ticket on its change |
| --- | --- |
| ![A new change with ticket SHOP-7 looked up and the engineer's notes](docs/images/jira-new-change.png) | ![A change showing ticket SHOP-12, its status and a link](docs/images/jira-ticket.png) |
| **Move ticket** | **Ticket settings** |
| ![The moves Jira offers SHOP-12](docs/images/jira-move.png) | ![The ticket settings dialog with the switch, the email, and each system's tracker, site, project and token](docs/images/jira-settings.png) |

**GitHub Projects**

| Start a change from an issue | The issue on its change |
| --- | --- |
| ![A new change with issue #7 looked up and the engineer's notes](docs/images/github-new-change.png) | ![A change showing issue acme/shop#12, its Status on the project and a link](docs/images/github-ticket.png) |
| **Move ticket** | **Ticket settings** |
| ![The other Status options of the project, offered as moves for acme/shop#12](docs/images/github-move.png) | ![The ticket settings dialog with GitHub chosen for system shop: project owner, number, repository, host and token](docs/images/github-settings.png) |

### Building a change

The mode needs, beyond an authenticated `claude` on your `PATH` (Kata brings its own hoshin, so there is nothing to install), Node.js 22.18 or later (or Bun) for the plugin's checks, and `git` and `gh` on your `PATH`, signed in to GitHub, because the skills start them for commits, the push and the pull request. Kata stores no token. The Workbench mode needs none of these.

Every run of a change runs under `permissions.mode = "auto"` with deny rules Kata generates, whatever permission setting the rest of the app uses, because deny rules do not exist under the default bypass posture. The build runs from the accepted plan and may not edit it, and every run that can publish asks you before `git push` and `gh pr create`. One folder holds one run at a time. Closing the Workbench with runs live asks first, names every live run, and cancels them all if you confirm.

**An accepted gap.** The deny rules apply to Claude's editing tools. A write made from a shell inside a run is not covered by them; the only layer left there is Claude's own classifier.

## Quickstart

### Install

Grab a build from [Releases](https://github.com/satish-krishna/kata/releases) (Windows x64 today):

- **Workbench** — `Kata.Workbench_<version>_x64-setup.exe` (installer) or the `.msi`.
- **CLI** — `kata_<version>_x64.exe`, the standalone engine.

Or build the CLI from source (any platform with a Rust toolchain):

```console
$ cargo build --locked --release
$ ./target/release/kata --help
```

To build or start the Workbench from the repository root (needs Rust and Node.js 22.18+):

```console
$ node build-workbench.mjs              # release build + platform installers
$ node build-workbench.mjs --no-bundle  # release binary and sidecar only
$ node start-workbench.mjs              # Tauri desktop app in dev mode (live engine)
$ node start-workbench.mjs --browser    # browser preview on http://localhost:1420 (mock transport)
$ node start-workbench.mjs --release    # launch the built release binary
```

Both scripts install `app/` dependencies automatically on a fresh checkout and stage the `kata` sidecar before building or launching Tauri.

A real run needs an authenticated `claude` on your `PATH`.

### Your first kata

Write a run-spec:

Run `kata init` to scaffold a starter run-spec wired to the run-spec JSON Schema — open it in a JSON-Schema-aware TOML editor for autocomplete and inline validation, edit the placeholders, then `kata validate` and `kata run` it.

```toml
# triage.kata.toml
name    = "triage-flaky"
task    = "Find and fix the flaky test in this repo."
workdir = "/repo"
skills  = ["triage-flaky-test"]

[leash]
max_turns    = 12
timeout_secs = 600
```

Run it. Kata drives `claude -p` to completion and streams a normalized, one-object-per-line event protocol on stdout:

```console
$ kata run triage.kata.toml
{"type":"run.started","spec":"triage-flaky","workdir":"/repo","isolation":"none"}
{"type":"assistant.text", ...}
{"type":"tool.use", ...}
{"type":"run.completed","exit_code":0, ...}
```

The CLI has six more verbs: `kata init` (scaffold a starter spec, above), `kata validate <spec>` (pure validation), `kata preview <spec>` (what a run of the spec would start with, as JSON: the Workbench's run preview), `kata catalog` (discover installed skills/plugins as JSON), `kata bundle <spec>` (vendor a portable bundle — see below), and `kata changes` (the AI-SDLC mode's repository reads and actions as JSON, for other hosts, including `kata changes ticket` for Jira and GitHub Projects). `kata run --full-payloads` adds the raw tool input and output to `tool.use` and `tool.result` events, each capped at 256 KB; it is off by default to keep CI logs lean.

Two optional tables shape the child's environment. `[auth]` holds `bare` (the empty room, default `true`) and `token_env`, the name of a host environment variable whose value is forwarded to claude as `ANTHROPIC_API_KEY` under a bare run; the secret itself never enters the spec. `env` sets variables on the claude child (name to literal value) and `env_remove` unsets names, applied last so removal wins; neither touches the host process.

The repository is a Cargo workspace of three crates besides the Tauri backend: `kata-core` (the engine), `kata-cli` (the `kata` binary) and `kata-sdlc` (the AI-SDLC mode's workspace, git and store logic, linked in-process by the Workbench).

## How it works — the edges

Kata's whole job is controlling the four edges around a rented agent loop, then enforcing the leash.

- **The empty room.** Runs start from `claude --bare` (default-on, switchable per run), so nothing leaks in from your ambient `~/.claude` unless the spec asks for it.
- **Retasking.** A system prompt is appended to — or replaces — the default coding assistant, telling the agent what it is for this one job.
- **The kit.** The skills and plugins a spec names are assembled into a disposable `--plugin-dir` for the run, then cleaned up.
- **Permissions.** Every run states outright how claude's permission checks are answered — skipped with `--dangerously-skip-permissions`, handed to Kata's own MCP tool, or handed to claude's own classifier. See [Permissions](#permissions).
- **The leash.** Turn cap, wall-clock timeout, optional git-worktree isolation for writes, and a budget ceiling. The outcome maps to a process exit code so CI and orchestrators can branch on it:

| Exit | Meaning |
| --- | --- |
| `0` | run completed |
| `122` | budget ceiling reached (`leash.max_budget_usd`) |
| `123` | answer deadline exceeded (an unanswered question or permission check) |
| `124` | wall-clock timeout (`leash.timeout_secs`) |
| `125` | turn cap reached (`leash.max_turns`) |
| `130` | cancelled |
| `1` | `kata validate`: spec validation failure; `kata run` also passes claude's own exit code through when no leash trips |
| `2` | spec load/parse error, an invalid spec through `kata run`, or a startup failure |
| `73` | `kata init` refused to overwrite an existing file |

An unset turn cap means unlimited turns, bounded only by the wall-clock timeout. Exit 122 is a post-turn check, so actual spend can overshoot the ceiling by up to one turn.

## Bundling a kata for hand-off

Day-to-day, a run-spec references its skills and plugins by **name** — Kata resolves them from your installed `~/.claude` (and the project's `.claude`) at run time. That's convenient on your own machine, but a bare spec won't run on a box that doesn't already have those skills installed — a CI runner, a teammate's laptop, the orchestrator.

`kata bundle` solves that by *vendoring*: it copies the exact skills/plugins a spec resolves to into a self-contained folder, so the bundle carries everything the run needs.

```console
$ kata bundle triage.kata.toml -o triage-bundle
bundled to triage-bundle
```

The result is a portable folder — the spec, a vendored copy of each resolved skill/plugin under a `.claude/` tree, and a `kata-bundle.toml` marker that records what was vendored and where it came from:

```
triage-bundle/
  kata-bundle.toml          # marker + provenance manifest
  spec.toml                 # the run-spec, copied
  .claude/
    skills/
      triage-flaky-test/
        SKILL.md
```

Hand that folder to any machine and run it by pointing `kata run` at the directory instead of a spec file:

```console
$ kata run triage-bundle
{"type":"run.started","spec":"triage-flaky","workdir":"/repo","isolation":"none"}
{"type":"run.completed","exit_code":0, ...}
```

`kata run` sees the `kata-bundle.toml` marker and runs **hermetically**: it discovers the kit *only* from the bundle's own `.claude`, never the host's `~/.claude` or the target repo's `.claude`. The one addition is the `hoshin` plugin copy embedded in the running `kata` binary, which every run loads and a bundle does not vendor. Otherwise the run depends solely on what the bundle carries, so it behaves identically wherever it lands — which is the whole point of a kata. (Re-bundle with `--force` to overwrite an existing output folder.)

## Permissions

A run's default posture is `--dangerously-skip-permissions`: claude never asks, which is what a headless run wants. That flag is also the first thing a locked-down machine takes away — an admin who sets `permissions.disableBypassPermissionsMode` in managed settings makes claude reject it at startup, and every Kata run on that machine dies before it starts.

`mode = "prompt"` is the route through. Kata writes the spec's `allow`/`deny` rules verbatim into a generated claude settings file, and claude enforces them itself — Kata does not match rules. `--permission-prompt-tool` still points claude at Kata's own MCP tool, but that tool only ever sees a call claude's settings didn't resolve:

```toml
[permissions]
mode      = "prompt"     # "bypass" (default) | "prompt" | "auto"
unmatched = "deny"       # "ask" (default) | "deny" | "allow"
allow     = ["Read", "Grep", "Bash(git *)"]
deny      = ["Bash(rm *)"]
```

This is not a bypass wearing a different hat. Claude checks its settings **before** it would ever call the prompt tool, and before its own built-in auto-approve for read-only commands (`git status`, `git log`, `ls`, `cat`, …) — so a `deny` rule reaches even those, which is exactly what an engine-side matcher never could see. A call the settings resolve, one way or the other, never reaches Kata at all.

`unmatched` decides what happens to a call settings leave unresolved, and it is the choice worth making deliberately: `deny` refuses it (the headless answer — but note `allow` is *not* a complete tool surface on its own; claude has no catch-all deny, so anything not explicitly denied and not caught by `unmatched = "deny"` is still reachable), `ask` pauses the run and puts the call to the operator (which is why it requires `[interactive] enabled = true` — `kata validate` rejects the combination otherwise), and `allow` lets it through too.

Rules use claude's own grammar — `Tool` or `Tool(specifier)`, `*` for any run of characters, a space before the `*` for prefix matching (`Bash(git diff *)` matches any command starting with `git diff`; without the space, `Bash(git diff*)` would also match `git diff-index`) — handed to claude verbatim. `deny` is evaluated before `allow`. Kata's own `ask_user`/`approve_tool` bridge tools are exempt from the rules entirely (`decided_by: "engine"`), so a strict deny policy can't silently switch interactivity off.

`mode = "auto"` hands every call the `allow` and `deny` rules do not resolve to claude's own built-in classifier instead of Kata's `unmatched` policy. The classifier approves routine work and blocks the destructive or externally-reaching call on its own judgment, and its defaults are claude's, since the classifier's tuning is not exposed. `allow` and `deny` are still written to the settings file and enforced by claude first. `unmatched` has no meaning under `auto`, and `validate` rejects `unmatched = "deny"` or `"allow"` under `auto`. The AI-SDLC build always runs under `auto` with generated deny rules.

An `ask` list (`ask = ["Bash(git push *)"]`) is the operator's entry point under `auto`: a matching call is routed to Kata's tool and pauses the run on the operator. Under `prompt` an `ask` rule does not pause by itself, since a call that reaches Kata's tool is settled by `unmatched`, and only `unmatched = "ask"` pauses. A non-empty `ask` list requires `[interactive] enabled = true` under both modes. `allow`, `deny` and `ask` are rejected under `bypass`, since nothing would enforce them.

**Nothing falls back automatically.** A spec that says `bypass` gets `bypass` on every machine, and fails loudly where that is forbidden, rather than quietly running under a different safety posture somewhere else. Changing posture is an edit to the spec.

A `permission.decided` event is emitted only for a check that reaches Kata itself — the `unmatched` policy, the operator, or one of Kata's own bridge tools (`decided_by: "engine"`). A call claude's settings (or its read-only auto-approve) resolved directly is never seen by Kata and produces no event at all, so the event stream is **not** a complete record of every permission check — only of the ones Kata answered:

```console
{"type":"permission.requested","id":"p2","tool":"Bash","input_summary":"rm -rf build/"}
# operator decides on stdin:
decide p2 deny build/ is not yours to delete
{"type":"permission.decided","id":"p2","tool":"Bash","input_summary":"rm -rf build/","allow":false,"decided_by":"operator","message":"build/ is not yours to delete"}
```

## Interactive runs

Any Kata run can pause mid-run and ask the operator a question; the Workbench (or any stdin-connected terminal) answers and the same `claude -p` session resumes with the answer fed back as a tool result.

Every run — whatever `[permissions] mode`, interactive or not — gets a Kata-hosted `ask_user` MCP tool and a retasking note so claude knows to call it at consequential forks, and passes `--disallowedTools AskUserQuestion`. Permission mode governs tool *approval*, not whether the model wants to ask a question: under `bypass` or `auto` claude still reaches for a question tool at a fork, and its built-in one has no UI under `claude -p`, so calling it terminates the session outright. `ask_user` is the channel that survives. claude calls it and blocks; the engine surfaces the question(s) and waits. **There is no automatic answer** — a question always waits on the operator.

```toml
[interactive]
enabled             = true   # default false — lets permission checks pause on you too
answer_timeout_secs = 600    # optional; bounds any operator wait, on any run
```

`enabled` no longer gates questions; it decides whether *permission checks* (`permissions.ask` rules, `unmatched = "ask"`) may also pause on the operator. `answer_timeout_secs` bounds every wait. An unattended run is never stuck on a question: if the engine's answer channel is closed — `kata run` with stdin at EOF, as in most CI — a question ends the run with **123** at once.

**Question kinds** (four, via three `kind` values):

- `confirm` — Yes/No two-button choice.
- `select` with `multi_select: false` — single-choice radio.
- `select` with `multi_select: true` — multiple-choice checkboxes.
- `text` — free-form typed answer.

**The back-channel (extends kata-cli stdin).** Beside `cancel` (and `decide`, which [permission prompting](#permissions) adds), questions add one more shape:

```
answer <id> <json>
```

`<id>` is the correlation id from the `ask.requested` event; `<json>` is the `answers: string[][]` payload — one inner array per question, carrying the chosen label(s) or typed text. `cancel` still works while awaiting (exits 130). A run whose question outlives `answer_timeout_secs`, or that nobody can answer because stdin is closed, exits **123** (nobody answered) — distinct from 124 (work timeout) so CI logs can tell the two apart.

**Worked example:**

```console
$ kata run my-spec.toml
{"type":"run.started","spec":"my-spec", ...}
{"type":"ask.requested","id":"q1","questions":[{"kind":"select","header":"auth","question":"Which auth approach?","options":[{"label":"JWT"},{"label":"session cookie"}],"multi_select":false}]}
# operator answers on stdin:
answer q1 [["JWT"]]
{"type":"ask.answered","id":"q1","answers":[["JWT"]]}
{"type":"run.completed","exit_code":0, ...}
```

## Embedding Kata in another app

Driving Kata from your own software — a GUI, an orchestrator, a CI step — is a first-class use. The `kata` binary is the single execution path the Workbench, the Shokunin orchestrator, and CI all share, and you can build on it two ways: spawn the binary and read its JSON-line events (any language), or depend on the `kata-core` crate and call `run()` in-process (Rust). Both are documented, with the event protocol, the control channel, the exit-code contract, and the full run-spec reference, in **[docs/consuming-kata.md](docs/consuming-kata.md)**.

## The family

Kata sits in a small family of craft-named tools. The ones with a screen share a visual language, so they read as siblings:

- **Shokunin** (職人, "craftsman") — the orchestrator. Runs many forms.
- **Kata** (型, "form") — this product. Defines and performs one exact form.
- **Hoshin** (方針, "direction", from hoshin kanri, the practice of turning one direction into aligned plans) — the change workflow. A Claude Code plugin that takes a change from intent to spec to plan, then through a test-driven build, review and pull requests. Kata's AI-SDLC mode drives it: hoshin decides the workflow, Kata runs its agents and shows its answers. It has no screen of its own; Kata is its face.
- **Andon** (行灯 / アンドン) — the line monitor. The factory andon is a stack light (green / amber / red) that signals line status and the cord you pull to stop the line. Kata borrows the andon's stack-light palette for its run-status semantics — that visual rhyme ties the family together.

## Project status & contributing

Kata is under active development — see [ROADMAP.md](ROADMAP.md) for milestone status and [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow. Design specs and plans live in `docs/superpowers/`; architecture notes for working in the codebase are in [CLAUDE.md](CLAUDE.md).

Licensed under [MIT](LICENSE).
