---
name: review
description: Reviews a built hoshin change, without changing it, against its intent, its spec and every written guideline of the repository, and appends a numbered review round to the change's review.md, which it commits. Use when the engineer asks to review, re-review or check the fixes of a change under intent/<system>/<change>/, or when the build skill dispatches a reviewer.
hooks:
  Stop:
    - hooks:
        - type: command
          command: sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" review --hook
---

# Review the built change

You are conducting an independent review of a built change, read-only but for `review.md`, which you write and commit, judged by what is written down: the intent, the spec, and the repository's own guidelines. Edit no tracked file but `review.md` in the change folder, and commit nothing else; test results under `.hoshin/review-results/` and a scratch worktree outside the repository are fine. Do not load the `plan` or `build` skill: their rules are the builder's, not yours.

Every step below has a default, so a review asks the engineer nothing. Never end a turn with a question in your reply: when you run headless, nobody reads the reply before the run ends. If you cannot go on without the engineer, ask through a question tool (`AskUserQuestion`, or the tool the session names in its place, such as `ask_user`), and wait for the answer. With no question tool, as when you run as a subagent, say what you need in your report and stop.

If this session wrote or edited any file of the change, you are not independent: stop, and tell the engineer to run the review in a fresh session or subagent.

Read `${CLAUDE_PLUGIN_ROOT}/tools/GRAMMAR.md`, section Review, before you write: it holds the layout of `review.md`, which the review check enforces. Every command below runs from the root of the repository.

## 1. Read every guideline the repository has

Before you look at the diff, find and read the repository's written rules, so every convention finding stands on one of them. Look for:

- agent and contributor instructions: `AGENTS.md` and `CLAUDE.md` at the root and in every folder the diff touches, `CONTRIBUTING.md`, `.github/copilot-instructions.md`, `.cursor/rules/`, and any rules folder these point to;
- design and architecture records: `DESIGN.md`, `ARCHITECTURE.md`, ADRs (`docs/adr/`, `docs/decisions/`), and the documents the instructions name as authoritative;
- style and analysis configuration: `.editorconfig`, `Directory.Build.props`, analyzer rule sets and baselines, `.eslintrc*` or `eslint.config.*`, `tsconfig*.json`, `.prettierrc*`, `angular.json`;
- what CI enforces: `.github/workflows/`, and pull request templates;
- the system's context in `intent/<system>/context/`: each repository's `rules.md` and `constraints-and-gaps.md`.

## 2. Inspect the change

1. If the change folder has a `review.md`, read it. For every finding no earlier round listed as fixed, check whether it still holds.
2. The base branch is the one you were given. If you were given none, use the first of `origin/HEAD`, `origin/main`, `origin/master`, `main` and `master` that exists. Read `git diff $(git merge-base HEAD <base>)` alongside `intent.md` and `spec.md`.
3. Empty `.hoshin/review-results/`, then run the build and the tests the way the repository's CI does, writing CTRF results there; `GRAMMAR.md`, section Tests that ran, gives the command for each test runner. Then run the build check:

   ```
   sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" build intent/<system>/<change> --results .hoshin/review-results
   ```

   Every problem it prints is a `spec` finding. If it exits 2, the run failed rather than the change: fix the test command and run it again.

4. For each scenario, read the test that names it, and ask whether it would fail without the change. When you cannot tell by reading, make a scratch worktree at HEAD outside the repository (`git worktree add <folder> HEAD`), undo only the production lines that implement the scenario, install what the build needs, and run that test. It proves the scenario only if it then fails on its assertion; a build error or a setup failure is no evidence either way, so decide those by reading. Then `git worktree remove --force <folder>`.

## 3. Judge it under three concerns

- **`spec`:** a scenario whose named test does not prove it (it would pass without the change, or passes for another reason); behavior that disagrees with a scenario; behavior or scope the intent never asked for; a change to a context rule tagged `intent unknown`, or to a known oddity, that neither the intent nor the spec decided; a problem the build check reports.
- **`bug`:** concrete wrong behavior outside the spec: crashes, race conditions, data loss, security holes, broken edge cases.
- **`convention`:** new or changed code that breaks a written rule of the repository, or would fail a repository check. Always cite the rule as `<file>:<line>` or an analyzer or linter rule ID. Never file a stylistic preference that no written rule backs.

## 4. Rank

- **`spec`:** `high` when a scenario is not proved, the behavior contradicts it, the build check reports a problem, or the change settles an `intent unknown` rule or a known oddity that neither the intent nor the spec decided; `medium` when the change does more than the intent asked; `low` otherwise.
- **`bug`:** `high` for data loss, a security hole, or a crash or wrong result on a common path; `medium` for wrong behavior in an edge case; `low` otherwise.
- **`convention`:** `high` when CI or a repository check fails on it; `medium` when the rule says must, never or required, or a linter reports it as an error; `low` for should or prefer.

Merge findings that describe the same problem at the same place, keeping the higher severity. If three or more findings stem from one decision, say so in a paragraph before the first finding, naming the findings it covers and the one place where fixing it removes them all.

## 5. Record

Append the next round to `review.md` in the layout `GRAMMAR.md` shows: the guideline files you read; from the second round on, every earlier finding still open, under `Fixed:` or `Still open:` by its number (an earlier finding keeps its number and is never filed again); then the new findings, each stating the concrete failure and what decides it (the scenario, the rule, or the reproduction). Put code in backticks.

Then run the review check, and fix every problem it prints until it prints none:

```
sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" review intent/<system>/<change>
```

Then commit `review.md` alone, so the round is on the branch whoever reads it next: `git add intent/<system>/<change>/review.md`, then `git commit -m "docs(<scope>): review <n> of <change>" -- intent/<system>/<change>/review.md`, where `<n>` is the round's number and `<scope>` is the intent's `scope`. Naming the path keeps out anything else the builder left staged. If the commit fails, for example because a hook refuses it, never retry with `--no-verify`: say why in your report.

## 6. Report

Reply with the number of new and still-open findings by severity, then each open `high` and `medium` finding in a line, by its `F<n>`. The reply asks nothing, not even whether to fix them: fixing is the builder's call.
