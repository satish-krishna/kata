# The hoshin plugin: reference

This file is the source of truth for what the plugin does: every document layout, check, rule and refusal. Other documents link here rather than restate it, and when one disagrees with this file, this file wins and the other is a bug.

A change lives in `intent/<system>/<change>/`: `intent.md`, `spec.md`, `build-log.jsonl` and `review.md`, with the system's context in `intent/<system>/context/<repo>.md`. The intent, the spec and a context file have YAML front matter between `---` lines; `review.md` has none. A document's layout version is the `layout` field of its front matter, as an integer; a document without the field is layout 1. The spec reader reads layouts 1 and 2 and refuses a newer one (exit 2).

## Spec tags

A layout 2 spec holds its requirements in one fenced `gherkin` block. IDs and sources are Gherkin tags, and titles are free text.

```gherkin
  @R7 @from:outcome-4 @from:D2
  Rule: The engineer sees, per repository, exactly what the change did

    @R7.1
    Scenario: What changed after a build
```

- A `Rule` carries exactly one `@R<n>` tag, where `<n>` is a whole number, and at least one `@from:<source>` tag. A source is any text without spaces.
- A `Scenario` or `Scenario Outline` carries exactly one `@R<n>.<m>` tag, and `<n>` is the ID number of the rule it sits under.
- An ID is used once in a spec.
- A rule holds at least one scenario.
- Every `<parameter>` of an outline appears in its `Examples` table.
- The requirements block is the first fenced block, with backticks or tildes, whose info string is `gherkin` in any case. A layout 2 spec with no such block is a problem, and so is a tagged scenario that sits under no `Rule`.
- Scan every raw line of the spec, ignoring markdown, for `@R<n>` and `@R<n>.<m>`. A tag whose ID the reader did not read from the requirements block is a problem (`requirement R3 is not part of the requirements the reader found`), so a second block of new requirements, or rules after a Gherkin doc string closed with a bare fence, cannot be dropped silently. A tag that names an ID the reader did read is fine anywhere, so a document may quote an existing requirement.

## The checks

The plugin has five entries in `tools/`, one per skill: `check-context.ts <context file or folder>`, `check-intent.ts <folder>`, `check-spec.ts <folder>`, `check-build.ts <folder> --results <file or folder>...` and `check-review.ts <folder>`, where `<folder>` is a change folder, `intent/<system>/<change>/`. Each also takes `--json`, or `--hook` alone. `tools/check.sh <context|intent|spec|build|review> <arguments>` runs one with Node 22.18 or later, else Bun, and exits 2 when there is neither (0 with `--hook`). `--json` prints `{ "change", "problems", "read", "scenarios", "resultsFiles", "tests" }`, where `change` is the name of the folder or file given. Exit 0: no problems. Exit 1: problems, one per line as `<file>:<line>: <message>` (`<file>: <message>` when no line applies), then a summary line. Exit 2: the check could not run (bad arguments, a missing folder or results path, front matter that is not YAML, a results file that is not TRX or JUnit).

**Intent** (all three checks). An intent is laid out as follows; the notes after it say what the check holds it to.

```markdown
---
title: "Greet returning visitors"
system: demo
author: "Pat Owner, product owner"
date: 2026-12-06
status: draft
scope: greeter
---

# Intent: Greet returning visitors

## Problem

Visitors who come back see the same greeting as strangers.

## Proposed outcome

1. A visitor who comes back sees "Welcome back".

## Affected users and systems

Visitors, and the greeter.

## Constraints

Remember nothing about a visitor beyond whether they have been here before.

## Decisions

| # | Situation | Decision | What should happen |
|---|---|---|---|
| D1 | A visitor clears their browser data | engineer's call | They are greeted as a first visit. |

## Open questions

None.
```

The Proposed outcome is a numbered list, cited by a spec as `outcome-<n>`, and a Decisions row's `Decision` is `handle it`, `out of scope` or `engineer's call`; these are conventions the check does not read. The YAML front matter fills `title`, `system`, `author`, `date`, `status` and `scope`, and `status` is `draft`, `accepted` or `rejected`. There is a `# Intent: <title>` heading. The sections `## Problem`, `## Proposed outcome`, `## Affected users and systems`, `## Constraints`, `## Decisions` and `## Open questions` are each present and not empty, and a section that comes after one that should follow it is out of order. Every `D<n>` in the Decisions section is a decision ID. No `<placeholder>` starting with a letter is left anywhere outside fenced blocks and inline code, front matter included. A folder with no `intent.md` is a problem.

**Spec** (`check-spec` and `check-build`). The front matter has `layout: 2` and a `status` of `draft`, `accepted` or `rejected`. The Gherkin block is read by the layout 2 spec reader, with every rule of section Spec tags. Every `Rule` has at least one `@from:<source>`, and a `@from:D<n>` names a decision the intent records. Placeholders are reported as in the intent. A folder with no `spec.md` is checked for its intent alone, and its build log and `review.md` when they are there.

**Build log** (`check-spec` and `check-build`, whenever `build-log.jsonl` is in the folder). Each line that is not blank is one JSON object with the fields `at` (an ISO 8601 date and time with a zone, not earlier than the line before), `task` (`T<n>`), `status` (`planned`, `in-progress`, `red`, `green`, `done` or `blocked`) and `scenarios` (a list of text), and optionally `title`, `comment` (text) and `commit` (7 to 40 lowercase hex digits). No other field is allowed. A task's first line has a `title`. A `blocked` line has a `comment`. Every ID in `scenarios` is a scenario of the spec, when there is a spec. A task stands where its last line puts it, and its scenarios are those of its last line with a non-empty list. With no spec, the log is held to its shape alone.

**Tests that ran** (`check-build`). `--results` names a TRX file, a JUnit XML file, or a folder searched for `.trx` and `.xml` files (skipping `node_modules` and `.git*`; an `.xml` file that is neither is passed over). A TRX `UnitTestResult` has the name `testName` and passes when `outcome` is `Passed`, fails when it is `Failed`, `Error`, `Timeout` or `Aborted`, and is skipped otherwise. A JUnit `testcase` has the name `<classname> <name>`, fails with a `failure` or `error` child, is skipped with a `skipped` child, and passes otherwise. A test names a scenario when its name holds `<change>/R<n>.<m>`, where `<change>` is the folder's name. Then:

Test runners that write results the check reads, here to `<dir>`:

- .NET (VSTest): `dotnet test --logger trx --results-directory <dir>`
- .NET (Microsoft.Testing.Platform): `dotnet test -- --report-trx --results-directory <dir>`
- Vitest: `npx vitest run --reporter=default --reporter=junit --outputFile.junit=<dir>/web.xml`
- Karma: add `karma-junit-reporter` to `plugins`, set `junitReporter: { outputDir: '<dir>' }` in `karma.conf.js`, and run `ng test --no-watch --reporters junit`
- Jest: add `jest-junit` and run `npx jest --ci --reporters=default --reporters=jest-junit` with the environment variable `JEST_JUNIT_OUTPUT_DIR=<dir>`
- Node's own runner: `node --test --test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=<dir>/node.xml`

The .NET loggers name each file by the time it ran, so results of earlier runs stay in the folder and are all read; empty the folder before the run the check is to read. The check holds the results to these rules:

- every scenario of the spec is named by at least one test that passed (`scenario R1.1 is proved by no test that ran`, or `scenario R1.1 has no passing test: <f> failed, <s> skipped`);
- a test that names a scenario and failed is a problem, even when another test of that scenario passed;
- a test that names `<change>/R<n>` names a requirement, not a scenario, and a test that names an ID the spec lacks has drifted;
- the spec's `status` is `accepted`;
- at least one results file was found;
- there is a build log, every task in it stands at `done` or `blocked`, and every scenario of the spec belongs to a task.

**Review** (`check-review`, and `check-spec` and `check-build` whenever `review.md` is in the folder; `check-review` reports a folder without one). `review.md` holds the review rounds of one change, each appended after the last:

```markdown
# Review: greet-by-name

## Review 1

Guidelines read: `CONTRIBUTING.md`, `.editorconfig`

### F1: greet() never trims the name

- Severity: high
- Concern: spec
- Where: `src/greet.mjs:3`

What fails, and what decides it.

## Review 2

Guidelines read: `CONTRIBUTING.md`
Fixed: F1
Still open: None.

No findings.
```

- The first `#` heading is `# Review: <change>`, where `<change>` is the folder's name.
- Every `##` heading is `## Review <n>`, numbered 1, 2, … in order, and there is at least one.
- A round has a `Guidelines read:` line, not empty, before its first finding. It may have `Fixed:` and `Still open:` lines, and every `F<n>` they name is a finding of an earlier round. From the second round on, every finding of an earlier round that no round has listed under `Fixed:` is named on one of the two lines; a line with nothing to name says `None.`.
- Every `###` heading in a round is a finding, `### F<n>: <title>`, with a title. Its number is one more than the highest number before it in the file, so numbers run on across rounds and are never reused.
- A finding has the lines `Severity:` (`high`, `medium` or `low`), `Concern:` (`spec`, `bug` or `convention`) and `Where:`, each optionally a list item. A `convention` finding also has `Rule:`. In a round, no finding is more severe than one before it.
- A round with no findings says `No findings.` on a line of its own.
- Placeholders are reported as in the intent. Lines in fenced blocks are not read.

**Context** (`check-context`). `check-context` takes one context file, or a folder whose `.md` files it checks; an empty folder is a problem. A context file is `intent/<system>/context/<repository>.md`:

```markdown
---
system: shop
repository: app
source_commit: d3059f248e033c6e618b62c73c7f78a3fa6abbb6
date: 2026-12-06
---

# Context: app

## Purpose
## Domain terms
## Capabilities
## Rules the system enforces

| # | Rule | Provenance | Note |
|---|---|---|---|
| C1 | A cart holds at most 7 items. | intent unknown | Nobody could say why 7. |

## Integrations
## Known oddities

| Oddity | Provenance | Note |
|---|---|---|
| Customer ACME-001 may exceed the item limit. | intent unknown | No reason in the code. |

## Retired rules

- C2: A 10% discount on every cart (removed at 1a2b3c4).
```

- The front matter fills `system`, `repository`, `source_commit` and `date`. `source_commit` is 7 to 40 lowercase hex digits: the commit of the repository the file was read from. `repository` is the file's name without `.md`, and, when the file sits in a folder named `context`, `system` is the name of the folder above it.
- There is a `# Context: <repository>` heading, and the sections `## Purpose`, `## Domain terms`, `## Capabilities`, `## Rules the system enforces`, `## Integrations` and `## Known oddities` are each present, in order and not empty. `## Retired rules` is optional, and comes last.
- `## Rules the system enforces` holds `None.` or a table with the columns `#`, `Rule`, `Provenance` and `Note`. `## Known oddities` holds `None.` or a table with the columns `Oddity`, `Provenance` and `Note`. Every row has a cell per column and states its rule or oddity, and its provenance is exactly one of `seen in code`, `confirmed by engineer` and `intent unknown`.
- A rule is numbered `C<n>`. Each list item under `## Retired rules` starts `C<n>:`. A number is used once in the file, retired ones included, so a number is never reused.
- Placeholders are reported as in the intent.

A rule's provenance means: `confirmed by engineer`, an engineer said the behavior is deliberate and current, and the code under it has not changed since; `seen in code`, one clear code path does it and nothing contradicts it, but nobody confirmed it; `intent unknown`, the code does it, but something casts doubt (code paths that disagree, a number nobody explains, a dead flag, a workaround, an exception for one customer) and nobody present could say whether it is still wanted. An `intent unknown` rule, and any known oddity, is an open question for the product owner: an intent or a spec that touches one does not keep it or drop it on its own. A rule is something the code enforces today. Behavior that never runs, such as code behind a flag that is never on, is an oddity and not a rule; an exception to a rule is an oddity, and puts its rule at `intent unknown`. When an engineer calls a rule a bug or obsolete, it stays `intent unknown`, and its Note says what the engineer said: whether to keep it is the product owner's call. The file is out of date when `git rev-list --count <source_commit>..HEAD -- . ":(exclude)intent"` in its repository is above zero, or fails because the commit is gone; the exclusion keeps the commit that adds the file itself from counting.

**Stop hook** (`--hook`). It reads the hook's JSON on standard input and does nothing when `stop_hook_active` is true or `cwd` is not in a git repository. It takes the paths the branch changes against the merge base with the first of `origin/HEAD`, `origin/main`, `origin/master`, `main` and `master` that exists, plus uncommitted and untracked files. `check-context` checks every context file among them. The others check every change folder among them that holds an `intent.md`: `check-intent` the intent alone, `check-spec` the intent, the spec, the build log and `review.md`, and `check-review` the `review.md` of each folder that has one. `check-build` checks as `check-spec` does until the spec is accepted and a path outside `intent/` and `.hoshin/` changed; from then on it also checks the test results in `.hoshin/results/`. It reports when that folder holds no results, and when the newest results file is older than a changed file outside `intent/` and `.hoshin/`. On problems it prints `{"decision":"block","reason":"..."}`, the reason listing them, and Claude Code goes on with that reason as its next instruction. A document it cannot read, such as front matter that is not YAML, blocks the same way, with the reason it could not run. A hook started while Claude is answering such a block (`stop_hook_active`) passes, so the second stop in a row always goes through. It always exits 0.
