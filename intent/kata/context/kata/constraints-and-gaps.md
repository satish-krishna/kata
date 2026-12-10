# Constraints and gaps: kata

## Known gaps

| ID | Gap | Workaround |
|---|---|---|
| gap.multi-repo-systems | The AI-SDLC mode opens one repository and its own `intent/` folder; a system whose code spans several repositories beside a master repository cannot be worked as one change. | Work each repository's documents in that repository, or run the hoshin skills from Claude Code. |
| gap.parallel-runs | The Workbench runs one run at a time, so two changes cannot be written or built at once, even in different repositories (C171). | Run the second job from the `kata` program or Claude Code. |
| gap.shell-writes | The deny rules on a change's documents cover Claude's editing tools only; a write made from a shell inside a run is not denied. | None; Claude's classifier judges shell commands. |
| gap.acceptance-uncommitted | Accepting or rejecting a document is not committed until a later skill run commits it (C179). | Commit by hand, or run the next step. |
| gap.no-light-track | There is no fix or triage track in the Workbench: every change goes through intent, spec, plan, build and review. | Use the hoshin fix skill from Claude Code. |
| gap.pull-request-state | The Workbench does not show a change's pull request or whether it merged; Done's run gives the address in its output only. | Read the Done run's output, or GitHub. |
| gap.checks-on-demand | The plugin's checks run only when the engineer asks (C188), not after each run or before Done. | Press Run checks before accepting or finishing. |
| gap.workflow-plugin-1x | A repository set up with hoshin 1.x or the earlier ai-sdlc workflow cannot be opened or migrated from the Workbench (C201). | Upgrade with the hoshin plugin's own tools. |

## Known oddities

| Oddity | Provenance | Note |
|---|---|---|
| The tests that prove switch-off against a real Claude are opt-in, and some edit the engineer's real Claude setup, so CI skips them. Two proofs that need an API key (what the empty room loads, and a trivial real run) were not re-run on 2.1.311. | seen in code | `crates/kata-core/tests/run_it.rs`. |
| Catalog discovery falls back to the current folder when no home folder is known, and does not de-duplicate a skill installed both personally and in the project. Both are on the roadmap backlog. | seen in code | `catalog::DiscoveryRoots::defaults`. |
| Switching off a project hook is not fully faithful (C75): the project's skills, agents and commands reappear under a "kata-proj" prefix, project tool servers report a different source, standing instructions in subfolders are lost, and imports inside copied instruction files are not followed. | seen in code | `given::apply`. |
| The plugin floor is 3.0.0, but the `kata changes` help text and the version line's tests still speak of hoshin 2.0.0 or 2.x, and the plugin finder still accepts a 2.x plugin by its skills before the version check refuses it. Since Kata ships hoshin, the finder only meets an installed plugin in a Kata built without its copy. | seen in code | `crates/kata-cli/src/changes.rs`, `versions.rs`, `machine::plugin_in`. |
| A pre-release of the hoshin plugin, such as 3.0.0-beta, passes the 3.0.0 floor, while a Claude Code pre-release fails its floor (C91). | intent unknown | `machine::at_least` drops the pre-release part. The 1.x rule said a pre-release was never enough; nobody said whether that still applies. Reachable now only if Kata ships a pre-release, or through an installed hoshin in a Kata built without its copy. |
| The repository's instructions say the AI-SDLC mode needs git and GitHub's command-line tool on the path; the mode shows whether each is found and blocks nothing without them (C170). | seen in code | `machine::readiness` against `CLAUDE.md`. |
| Context freshness excludes only `intent/`, while this repository's own staleness check also excludes its `.hoshin.json` marker, so a commit touching only the marker reads as out of date in the Workbench. | seen in code | `context::freshness`. |
| The view of what changed shows the branch checked out now, whichever change is open; opening a change while another branch is checked out shows that branch's work. | seen in code | `diff::diff` reads `HEAD`. |
| The backend can open a web address in the default browser (web addresses only), but no screen calls it any more. | seen in code | `open_url` and `web_url` in the Workbench backend. |
| Whether a change offers anything while its run is live is decided in the screen, not by the backend's own rule for it, which no host calls (C178). | seen in code | `HoshinAction::offered`. |
| The run-spec start-up code of the .NET package is copied across its launcher, validator and changes client, each wrapping `.cmd` and `.bat` programs in the Windows command shell. | seen in code | `BuildStartInfo` in `dotnet/src/Kata.Workflows`. |
| A Kata built without its hoshin copy (a crate built outside this repository) quietly falls back to whatever hoshin is installed, while the version line's own description says not found means built without the copy. | seen in code | `catalog::discover_builtin` skips the replacement when nothing was embedded; `versions::Hoshin::NotFound`. |
