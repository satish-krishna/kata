# hoshin

A Claude Code plugin that takes a change from a product owner's intent to an accepted spec, then plans it and builds it test first, a subagent per task, held to the spec by readable checks at the end of each turn and in CI.

Up to 1.x, hoshin ran each change through its own program: lifecycle events, a gate, a guard and recorded red and green. 2.0.0 drops that engine for a lighter premise: with the right context, intent and spec, a current model plans and builds the change itself, and the checks catch drift from the spec.

Build and tests catch regressions, but not drift from the spec, because they don't know the spec exists. So hoshin keeps one link that plain CI lacks: every scenario of the spec is proved by a test that ran and passed with `<change>/<scenario ID>` in its name, and no test names a scenario the spec doesn't have.

## Install

```
/plugin install hoshin --marketplace satish-krishna/hoshin
```

Or `/plugin marketplace add satish-krishna/hoshin`, then `/plugin install hoshin@hoshin`. For a one-off session from a checkout, use `claude --plugin-dir <checkout>`. The repository is private, so installing needs read access to it through your git credentials. The checks need Node 22.18 or later, or Bun.

## Skills

| Skill | Produces | Stop hook |
|---|---|---|
| `/hoshin:context` | `intent/<system>/context/<repo>/`: what the system does today, in business language, as a short `overview.md` linking down to its rules (each numbered and tagged with its provenance), capabilities, domain terms, integrations, gaps and oddities, and optional Mermaid workflows and screenshots; the one set of docs for a repository, which Dojo's knowledge base reads as it is | the context check |
| `/hoshin:intent` | `intent/<system>/<change>/intent.md`, from an interview with the product owner | the intent check |
| `/hoshin:spec` | `spec.md` beside it: Gherkin requirements traced to the intent with `@from`, one or more scenarios each | the spec check |
| `/hoshin:plan` | `plan.md` beside the spec: numbered tasks that each name their scenarios, then the failing test that proves each scenario, named with its ID, before the implementation steps | the plan check |
| `/hoshin:build` | The change, built from the accepted plan one task at a time, each by a fresh implementer subagent working test first; `build-log.jsonl`, one JSON line per task status change; CTRF test results written to `.hoshin/results/`; a fresh review; the pull request | the build check |
| `/hoshin:review` | `review.md` in the change folder: an independent review against the intent, the spec and every written guideline in the repository, with numbered findings | the review check |

There is no `change.yml`. The build appends to `build-log.jsonl` in the change folder, one JSON object per line, such as `{"at":"2026-12-06T12:09:55Z","task":"T1","status":"done","scenarios":[],"commit":"3f9c2ab","comment":"trimmed names"}`. A UI shows each task's status, title and latest comment from the last line of that task. The only state is the `status` field (`draft`, `accepted` or `rejected`) in the YAML front matter of the intent, the spec and the plan. The branch and the pull request are the rest of the record. A tool such as Kata can accept a document by setting its `status` alone: the next skill commits it. The skills ask their questions through `AskUserQuestion`, or the question tool a headless host names in its place, such as Kata's `ask_user`, and never leave one in their last reply.

To plan a change, invoke `/hoshin:plan`; once you accept `plan.md`, invoke `/hoshin:build`. The build's session is the controller: it briefs an implementer subagent for each task, keeps the log and runs the checks, the review and the pull request. The Stop hooks run at the controller's stop, never a subagent's.

## The checks

Each skill has its own entry in `tools/`, `check-context.ts`, `check-intent.ts`, `check-spec.ts`, `check-plan.ts`, `check-build.ts` and `check-review.ts`: plain TypeScript that Node or Bun runs as it is, with its parsers vendored in `tools/vendor/`. `tools/check.sh <kind> <arguments>` picks whichever runtime the machine has.

```
check.sh context intent/<system>/context[/<repo>.md]                   a system's context files
check.sh intent  intent/<system>/<change>                              the intent
check.sh spec    intent/<system>/<change>                              the intent, the spec, and the plan, build log and review.md if any
check.sh plan    intent/<system>/<change>                              and the plan, from an accepted spec
check.sh build   intent/<system>/<change> --results <file or folder>  and the tests that ran (CTRF)
check.sh review  intent/<system>/<change>                              review.md
check.sh <kind> --hook                                                 as a Claude Code Stop hook
```

Rust's test output becomes CTRF through `tools/libtest-to-ctrf.ts`; [`tools/GRAMMAR.md`](tools/GRAMMAR.md), section Tests that ran, names the reporter for each test runner.

Exit 0 means no problems, exit 1 prints one problem per line, and exit 2 means the check could not run. `--json` prints the result as JSON. [`tools/GRAMMAR.md`](tools/GRAMMAR.md), section The checks, lists every rule.

As a Stop hook, a check reads every change folder, or context file, the branch touches against its base, committed or not. When it finds problems it blocks the stop and hands Claude the list; a second stop in a row goes through. The build check runs only once the spec is accepted and code has changed. It also reports test results older than the newest changed code file.

Because a check is a plain command, any host can run it. A Microsoft Agent Framework host, for example, runs `tools/check-spec.ts` or `tools/check-build.ts` after its agent finishes and returns the problems to the agent. For a machine with neither Node nor Bun, `bun build --compile tools/check-build.ts --outfile hoshin-check-build` makes a single executable.

## CI

To run the checks on pull requests in a repository that uses the plugin, copy this plugin's `tools/` (without `node_modules` and `test`) to `.github/hoshin/` and `ci/hoshin.yml` to `.github/workflows/`, then replace its test step with the repository's own. A pull request that holds only the intent and the spec runs the spec check. Once the spec is accepted and the pull request changes code, it runs the build check.

## Coming from 1.x

There is no `.hoshin.json`, workspace, change copy, `plan.md`, `change.yml`, lifecycle event, hook configuration, gate or guard any more, and the `setup`, `start`, `fix`, `plan`, `build` and `done` skills are gone. A 1.x change's `intent.md` and `spec.md` still read, since both use YAML front matter and layout 2 Gherkin; move its folder to `intent/<system>/<change>/` if it is not there already. The 1.x program and its contract for Kata (`tools/CLIENTS.md`) are in the git history at the `1.2.1` changelog entry.

## Tracking the premise

Per change, record:
- **Defects at the pull request:** CI failures on the first push, review findings by severity, and problems found after merge.
- **Spec drift:** scenarios untested or wrongly tested, and behavior the intent never asked for, taken from the review and the checks.
- **Process:** whether each test was seen to fail first. Read the commits and the plan.
- **Cost:** wall time, tokens, and human interventions after the spec was accepted.
- **Engineering decisions:** what the agent decided that the spec left open, and whether you agree.

The premise holds if these pull requests reach a defect and drift rate similar to 1.x's at lower cost. If they don't, the records show which guard to bring back.
