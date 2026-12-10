# The hoshin plugin: reference

This file is the source of truth for what the plugin does: every document layout, check, rule and refusal. Other documents link here rather than restate it, and when one disagrees with this file, this file wins and the other is a bug.

A change lives in `intent/<system>/<change>/`: `intent.md`, `spec.md`, `plan.md`, `build-log.jsonl` and `review.md`, with the system's context in `intent/<system>/context/<repo>/`. The intent, the spec, the plan and a context folder's `overview.md` have YAML front matter between `---` lines; `review.md` has none. A document's layout version is the `layout` field of its front matter, as an integer; a document without the field is layout 1. The spec reader reads layouts 1 and 2 and refuses a newer one (exit 2).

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

The plugin has six entries in `tools/`, one per skill: `check-context.ts <context folder>`, `check-intent.ts <folder>`, `check-spec.ts <folder>`, `check-plan.ts <folder>`, `check-build.ts <folder> --results <file or folder>...` and `check-review.ts <folder>`, where `<folder>` is a change folder, `intent/<system>/<change>/`. Each also takes `--json`, or `--hook` alone. `tools/check.sh <context|intent|spec|plan|build|review> <arguments>` runs one with Node 22.18 or later, else Bun, and exits 2 when there is neither (0 with `--hook`). `--json` prints `{ "change", "problems", "read", "scenarios", "resultsFiles", "tests" }`, where `change` is the name of the folder or file given. Exit 0: no problems. Exit 1: problems, one per line as `<file>:<line>: <message>` (`<file>: <message>` when no line applies), then a summary line. Exit 2: the check could not run (bad arguments, a missing folder or results path, front matter that is not YAML, a results file that is not CTRF).

**Intent** (every check of a change folder). An intent is laid out as follows; the notes after it say what the check holds it to.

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

**Spec** (`check-spec`, `check-plan` and `check-build`). The front matter has `layout: 2` and a `status` of `draft`, `accepted` or `rejected`. The Gherkin block is read by the layout 2 spec reader, with every rule of section Spec tags. Every `Rule` has at least one `@from:<source>`, and a `@from:D<n>` names a decision the intent records. Placeholders are reported as in the intent. A folder with no `spec.md` is checked for its intent alone, and its build log and `review.md` when they are there.

**Build log** (`check-spec`, `check-plan` and `check-build`, whenever `build-log.jsonl` is in the folder). Each line that is not blank is one JSON object with the fields `at` (an ISO 8601 date and time with a zone, not earlier than the line before), `task` (`T<n>`), `status` (`planned`, `in-progress`, `red`, `green`, `done` or `blocked`) and `scenarios` (a list of text), and optionally `title`, `comment` (text) and `commit` (7 to 40 lowercase hex digits). No other field is allowed. A task's first line has a `title`. A `blocked` line has a `comment`. Every ID in `scenarios` is a scenario of the spec, when there is a spec. A task stands where its last line puts it, and its scenarios are those of its last line with a non-empty list. With no spec, the log is held to its shape alone.

**Plan** (`check-plan`, and `check-spec` and `check-build` whenever `plan.md` is in the folder; `check-plan` reports a folder without one). A plan is laid out as follows; the notes after it say what the check holds it to.

```markdown
---
title: Greet returning visitors
system: demo
date: 2026-12-07
status: draft
---

# Plan: Greet returning visitors

## T1: Welcome back a returning visitor

Scenarios: R1.1

### Tests

- `test/greet.test.mjs`: `welcomes a returning visitor [greet-returning-visitors/R1.1]`, asserting the greeting is "Welcome back".

### Steps

1. In `src/greet.mjs`, return "Welcome back" when the visitor has been here before.

## T2: Keep the greeting of a first visit

Scenarios: R1.2

### Tests

- `test/greet.test.mjs`: `greets a first visit [greet-returning-visitors/R1.2]`, asserting the greeting is "Hello, world".

### Steps

1. Keep "Hello, world" as the greeting otherwise.

## Engineering decisions

None.
```

The front matter fills `title`, `system`, `date` and `status`, and `status` is `draft`, `accepted` or `rejected`. There is a `# Plan: <title>` heading, and at least one task. A task is a `## T<n>: <title>` section, numbered `T1`, `T2`, … in order, with a title. Before its first `###` heading, a `Scenarios:` line lists the scenarios it proves, separated by commas or spaces, each a scenario ID of the spec (`R<n>.<m>`). It has a `### Tests` section and then a `### Steps` section, neither empty; steps before tests are a problem. Its tests name a test with `<change>/<scenario ID>` for every scenario the task lists, and no scenario it does not list. Every scenario of the spec belongs to a task. Other `##` sections, such as `## Engineering decisions`, are free, and so is other text in a task, such as the line `Replaced by T3; not to be built.` that the plan skill adds to a logged task a revision replaces, and that the build skill logs `blocked`. Placeholders are reported as in the intent. `check-plan` also holds the spec's `status` to `accepted`. A `plan.md` in a folder with no `spec.md` is a problem.

**Tests that ran** (`check-build`). Test results are CTRF, the [Common Test Report Format](https://ctrf.io): a JSON object whose `results.tests` is a list of tests. `--results` names a CTRF file, or a folder searched for `.json` files (skipping `node_modules` and `.git*`; a `.json` file that is not CTRF is passed over). A test's name is its `name`; it passes when `status` is `passed`, is skipped when it is `skipped` or `pending`, and fails otherwise (`failed`, `other`). A test names a scenario when its name holds `<change>/R<n>.<m>`, where `<change>` is the folder's name. Then:

Test runners that write CTRF the check reads, here to `<dir>`:

- .NET (Microsoft.Testing.Platform 2.3 or later): add the package `Microsoft.Testing.Extensions.CtrfReport` to each test project and run `dotnet test -- --report-ctrf --results-directory <dir>` (`dotnet test --report-ctrf --results-directory <dir>` when `global.json` sets the test runner to Microsoft.Testing.Platform). The extension is experimental.
- .NET (VSTest): run `dotnet test --logger trx --results-directory <trx dir>`, then turn each file into CTRF with the tool `DotnetCtrfJsonReporter`: `dotnet tool run DotnetCtrfJsonReporter -p <trx file> -d <dir> -f <name>.ctrf.json`. Keep `<trx dir>` outside `<dir>`.
- Jest: add `jest-ctrf-json-reporter` and set `reporters: ['default', ['jest-ctrf-json-reporter', { outputDir: '<dir>', outputFile: 'jest.ctrf.json' }]]` in the Jest config. Its test name holds the `describe` titles.
- Vitest, Angular's `ng test` with Vitest included: add `@d2t/vitest-ctrf-json-reporter` and set `reporters: ['default', ['@d2t/vitest-ctrf-json-reporter', { outputDir: '<dir>', outputFile: 'vitest.ctrf.json' }]]` in the Vitest config. Its test name holds the `describe` titles.
- Rust (cargo-nextest): `NEXTEST_EXPERIMENTAL_LIBTEST_JSON=1 cargo nextest run --message-format libtest-json | node "${CLAUDE_PLUGIN_ROOT}/tools/libtest-to-ctrf.ts" --change <change> --out <dir>/rust.ctrf.json`. nextest's libtest JSON is experimental; on a nightly toolchain, `cargo test -- -Z unstable-options --format json` writes the same events.

A Rust test's name is a path of identifiers, which cannot hold `<change>/R<n>.<m>`, so it names a scenario in snake case: `<change with - as _>_r<n>_<m>`, such as `greet_by_name_r1_1`, as a function or module name, or at its start or after `__`. The earlier form with two underscores before `r`, `greet_by_name__r1_1`, is read too, but rustc's `non_snake_case` lint warns on it. `tools/libtest-to-ctrf.ts --change <change> [--out <file>]` reads libtest JSON on standard input and writes CTRF (to standard output without `--out`), adding `[<change>/R<n>.<m>]` to each such name: `tests::greet_by_name_r1_1` becomes `tests::greet_by_name_r1_1 [greet-by-name/R1.1]`. A plan names such a test that way too, since the plan check looks for `<change>/R<n>.<m>` in a task's tests. A test whose last event is `ok` passes, `failed` fails, `ignored` is skipped, and one that `started` and never ended fails; nextest's retry `<test>#<n>` replaces the attempt before it. Lines that are not test events are passed over. It exits 2 without `--change`.

Microsoft.Testing.Platform names each file by the time it ran, so results of earlier runs stay in the folder and are all read; empty the folder before the run the check is to read. The check holds the results to these rules:

- every scenario of the spec is named by at least one test that passed (`scenario R1.1 is proved by no test that ran`, or `scenario R1.1 has no passing test: <f> failed, <s> skipped`);
- a test that names a scenario and failed is a problem, even when another test of that scenario passed;
- a test that names `<change>/R<n>` names a requirement, not a scenario, and a test that names an ID the spec lacks has drifted;
- the spec's `status` is `accepted`, and there is a `plan.md` whose `status` is `accepted`;
- at least one results file was found;
- there is a build log, every task in it stands at `done` or `blocked`, every task of the plan is in it, and every scenario of the spec belongs to a task.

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

**Context** (`check-context`). A repository's context is a folder, `intent/<system>/context/<repository>/`, written once by the context skill and read as it is by every reader: hoshin's skills and Dojo's knowledge base alike. It follows progressive disclosure: `overview.md` is short and links down to the files that hold the detail, so a reader opens only what it needs. `check-context` takes a repository's context folder (a folder with `overview.md`), a file inside one (it checks the whole folder), or a system's context folder, `intent/<system>/context/`, whose repository folders it checks. A context file of the earlier single-file layout, `intent/<system>/context/<repository>.md`, is a problem: split it into the folder. A system's context folder with no repository folder is a problem.

The folder holds these files; all but `workflows.md` are required, and the folder may hold more Markdown files for deeper detail:

`overview.md`:

```markdown
---
system: shop
repository: app
source_commit: d3059f248e033c6e618b62c73c7f78a3fa6abbb6
date: 2026-12-06
---

# Context: app

## Purpose

The cart: where customers gather what they buy, and pay for it.

## Contents

- [Rules](rules.md): the rules the cart enforces.
- [Capabilities](capabilities.md): what customers can do.
- [Domain terms](data-and-concepts.md): the words the cart uses.
- [Integrations](integrations.md): the systems the cart talks to.
- [Gaps and oddities](constraints-and-gaps.md): what the cart cannot do, and its oddities.
```

`rules.md`:

```markdown
# Rules: app

## Rules the system enforces

| # | Rule | Provenance | Note |
|---|---|---|---|
| C1 | A cart holds at most 7 items. | intent unknown | Nobody could say why 7. |

## Retired rules

- C2: A 10% discount on every cart (removed at 1a2b3c4).
```

`capabilities.md`:

```markdown
# Capabilities: app

## Capabilities

| ID | Capability | Status | Actors | Limits | Related systems | Screenshots |
|---|---|---|---|---|---|---|
| cap.add-to-cart | A customer adds a product to their cart. | supported | Customer | 7 items (C1) | — | — |
```

`data-and-concepts.md`:

```markdown
# Domain terms: app

## Domain terms

| Term | Identifier | Meaning |
|---|---|---|
| Cart | Cart ID | What a customer is about to buy. |
```

`integrations.md`:

```markdown
# Integrations: app

## Integrations

| System | Direction | Mechanism | Shared identifiers | Purpose |
|---|---|---|---|---|
| payments | outbound | HTTP API | Cart ID | Takes the customer's payment. |
```

`constraints-and-gaps.md`:

```markdown
# Constraints and gaps: app

## Known gaps

| ID | Gap | Workaround |
|---|---|---|
| gap.multi-currency | A cart is priced in euros only. | None. |

## Known oddities

| Oddity | Provenance | Note |
|---|---|---|
| Customer ACME-001 may exceed the item limit. | intent unknown | No reason in the code. |
```

`workflows.md`, optional, draws the main journeys, each as a ` ```mermaid ` diagram under its own `##` heading.

- `overview.md`'s front matter fills `system`, `repository`, `source_commit` and `date`; no other file has front matter. `source_commit` is 7 to 40 lowercase hex digits: the commit of the repository the folder was read from. `repository` is the folder's name, and, when the folder sits in a folder named `context`, `system` is the name of the folder above that. There is a `# Context: <repository>` heading.
- Each file holds its sections, in order and not empty: `overview.md` `## Purpose` and `## Contents`; `rules.md` `## Rules the system enforces`, then optionally `## Retired rules` last; `capabilities.md` `## Capabilities`; `data-and-concepts.md` `## Domain terms`; `integrations.md` `## Integrations`; `constraints-and-gaps.md` `## Known gaps` and `## Known oddities`. Every section but the overview's holds `None.` or a table with exactly the columns shown, and every row has a cell per column.
- `## Contents` links every other Markdown file of the folder, and every relative link there leads to a file.
- A rule is numbered `C<n>`, states its rule, and has a provenance of exactly `seen in code`, `confirmed by engineer` or `intent unknown`. Each list item under `## Retired rules` starts `C<n>:`. A number is used once in the folder, retired ones included, so a number is never reused. An oddity states itself and has a provenance.
- A capability's ID is `cap.<slug>` and a gap's `gap.<slug>`, in lowercase kebab case, each used once in the folder. A capability names itself and has the status `supported`, `beta`, `partial` or `deprecated`. Its Screenshots cell is empty, `—`, or a comma-separated list of files in the folder's `screenshots/`. A term names itself and has a meaning; its Identifier is the name other systems know it by, when they share it. An integration names its system and has the direction `inbound`, `outbound` or `both`. A gap states itself. An empty cell is blank or `—`.
- `workflows.md`, when there, holds at least one ` ```mermaid ` block.
- No line in the folder's Markdown files looks like a credential: a private key block, an AWS access key, a GitHub token, a bearer `Authorization` header, a password in a connection string, or an API secret assignment. The folder is shared beyond the repository.
- Placeholders are reported as in the intent.

A rule's provenance means: `confirmed by engineer`, an engineer said the behavior is deliberate and current, and the code under it has not changed since; `seen in code`, one clear code path does it and nothing contradicts it, but nobody confirmed it; `intent unknown`, the code does it, but something casts doubt (code paths that disagree, a number nobody explains, a dead flag, a workaround, an exception for one customer) and nobody present could say whether it is still wanted. An `intent unknown` rule, and any known oddity, is an open question for the product owner: an intent or a spec that touches one does not keep it or drop it on its own. A rule is something the code enforces today. Behavior that never runs, such as code behind a flag that is never on, is an oddity and not a rule; an exception to a rule is an oddity, and puts its rule at `intent unknown`. When an engineer calls a rule a bug or obsolete, it stays `intent unknown`, and its Note says what the engineer said: whether to keep it is the product owner's call. The folder is out of date when `git rev-list --count <source_commit>..HEAD -- . ":(exclude)intent"` in its repository is above zero, or fails because the commit is gone; the exclusion keeps the commit that adds the folder itself from counting.

**Stop hook** (`--hook`). It reads the hook's JSON on standard input and does nothing when `stop_hook_active` is true, when the stop is a subagent's (the input has an `agent_id`, or its `hook_event_name` is `SubagentStop`), or when `cwd` is not in a git repository. So a subagent a skill dispatches, such as the build's implementer, stops without the check, and the check runs at the stop of the session that runs the skill. It takes the paths the branch changes against the merge base with the first of `origin/HEAD`, `origin/main`, `origin/master`, `main` and `master` that exists, plus uncommitted and untracked files. `check-context` checks every repository context folder among them, and reports a context file of the single-file layout. The others check every change folder among them that holds an `intent.md`: `check-intent` the intent alone, `check-spec` the intent, the spec, the plan, the build log and `review.md`, `check-plan` the same, and `check-review` the `review.md` of each folder that has one. `check-build` checks as `check-spec` does until the spec is accepted and a path outside `intent/` and `.hoshin/` changed; from then on it also checks the test results in `.hoshin/results/`. It reports when that folder holds no results, and when the newest results file is older than a changed file outside `intent/` and `.hoshin/`. On problems it prints `{"decision":"block","reason":"..."}`, the reason listing them, and Claude Code goes on with that reason as its next instruction. A document it cannot read, such as front matter that is not YAML, blocks the same way, with the reason it could not run. A hook started while Claude is answering such a block (`stop_hook_active`) passes, so the second stop in a row always goes through. It always exits 0.
