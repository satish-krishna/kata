# Kata architecture map

Read this before adding, moving or renaming a module, a crate, a Tauri command or a `kata` subcommand. It maps every module to what it owns. When you add or remove one, update its line here in the same change; the module's own doc comment in `lib.rs` or `mod.rs` is the authority when the two disagree.

## `crates/kata-core`: the engine (`kata_core`)

Also builds the `fake-claude` test binary.

- `spec`: the `RunSpec` contract, TOML/JSON load and save, and the pure `validate`.
- `catalog`: `discover` finds skills and plugins in the user and project scopes, plus the embedded builtin kit.
- `builtin`: the plugins Kata ships, embedded at build time by `build.rs` and materialized under `<kata-home>/builtin/`. One is the repo's `.claude/plugins/kata/` workflow plugin, so `[plugins.kata]` resolves in any workdir; a user or project plugin of the same name shadows it. The other is the hoshin plugin from `vendor/hoshin/`, which `with_bundled` adds to every run's kit and which replaces any installed hoshin in the catalog.
- `command`: `build_invocation` pins the exact claude flag set.
- `assemble`: builds the disposable `--plugin-dir`, with RAII temp cleanup.
- `ask`: the localhost bridge and the `mcp-ask` MCP server behind the `ask_user` and `approve_tool` tools.
- `run`: orchestrates the child, streams `KataEvent`s, enforces the leash, cleans up.
- `event`: the normalized `KataEvent` protocol, and `parse_stream_line`, which translates claude's `stream-json`.
- `permission`: rule syntax validation and call-target rendering for `[permissions] mode = "prompt"`. It does not match rules; claude does, from a generated settings file.
- `given`: the items a run starts with. Identity and parsing of `[given]` entries; `resolve` for the preview the Workbench shows before a run; `apply` for the claude flags and settings a switched-off item turns into; `status` for the verdict on the `run.given` event; `lock` for the items that cannot be switched off.
- `bundle`: `kata bundle`, which vendors a spec's kit into a portable folder.
- `changeset`: the git changeset behind `run.diff`.
- `worktree`: `leash.isolation = "worktree"`, made in process with `git2`. It refuses a repository whose filters or signing need an external program, through `hooks::needs_external`.
- `hooks`: runs a repository's git hooks the way git does, for the commits, switches and worktrees Kata makes itself.
- `proc`: the one way to start a child process (see "Child processes" in `CLAUDE.md`).
- `claude`: which `claude` program Kata runs (`KATA_CLAUDE_BIN`, else `claude`) and the oldest version it accepts.
- `control`: the grammar of the stdin control lines that carry free text, today `say`.
- `git`: `file_counts`, a diff's per-file line counts.
- The Workbench's file-backed libraries: `history` (past-run transcripts as `RunRecord`s), `katas` (saved run-specs) and `presets` (context presets).
- `fsutil`.

## `crates/kata-sdlc`: the AI-SDLC mode backend (`kata_sdlc`)

For hoshin 3.x: open a git repository and work from its `intent/` folder. The Workbench backend links it in process, and `kata changes` prints the same values for other hosts.

- `repo`, the whole mode:
  - `view` reads a repository's systems, changes and contexts, and a change's documents.
  - `stage` decides a change's stage (intent, spec, plan, build, review), its pipeline steps (done, current, ahead) and the actions it offers; `HoshinOffer` carries its note rule.
  - `build_log` folds `build-log.jsonl` into the live task list.
  - `review` reads `review.md`'s findings.
  - `docs` reads a change's intent, spec and plan: front matter, the spec's rules and scenarios, the plan's tasks.
  - `knowledge` reads every system's knowledge base for the screens: each file of each repository's context folder, and `policies.md`.
  - `diff` reads what a change's branch changed against the default branch: committed and uncommitted files with hunks, and the files each build task's commit changed.
  - `context` says whether a context file is stale, counted with libgit2.
  - `accept` edits one `status` front matter line to accept or reopen a document.
  - `delete` removes the folder of a change whose build has not started (the row's `deletable`); a row is `completed` once reviewed with no finding open.
  - `checks` runs the plugin's check scripts.
  - `machine` finds the plugin and says whether this machine can run the mode: plugin 3.0.0 or later, Node.js 22.18 or later or Bun, and `git` and `gh` on `PATH`.
  - `runspec` builds the run-spec of each hoshin skill run (intent, spec, plan, build, review) and of the reviewed change's Done run, which pushes its branch and opens its pull request unless one is open. Every run that can publish asks the operator before `git push` and `gh pr create`.
- `permissions`: `rule_path`, the one owner of claude's rule shape for a path.
- `git`: the libgit2 reads `repo` needs.
- `frontmatter`: front matter reads and the status edit.
- `store`: the Workbench's mode choice, tickets switch and Jira email in `<KATA_HOME>/workbench/settings.json`.
- `tracker`: tickets, from one tracker per system. `config` reads `intent/<system>/tracker.json` (Jira or a GitHub project, the site, the project, and the field mappings and defaults; a leftover `jira.json` reads as Jira until the next save replaces it). `jira` talks to Jira's REST API, Cloud and Data Center; `github` talks to GitHub's GraphQL API for Projects v2, where a move sets the project's Status field. `token` keeps each token in the OS credential store (service `kata`, account `jira:<host>` or `github:<host>`) or takes it from `KATA_JIRA_TOKEN` or `KATA_GITHUB_TOKEN`, never from a file, a run-spec, an event or a log. A new change can start from a ticket, and a ticket moves only when the engineer clicks Move ticket.
- `testutil`: git fixtures, compiled for tests only.

## `crates/kata-cli`: the `kata` binary

A thin CLI over `kata-core` with seven subcommands:

- `init`, `validate`, `catalog`, `run`, `bundle`.
- `preview`: the run preview as JSON, through `given::resolve`; the call the Workbench's `preview_run` makes.
- `changes`: the hoshin 3.x repository mode for other hosts, over `kata_sdlc::repo`, each printing JSON: `ready`, `repo`, `show`, `context`, `diff`, `set`, `delete`, `check`, `runspec`, and `ticket` (`status`, `show`, `moves`, `move`, `whoami`, `setup`, which writes a system's `tracker.json` from a `TrackerSetup`, the first time too, and `login --tracker`, which reads the token from standard input). Tickets are on for a call through `KATA_TICKETS_ENABLED`, with the Jira email in `KATA_JIRA_EMAIL`.
- A hidden `mcp-ask` that every run depends on for `ask_user`; claude launches it as `<current exe> mcp-ask`.

## `app/src-tauri`: the Workbench backend (`kata-app`)

- `lib.rs`: the in-process commands over `kata-core` (`catalog`, `load_spec`, `save_spec`, `validate_spec`, `preview_run`) and the sidecar run path (`run_spec`, `cancel_run`).
- `changes`: the `changes_*` commands over `kata_sdlc::repo`, `changes_context` and `changes_diff` included.
- `runs`: the table of live runs and the claim rule (never two runs in one folder, and one run at a time).
- `history`: every live run's events from its start, so a screen opened late replays the whole run.
- `close_guard`: closing the Workbench asks first, naming every live run, and cancels them all on a confirm (`CloseOutcome`).
- `brand`: the brand bundle (Dojo's `brand.json`, `schemaVersion` 1) the Workbench runs under: found from `KATA_BRAND`, then `<kata-home>/brand/`, then the built-in bundle in `app/src-tauri/brand/kata/`; checked (every colour token for both themes, assets inside the bundle, WCAG AA contrast) and rendered to the `--brand-*` stylesheet. `get_brand` answers a `BrandLoad`; `set_theme` remembers the light or dark theme in `<kata-home>/workbench/theme.json`. Its tests keep `app/src/styles/kata/tokens/brand.css` equal to the built-in bundle rendered, and accept Dojo's sample bundles (`tests/brands/`).
- `versions`, `zoom`.

## `app/src`: the Workbench frontend

- Routes: `` (the Workbench: compose the run-spec on the left, observe the run on the right), `/library`, `/mode` (the mode choice; its AI-SDLC mode opens `/changes`) and `/changes` (`KataChangesScreen` over the Tauri `changes_*` commands; `?folder=` and `?change=<system>/<change>` open one directly).
- The change screens' runs go through the same `run_spec` sidecar path, over `app/src/app/changes/workbench-changes.ts`; their browser fixtures are `app/src/app/lib/changes-mock.ts`.
- Every backend call goes through the abstract `KataTransport` (`app/src/app/core/transport/`). `provideKataTransport` picks `TauriTransport` (`invoke`/`listen`) under Tauri and `MockTransport` (fixtures and a scripted run timeline from `app/src/app/lib/mock.ts`) in a plain browser, once at bootstrap.
- `BrandStore` (`app/src/app/core/brand/brand.store.ts`) asks for the brand in an app initializer, before the first screen renders, and applies it: the brand stylesheet after `styles.css`, the bundle's fonts, the favicon, the title and the `dark` class on `<html>`. A refused bundle shows `BrandProblemPage` in place of every screen. The Workbench's colour, font and radius tokens (`tokens/colors.css`, `tokens/brand-shape.css`) derive from `--brand-*`, so a bundle restyles every screen.
- `RunStore` (`app/src/app/core/run/run.store.ts`) folds the relayed `KataEvent`s into run state. Each routed screen is a thin component over a component-scoped ViewModel that reads the stores and calls the transport.
- `app/src/app/runner/`: the `@satish-krishna/kata-runner` package. `KataRunnerScreen`, its ViewModel and the `KataRunnerBackend` port the host implements (list, start, a run's events from its first one, `answer`, `decide`, `say`, `cancel`, plus `kata catalog` and `kata validate`); it reuses the Workbench's compose and observe panes and `reduce`. `KataChangesScreen` ships under `provideKataChanges({ backend, runner, host })` (`changes-backend.ts`), whose `backend` a web host implements over `kata changes` (`IKataChanges`).

## `dotnet/`: `Kata.Workflows`

The .NET 10 Shokunin workflow steps NuGet package, consuming `Shokunin.Workflows` from GitHub Packages, plus its tests (`Kata.Workflows.Tests`).

- Ships the `kata` binary for five platforms as `runtimes/<rid>/native/kata[.exe]`, built by the publish workflow; `KataBinary` uses it when `Kata:BinaryPath` is empty.
- `IKataRunner` (`ProcessKataRunner`): the streaming runner, with live events plus the `answer`, `decide`, `say` and `cancel` control lines, so hosts can serve the `ask_user` and `approve_tool` tools.
- `kata-launch` (`KataLaunchStep` / `InProcessKataLauncher`): the headless Shokunin adapter over it. `kata-validate` (`KataValidateStep` / `InProcessKataValidator`). `IKataPreviewer` (`kata preview`). `IKataChanges` (`kata changes`).
- Carries Shokunin's .NET standards: `Directory.Build.props`, `Directory.Packages.props`, `global.json`, `System.Text.Json` `camelCase` with strict string enums, DI-primary step construction.
- Schema tests validate `KataRunSpecWriter` against `schema/kata-runspec.schema.json`. Published by `.github/workflows/publish-packages.yml`.
