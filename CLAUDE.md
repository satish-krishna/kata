# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What Kata is

Kata is a launcher for single, headless coding-agent runs. You compose a *run-spec* (one precise, reproducible form for a job) and Kata runs it by driving `claude -p` to completion and observing it. The task reaches Claude as the first user message on its input, in streaming mode (`--input-format stream-json`), and Kata closes that input once the run begins to end, which is what lets Claude exit after its last result. Kata never owns the agent loop — it rents it via `claude -p` and controls the edges: the empty room (`--bare`, default-on but switchable per run), retasking (an appended/replacing system prompt), a curated kit (a disposable `--plugin-dir`), and the leash (turn cap, wall-clock timeout, optional worktree isolation, exit code).

The `kata` binary is the single execution path the GUI, the Shokunin orchestrator, and CI all share. `README.md` and `ROADMAP.md` carry the product vision and milestone status; design specs and plans live in `docs/superpowers/`.

**Before adding a run-spec field, an event, a CLI subcommand, or a Workbench pane, read [`docs/adding-a-feature.md`](docs/adding-a-feature.md).** Each shape has a regeneration chain that CI gates, and the common failure is getting that chain wrong rather than the code.

## Layout

A Cargo workspace plus a Tauri app. Four crates in `[workspace].members`:

- `crates/kata-core` — the engine library (`kata_core`). Also builds the `fake-claude` test binary. Modules: `spec` (the `RunSpec` contract: TOML/JSON load/save + pure `validate`), `catalog` (`discover` skills/plugins from user+project scopes, plus the embedded builtin kit), `builtin` (the plugins Kata ships, embedded at build time by `build.rs` and materialized under `<kata-home>/builtin/`: the repo's `.claude/plugins/kata/` workflow plugin, so `[plugins.kata]` resolves in any workdir, which user/project plugins of the same name shadow; and the hoshin plugin from `vendor/hoshin/`, which `with_bundled` adds to every run's kit and which replaces any installed hoshin in the catalog), `command` (`build_invocation` pins the exact claude flag set), `assemble` (build the disposable `--plugin-dir` with RAII temp cleanup), `ask` (the localhost bridge and the `mcp-ask` MCP server behind the `ask_user` and `approve_tool` tools), `run` (orchestrate the child, stream `KataEvent`s, enforce the leash, clean up), `event` (the normalized `KataEvent` protocol + `parse_stream_line` translating claude `stream-json`), `permission` (rule *syntax* validation and call-target rendering for `[permissions] mode = "prompt"` — it does not match rules; claude does, from a generated settings file), `given` (the items a run starts with: identity and parsing of `[given]` entries, `resolve` for the preview the Workbench shows before a run, `apply` for the claude flags and settings a switched-off item turns into, `status` for the verdict on the `run.given` event, and `lock` for the items that cannot be switched off), `bundle` (`kata bundle`: vendor a spec's kit into a portable folder), `changeset` (the git changeset behind `run.diff`), `worktree` (`leash.isolation = "worktree"`, made in process with `git2`; it refuses a repository whose filters or signing need an external program, through `hooks::needs_external`), `hooks` (runs a repository's git hooks the way git does, for the commits, switches and worktrees Kata makes itself), `proc` (the one way to start a child process, see "Child processes" below), `git` (`file_counts`, a diff's per-file line counts), and the Workbench's file-backed libraries `history` (past-run transcripts as `RunRecord`s), `katas` (saved run-specs) and `presets` (context presets), plus `fsutil`.
- `crates/kata-sdlc` — the AI-SDLC mode backend library (`kata_sdlc`), for hoshin 3.x: open a git repository and work from its `intent/` folder. Modules: `repo` (the whole mode: `view` reads a repository's systems, changes and contexts and a change's documents; `stage` decides a change's stage (intent, spec, plan, build, review), its pipeline steps (done, current, ahead) and the actions it offers, `HoshinOffer` with its note rule; `build_log` folds `build-log.jsonl` into the live task list; `review` reads `review.md`'s findings; `knowledge` reads every system's knowledge base for the screens (each file of each repository's context folder, and `policies.md`); `diff` reads what a change's branch changed against the default branch (committed and uncommitted files with hunks, and the files each build task's commit changed); `context` says whether a context file is stale, counted with libgit2; `accept` edits one `status` front matter line to accept or reopen a document; `delete` removes the folder of a change whose build has not started (the row's `deletable`; a row is `completed` once reviewed with no finding open); `checks` runs the plugin's check scripts; `machine` finds the plugin and says whether this machine can run the mode: plugin 3.0.0 or later, Node.js 22.18 or later or Bun, git and gh found on `PATH`; `runspec` builds the run-spec of each hoshin skill run (intent, spec, plan, build, review), and the reviewed change's Done run, which pushes its branch and opens its pull request unless one is open; every run that can publish asks the operator before `git push` and `gh pr create`), `permissions` (`rule_path`, the one owner of claude's rule shape for a path), `git` (the libgit2 reads `repo` needs), `frontmatter` (front matter reads and the status edit), `store` (the Workbench's mode choice in `<KATA_HOME>/workbench/settings.json`) and `testutil` (git fixtures, compiled for tests only). The Workbench backend links it in-process and `kata changes` prints the same values for other hosts.
  Kata ships hoshin: a vendored copy of the plugin (its manifest, skills and checks) lives in `vendor/hoshin/`, `kata-core` embeds it, every run loads it (see "Kata ships hoshin" below) and the mode runs its skills and checks; the tests run the same copy, so neither they nor CI need the plugin repository. Refresh it with `node scripts/vendor-hoshin-plugin.mjs` (from `../hoshin`, or the folder `KATA_HOSHIN_PLUGIN` names), then regenerate the CLI's golden event streams with `UPDATE_GOLDEN=1 cargo test -p kata-cli --test cli_it golden`, since every run's `run.given` lists hoshin's skills. The Workbench backend in `app/src-tauri/src/` adds `changes` (the `changes_*` commands over `kata_sdlc::repo`, `changes_context` and `changes_diff` included), `runs` (the table of live runs and the claim rule), `history` (every live run's events from its start, so a screen opened late replays the whole run), `close_guard` (closing the Workbench asks first, naming every live run, and cancels them all on a confirm: `CloseOutcome`), `versions` and `zoom`.
  The claim rule, in `runs.rs`: never two runs in one folder, and one run at a time.
- `crates/kata-cli` — the `kata` binary. Thin CLI over `kata-core` with seven subcommands: `init`, `validate`, `preview` (the run preview as JSON, through `given::resolve`, the call the Workbench's `preview_run` makes), `catalog`, `run`, `bundle`, `changes` (the hoshin 2.x repository mode for other hosts, over `kata_sdlc::repo`: `ready`, `repo`, `show`, `context`, `diff`, `set`, `delete`, `check`, `runspec`, each printing JSON), plus a hidden `mcp-ask` that every run depends on for `ask_user` (claude launches it as `<current exe> mcp-ask`).
- `app/src-tauri` — the Workbench desktop backend (`kata-app`). See "The Workbench" below.
- `dotnet/` — the .NET 10 Shokunin workflow steps NuGet package (`Kata.Workflows`, consuming `Shokunin.Workflows` from GitHub Packages) plus its test suite (`Kata.Workflows.Tests`). Ships the `kata` binary for five platforms as `runtimes/<rid>/native/kata[.exe]` (built by the publish workflow; `KataBinary` uses it when `Kata:BinaryPath` is empty), the streaming runner `IKataRunner` (`ProcessKataRunner`: live events plus the `answer`, `decide`, `say` and `cancel` control lines, so hosts can serve the `ask_user` and `approve_tool` tools), `kata-launch` (`KataLaunchStep` / `InProcessKataLauncher`, the headless Shokunin adapter over it) `kata-validate` (`KataValidateStep` / `InProcessKataValidator`) and `IKataPreviewer` (`kata preview`), carrying over Shokunin's .NET standards (`Directory.Build.props`, `Directory.Packages.props`, `global.json`, `System.Text.Json` `camelCase` + strict string enums, DI-primary step construction). Schema tests validate `KataRunSpecWriter` directly against `schema/kata-runspec.schema.json`. Published via `.github/workflows/publish-packages.yml`.

`examples/katas/` holds version-controlled reference run-specs (the superpowers brainstorm → plan → execute trio) with a README; they are documentation, not seeded at runtime.

## Where logic lives

Rust is the brains; the Workbench frontend is presentational. Every rule a spec, a context file or a decision table states is computed in `kata-sdlc` or `kata-core` and reaches the frontend as data through a Tauri command; a TypeScript ViewModel only filters, folds, formats and holds form state. A preview and the action it previews use the same Rust call, a command that the frontend needs for several items takes a list, and an operation across several repositories checks them all before it changes any. The full policy, with the decision test, is the `kata-architecture` skill (`.claude/skills/kata-architecture/SKILL.md`). Read it before deciding where a piece of behavior is computed.

## Child processes

Every child process in the workspace starts through `kata_core::proc::hidden_command`, which sets `CREATE_NO_WINDOW` on Windows so the Workbench never flashes a console window. `clippy.toml` bans `std::process::Command::new` and `tokio::process::Command::new` (`disallowed-methods`), so `cargo clippy --all-targets -- -D warnings` fails on a direct spawn; the only allow is inside `new_hidden`, the one place `CREATE_NO_WINDOW` is set, behind `hidden_command` (which `run_limited` starts through too). `hidden_command` refuses `git` and `gh` as programs (`SpawnRefused`) with no opt-out: checks are the plugin's hooks now, so Kata starts no program the engineer chose. Kata's own flows start nothing but `node` or `bun` (the plugin's checks), and `kata_core::proc::SpawnLog` is the test hook that records every program a flow starts. `kata_core::proc::run_limited` is the one time-limited runner (it kills the whole process tree on a timeout and keeps a bounded output tail); hooks and the plugin's checks use it. `process-wrap` is a unix-only `kata-core` dependency; on Windows the tree is killed through a job object (`windows-sys`). The opener plugin behind `open_url` was checked and needs no change: it calls `ShellExecuteExW` in process (`open` 5.3.5 with `shellexecute-on-windows`), which starts no console program.

The Workbench mode needs neither `git` nor `gh` installed; the AI-SDLC mode needs both on `PATH`, since the hoshin skills start them. The tests need `git` too: the fixtures in `kata-sdlc` and `kata-core` build repositories with the `git` command, so `cargo test --workspace` needs `git` on `PATH`, and Node.js 22.18 or later for the plugin's checks.

## Two contracts that cross language boundaries

These are the stable, language-neutral interfaces; `kata-core` is the reference implementation but the contract is not Rust-specific (Shokunin is .NET and consumes both).

- **The run-spec** (`spec::RunSpec`) — what to run. Serialized to TOML/JSON.
- **The event protocol** (`event::KataEvent`) — `run.started` / `assistant.text` / `tool.use` / `tool.result` / `turn` / `log` / `run.completed` / `run.error` / `run.cancelled` / `ask.requested` / `ask.answered` / `permission.requested` / `permission.decided`, one JSON object per line on the engine's stdout. `ask.requested` carries the question list and a correlation `id`; `ask.answered` carries the same `id` and the `answers: string[][]` — on any run, interactive or not, since every run gets the `ask_user` tool. The `permission.*` pair appears only under `[permissions] mode = "prompt"` or `"auto"`. `permission.decided` is emitted only for a check that reaches Kata's own tool — the `unmatched` policy, the operator, or one of Kata's own bridge tools (`decided_by: "engine"`); a call claude's settings resolve (its own `allow`/`deny`, or its built-in read-only auto-approve) is never seen by Kata and gets no event at all. `permission.requested` is emitted only for one that pauses the run on the operator.

`RunSpec` and the catalog/enum types are mirrored to TypeScript in `app/src/bindings/` by **ts-rs**, gated behind the `ts` Cargo feature. After changing any of these types, regenerate: `cargo test -p kata-core --features ts export_bindings`. Do not hand-edit `app/src/bindings/`.

The **run-spec** is also published as a JSON Schema at `schema/kata-runspec.schema.json`, generated from `RunSpec` via `schemars` (gated behind the `schema` Cargo feature) and stamped with `specSchemaVersion`. Regenerate after changing any run-spec type: `KATA_BLESS_SCHEMA=1 cargo test -p kata-core --features schema runspec_schema_artifact_is_fresh`. It is primarily an authoring aid (editor autocomplete via the `#:schema` directive that `kata init` embeds); CI fails on drift, same as the event schema.

The **event protocol** is published as a JSON Schema at `schema/kata-events.schema.json`, generated from `KataEvent` via `schemars` (gated behind the `schema` Cargo feature) and stamped with `protocolVersion`. Regenerate after changing any event type: `KATA_BLESS_SCHEMA=1 cargo test -p kata-core --features schema schema_artifact_is_fresh`. The Workbench's TS event types (`app/src/bindings/kata-events.ts`) are generated from that schema with `cd app && npm run gen:events`; `app/src/lib/events.ts` re-exports them and adds hand-written render/status helpers. CI fails on drift in either direction.

The `kata-sdlc` types the frontend reads (`Settings`, `HoshinRepoView`, `HoshinChangeView`, `HoshinOffer`, `HoshinRunRequest`, and friends) are mirrored to `app/src/bindings/` the same way: `cargo test -p kata-sdlc --features ts export_bindings`. Do not hand-edit them.

The `kata-app` types the frontend reads (`CloseOutcome`, `RunningLine`, `HistoryEntry`, `Versions`, and friends) are mirrored the same way: `cargo test -p kata-app --features ts export_bindings`. Do not hand-edit them.

## Exit-code semantics (the leash)

The engine maps run outcomes to process exit codes, and the CLI surfaces them: turn cap → **125**, wall-clock timeout → **124**, answer deadline exceeded → **123**, budget ceiling reached → **122**, cancel → **130**. The CLI itself uses **1** for validation failure and **2** for load/parse error. Preserve these — they are part of the CI/orchestrator contract. Exit 123 is reached when an operator wait exceeds `answer_timeout_secs`, or at once when nobody can answer (the engine's answer channel is closed — kata-cli's stdin at EOF); it is distinct from 124 so CI logs can tell "work ran too long" from "nobody answered." Exit 122 is reached only when `leash.max_budget_usd` is set and claude stops on its native `--max-budget-usd` (a post-turn check, so the actual spend can overshoot the ceiling by up to one turn); the engine detects the `error_max_budget_usd` result subtype and overrides claude's generic exit 1. Exit 125 is only reachable when `leash.max_turns` is set; an unset cap means unlimited turns, bounded only by the wall-clock timeout (exit 124). Exit 123 covers both kinds of operator wait — an unanswered `ask.requested` and an undecided `permission.requested`.

## Permissions

A run's permission posture is explicit and never inferred. `[permissions] mode` is `bypass` by default (`--dangerously-skip-permissions`, what every run did before the field existed); `prompt` swaps that flag for `--permission-prompt-tool mcp__kata-ask__approve_tool`, which is the route on a machine whose managed settings set `permissions.disableBypassPermissionsMode`. **There is deliberately no automatic fallback between these modes** — a run whose safety posture changed silently between machines is not reproducible.

Kata does not match rules. Under `mode = "prompt"` the spec's `allow`/`deny` are written verbatim into a generated claude `--settings` file, and claude enforces them itself — before it would ever consult the prompt tool, and before its own built-in read-only auto-approve (`git status`, `git log`, `ls`, `cat`, …). That means a `deny` rule reaches even a read-only command, which an engine-side matcher never could, because it never saw those calls at all. `--permission-prompt-tool mcp__kata-ask__approve_tool` only carries the `unmatched` policy: a call settings don't resolve comes back to Kata, which applies `unmatched` (`deny`/`allow` resolve immediately, `ask` pauses on the operator). `permissions.unmatched = "ask"` requires `[interactive] enabled = true` and `validate` rejects the combination otherwise, since nothing else could answer.

`mode = "auto"` passes `--permission-mode auto` alongside the same `--permission-prompt-tool`, handing every call its `allow`/`deny` rules don't resolve to claude's own built-in classifier in place of Kata's `unmatched` policy. The classifier auto-approves routine work and blocks the destructive or externally-reaching call on its own judgment. `permissions.allow` and `permissions.deny` are still written to the settings file and enforced by claude before the classifier ever runs — a `deny` blocks a matching call, an `allow` pre-approves one — exactly as under `prompt`. `permissions.ask` is the operator's only entry point under `auto`: a matching call is routed to Kata's `approve_tool` bridge and pauses the run. Under `prompt` an `ask` rule does not pause by itself (a call that reaches Kata's tool is settled by `unmatched`), but `validate` still requires `[interactive] enabled = true` for a non-empty `ask` list under either mode. `unmatched` has no meaning under `auto`, since the classifier is itself the unmatched handler; `validate` rejects a spec that sets `mode = "auto"` together with `unmatched = "deny"` or `"allow"` (it compares against the default, so `"ask"` passes). The classifier's own tuning knobs (an `autoMode` settings block for `environment`, `soft_deny`, `hard_deny`) are out of scope for now, so every `auto` run currently gets claude's conservative built-in defaults.

## Kata ships hoshin

Every run loads the hoshin plugin Kata was built with, whether or not its spec names it. `kata_core::builtin::with_bundled` adds `hoshin` to the spec's kit at the top of `run`, and `kata_core::given::preview` (the call behind `kata preview` and the Workbench's `preview_run`) does the same, so the preview shows the kit the run gets. The saved spec is never changed. The catalog offers Kata's copy in place of any installed hoshin, so every machine runs the same version; an installed hoshin is switched off for the run like any plugin the kit replaces. A spec that names `[plugins.hoshin]` keeps its own settings for it, and a spec that wants a run without it switches it off with `[given] plugins = ["run-spec:plugin:hoshin"]`. The `kata` workflow kit is not always on and is still shadowed by an installed plugin of its name.

Kata's own kit is the copy of a plugin a run loads: an installed plugin with the name of one the spec's `[plugins]` brings is switched off for the run (`LockReason::Replaced`), and so is every item it brings, so a user-installed hoshin never shadows the kit's.

Every AI-SDLC run runs under `mode = "auto"` with generated deny rules, because the bypass posture cannot carry deny rules; the plan is approved like the intent and the spec, by accepting `plan.md` (its `status` line), and the build runs from the accepted plan and may not edit it. The rules are built in Rust by `kata_sdlc::repo::runspec`, with `kata_sdlc::permissions::rule_path` as the one owner of the shape, and on Windows claude only honors them in one shape: `Edit(path)` rules (a `Write(path)` rule is ignored; `Edit` covers every editing tool) with the path in the colon-less, lowercase-drive form, so `D:\ws` becomes `//d/ws`. A `D:/ws` or `Write(...)` rule is silently not enforced. The proofs are in `crates/kata-core/tests/run_it.rs`; do not change the rule shape without re-running them. The rules cover claude's editing tools; a write made from a shell inside a run is not covered by them, an accepted gap.

Permission mode governs tool *approval*, not whether claude asks questions — under `bypass` and `auto` the model still reaches for its built-in `AskUserQuestion` at a fork, and headless that call kills the session outright. So on **every** run, whatever the mode and whether or not `[interactive]` is on, `command::build_invocation` passes `--disallowedTools AskUserQuestion` and `run` wires Kata's `ask_user` tool plus its retasking note. A question always pauses on the operator — there is no automatic answer; `answer_timeout_secs` bounds the wait, and a run whose answer channel is closed exits 123 immediately rather than hanging with its work clock paused. `[interactive] enabled` now only decides whether *permission checks* may pause on the operator. Do not gate `ask_user` or the disallow on interactivity again. The `kata-ask` server entry carries `"alwaysLoad": true` (and `ask_user` its `anthropic/alwaysLoad` meta): claude defers MCP tools behind its tool search and connects servers in the background by default, and a skill that asks on its first turn then reports `ask_user` as not available. Keep it.

## The Workbench (`app/`)

A Tauri v2 desktop app: Angular 22 SPA frontend (`app/src/`, the angular-jig template, SpartanNG primitives, TypeScript) over a Rust backend (`app/src-tauri/`). Layout A: compose the run-spec on the left, observe the run on the right. The routes are `` (the Workbench), `/library` and `/changes` (the hoshin 2.x change screens, `KataChangesScreen` from the run screens package over the Tauri `changes_*` commands; `?folder=` and `?change=<system>/<change>` open one directly). The mode choice is `/mode`; its AI-SDLC mode opens `/changes`. The change screens' runs go through the same `run_spec` sidecar path, over `app/src/app/changes/workbench-changes.ts`, and their browser fixtures are `app/src/app/lib/changes-mock.ts`.

The backend splits its relationship with the engine deliberately (see `app/src-tauri/src/lib.rs`):

- It **links `kata-core` in-process** for the cheap, pure operations — `catalog`, `load_spec`, `save_spec`, `validate_spec` are `#[tauri::command]` one-liners over the library.
- It tracks every live run in a table (`app/src-tauri/src/runs.rs`) and refuses a second run while one is live.
- It **spawns the `kata` sidecar binary** for the one impure operation, `run_spec`: serialize the spec to a temp file, spawn `kata run` in the spec's workdir, and relay its JSON-line `KataEvent`s to the webview over the `kata://event` channel. `cancel_run` writes a `cancel` line to the engine's stdin (the engine traps it, kills claude, cleans up, emits `run.cancelled`), falling back to a hard kill. This keeps the GUI on the engine's single execution path.

The run screens also ship as an npm package, `@satish-krishna/kata-runner`, for hosts other than the Workbench (Dojo hosts it as a built-in module). `app/src/app/runner/` holds `KataRunnerScreen`, its ViewModel and the `KataRunnerBackend` port the host implements (list, start, a run's events from its first one, `answer`, `decide`, `say`, `cancel`, plus `kata catalog` and `kata validate`); the screen reuses the Workbench's compose and observe panes and `reduce`. `npm run build:lib` (in `app/`) builds it with ng-packagr through `app/package/build-lib.mjs`, which rewrites the path aliases, renames Kata's `--accent` tokens to `--kr-accent` (spartan's `--accent` is a hover surface), and writes a `styles.css` whose colours come from the host's spartan tokens (`app/package/theme.css`). It also ships `KataChangesScreen` for hoshin 2.x repositories under `provideKataChanges({ backend, runner, host })` (`app/src/app/runner/changes-backend.ts`), whose `backend` a web host implements over `kata changes` (`IKataChanges`). Its imports must stay clear of the Workbench's transport, stores and AI-SDLC screens; the build fails if one is bundled. A `v*` tag publishes it to GitHub Packages beside `Kata.Workflows`.

The frontend stays **presentational**. Every backend call goes through the abstract `KataTransport` (`app/src/app/core/transport/`): `provideKataTransport` picks `TauriTransport` (`invoke`/`listen`) under Tauri and `MockTransport` (fixtures and a scripted run timeline from `app/src/app/lib/mock.ts`) in a plain browser, once at bootstrap. `RunStore` (`app/src/app/core/run/run.store.ts`) folds the relayed `KataEvent`s into run state; each routed screen is a thin component over a component-scoped ViewModel that reads the stores and calls the transport.

**Design rules are non-negotiable and live in `app/CLAUDE.md`** (the dark "sumi-ink" system, single Hanada-azure accent, IBM Plex type, andon status palette). Read it before touching anything visual. Style only against CSS custom properties — never hard-code a hex value. The full system + per-component specs are in `design/README.md`; pixel references in `design/prototype/` are HTML/React — recreate in Angular, never copy.

## Commands

Rust (run from repo root):

- Build: `cargo build --locked`
- Test the engine: `cargo test -p kata-core -p kata-cli` — no prerequisites, and it is what you want for engine work.
- Test the workspace: `cargo test --workspace` **needs the sidecar staged first** (`node app/scripts/stage-sidecar.mjs`, or `cd app && npm run sidecar`). The `kata-sdlc` and `kata-cli` tests run the vendored hoshin checks, so they also need Node.js 22.18 or later on `PATH`. `app/src-tauri` declares the `kata` binary as a Tauri `externalBin`, so its build script fails with `resource path binaries\kata-<target-triple> doesn't exist` on a clean checkout. CI stages it before this step; do the same locally.
- A single test: `cargo test -p kata-core <name>` or `cargo test -p kata-cli --test cli_it <name>`
- Test as CI sees the machine: `node scripts/test-clean-home.mjs --workspace` runs `cargo test` with `HOME` and `USERPROFILE` pointed at an empty folder under `target/` and `KATA_HOME` cleared, so a test that passes only because this machine has a plugin, a skill or a Kata home installed fails here instead of on CI. It takes any `cargo test` arguments. Run it before pushing a test that reads the catalog or the Kata home. It is not a cargo `[env]` setting on purpose: that would also empty the home for `cargo run` and `npm run tauri:dev`.
- Format (must be clean; **CI gates this**): `cargo fmt --all --check` (run `cargo fmt --all` to fix). Note it is workspace-wide, so it can surface pre-existing drift in files you did not touch.
- Lint (must be clean): `cargo clippy --all-targets -- -D warnings`
- Regenerate TS bindings after type changes: `cargo test -p kata-core --features ts export_bindings` (writes `app/src/bindings/`; the event types there come from `npm run gen:events`, below)

Workbench scripts (run from repo root; install `app/` dependencies automatically if missing):

- Build release (installers, or binary + sidecar only with `--no-bundle`): `node build-workbench.mjs [--no-bundle]`
- Start desktop dev / browser mock / built release binary: `node start-workbench.mjs [--browser | --release]`
- Script tests: `node --test scripts/workbench-scripts.test.mjs`

App (run from `app/`):

- Browser dev (fixtures, no native backend): `npm start` → `http://localhost:1420`. `http://localhost:1420/?demo=run` auto-starts the scripted Observe-pane run for screenshots.
- Real desktop app with the live engine: `npm run tauri:dev` — this first stages the `kata` sidecar (`scripts/stage-sidecar.mjs` builds `kata-cli` and copies it to `src-tauri/binaries/kata-<target-triple>`), then launches Tauri. A real run needs an authenticated `claude` on PATH.
- Lint (the house rules, ESLint) and the CSS token gate: `npm run lint`, `npx stylelint "src/**/*.css"`
- Production build: `npm run build` (outputs to `app/dist/angular-jig/browser`, which Tauri's `frontendDist` serves)
- Frontend tests: `npm test -- --watch=false` (Vitest through `ng test`)
- Regenerate the TS event types from `schema/kata-events.schema.json`: `npm run gen:events`
- Browser gates (need Playwright Chromium): `npm run check:boot` (every route renders), `npm run check:interaction` (every overlay opens and closes), `npm run check:parity` (pixel diff against the frozen baseline in `app/parity/baseline/`; local only, the baseline is Windows-rendered; `-- --only a,b` checks named views, and `-- --update --only a,b` re-blesses the named views with the owner's sign-off), `npm run check:responsive` (1280 and 1600 for every route), `npm run check:wiring` (fails on a public ViewModel or component member no template references), `npm run screenshots` (capture the README and release images)

.NET (run from `dotnet/`, with `SHOKUNIN_NUGET_TOKEN` set for GitHub Packages):

- Restore & build: `dotnet restore Kata.Workflows.sln && dotnet build Kata.Workflows.sln --no-restore --configuration Release -maxcpucount:1`
- Test: `dotnet test Kata.Workflows.sln --no-build --configuration Release -maxcpucount:1`
- Pack: `dotnet pack src/Kata.Workflows/Kata.Workflows.csproj --no-restore --configuration Release -p:Version=<semver> -maxcpucount:1`

## Testing notes

- The engine's integration tests drive the offline `fake-claude` binary via the `KATA_FAKE_MODE` env var (`crates/kata-core/tests/run_it.rs`). These tests mutate process-global env and are marked `#[serial]`; don't remove that.
- The opt-in real-claude smoke test asserts a genuinely successful run, so it needs an authenticated `claude` on PATH. It runs only when `KATA_SMOKE_REAL` is set; unset it skips.
- Per the roadmap workflow: TDD, `cargo fmt --all --check` and clippy clean, `cargo build --locked` green, frequent commits on a `feat/<milestone>` branch.

<!-- hoshin:start -->
<!-- generated by hoshin setup from intent/workspace.md; edit outside this block -->
# hoshin repository

This repository is its own hoshin master (single-repo layout): the product's code, the marker `.hoshin.json` and the hoshin documents under `intent/` all live here. It holds one system, `kata`, made of the apps below; each app is a folder of this repository. Work in a sibling folder of this repository is not part of the system, and these instructions do not apply to it.

The hoshin setup skill generates this text from `.hoshin.json`. To change it, change the marker and rerun setup rather than editing it.

## Apps

| App | Folder | Context | Staleness check |
|---|---|---|---|
| kata | `.` | `intent/kata/context/kata.md` | `git rev-list --count <source_commit>..HEAD -- . ":(exclude)intent" ":(exclude).hoshin.json"` |

The system's policies are in `intent/kata/policies.md`; a policy row that names an app applies only to changes that touch that app.

## Before designing anything

Before writing a spec, a design, a plan, or a proposal that changes how the system behaves:

1. Work out which apps the work touches, from the table above.
2. Read the context file of every app it touches. It describes what the app does in business terms. If it does not exist yet, say so; the hoshin context skill builds it.
3. Read the system's `policies.md` for the policy areas and their owners.
4. Before relying on a context file, compare its `source_commit` with the app: run the app's staleness check from the table, with the file's `source_commit` in place of `<source_commit>`. If the count is above zero, or the command fails because the commit no longer exists, say that the file may be out of date; the hoshin context skill refreshes it.

How to read a context file:

- Under **Rules the system enforces**, each rule carries one tag. `seen in code` and `confirmed by engineer` describe current, deliberate behavior that a design keeps unless it says otherwise and names who has to agree. `intent unknown` is an open question: the code does it, but nobody could say whether it is still wanted, so a design must not settle it on its own; ask the product owner.
- **Known oddities** are workarounds, leftovers and special cases, recorded without judgment; never treat one as current behavior to keep. One the engineer called a bug or obsolete (its text says so) can be dropped. Any other oddity a design touches is an open question, like an `intent unknown` rule: ask the product owner rather than keeping it or designing it away.

## Working in an app

Each app's own instructions govern code inside it: a `CLAUDE.md` in its folder, `CONTRIBUTING.md`, coding conventions, and lint or formatter configuration. Apps differ in their build and test commands, so run an app's own, from its folder.

## How changes are made

Not sure which track a request takes? The hoshin `start` skill takes a brief description of anything, from a feature to a bug, and routes it. A bug fix or a small enhancement that stays in one app, changes no business rule in its context file and fits in three plan tasks takes the light track: the hoshin `fix` skill writes and accepts its documents in one run, then `build` and `review` run as for any change. Any other change goes through the hoshin skills in order, each with its own document under `intent/kata/<change>/`: `intent` (the product owner's what and why), `spec`, `plan`, then `build` for each app the plan names.

A session given a plan task (a brief naming a task `T<n>` and the scenarios it covers) works from that brief: the brief is its scope, and it does not reread every context file.
<!-- hoshin:end -->
