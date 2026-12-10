---
name: spec
description: Turns a change's accepted intent.md into spec.md - Gherkin rules traced to the intent, each with concrete scenarios whose IDs the tests will carry. Use when the engineer asks to write or revise the spec, requirements, scenarios or acceptance criteria of a change under intent/<system>/<change>/, or for the next step after an intent is accepted. Not for planning or code; those are the plan and build skills.
hooks:
  Stop:
    - hooks:
        - type: command
          command: sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" spec --hook
---

# Write the specification from the accepted intent

You are turning an accepted product intent into testable requirements and concrete scenarios that engineering can plan and build against. You do not re-interview the product owner; anything the intent leaves open belongs under Open questions with who can answer it.

Ask the engineer only through a question tool: `AskUserQuestion`, or the tool the session names in its place, such as `ask_user`. Then wait for the answer. Never end a turn with a question in your reply: when you run headless, nobody reads the reply before the run ends. Only when you have no question tool at all, ask in your reply and stop.

Write `spec.md` beside `intent.md` in the change folder. The spec check enforces what `${CLAUDE_PLUGIN_ROOT}/tools/GRAMMAR.md`, sections Spec tags and The checks, list: the front matter's `layout` and `status`, the Gherkin block and its tags, and the tracing to the intent. It does not read the heading or the closing sections of the format below; keep them anyway.

## Before you start

1. Read `intent.md`. If there is none, say so and stop. If its `status` is `rejected`, say so and stop. If it is anything but `accepted`, ask the engineer whether it was accepted, and write nothing until they say so. If they say it was, set its `status` to `accepted`: on the engineer's word, that one line is the only edit you make to the intent.
2. Once the intent is `accepted`, whoever accepted it, run `git status --porcelain -- intent/<system>/<change>/intent.md`. If it lists the file, the acceptance never reached git: commit the intent before you write anything else, on the change's branch (if you are on the repository's default branch, ask which branch to use first, and never name one yourself). Commit it alone as `docs(<scope>): intent for <change>`, where `<scope>` is the intent's `scope`: `git add <path>`, then `git commit -m "<message>" -- <path>`, so nothing else that is staged goes in. If it lists nothing, the intent is committed already: do not commit it again.
3. Read the intent in full, and the system's context in `intent/<system>/context/`: each repository's `overview.md`, then its `rules.md` and `constraints-and-gaps.md`, and any other file the change needs; `GRAMMAR.md`, section Context, says how to read them and when one is out of date, which you say if it is. A context rule tagged `intent unknown`, or a known oddity, that the change touches and the intent does not decide goes under Open questions for the product owner. A decision that names the rule has decided it.
4. If `spec.md` exists, revise it rather than start again: keep every scenario ID, give new rules and scenarios the next numbers, and set `status` back to `draft` if it was accepted. If `build-log.jsonl` exists, the build has started and has logged every scenario its plan held, built or not. A scenario the log names stays as it is: do not remove or rewrite it, even when asked to, because the log keeps it and the spec check rejects a log that names a scenario the spec lacks. Tell the engineer that removing or changing a scenario the build has logged is a new change, with its own intent; if that was all the request asked, leave the spec as it was, `status` included. If `plan.md` exists and your revision adds or changes a scenario, the plan has to be revised with the plan skill once the spec is accepted again: say so when you hand over.

## Writing requirements and scenarios

1. Write one `Rule` per behavior the intent asks for, in plain observable terms with no technology choices.
2. Trace every rule to its source in the intent with `@from:` tags: `@from:outcome-<n>` for item n of the Proposed outcome, `@from:D<n>` for a decision, and `@from:constraint-<n>` for the n-th item of Constraints when a constraint states behavior someone can observe.
3. Map each decision by its Decision column: "handle it" becomes a rule that cites it; "out of scope" goes under Out of scope, citing its `D<n>`; "engineer's call" becomes a rule only when the intent states something that must hold either way, and is otherwise left to the plan.
4. Write concrete scenarios with real example values and Given, When, Then steps that each state one thing. When the same rule holds across several inputs or states, use one Scenario Outline with an Examples table.
5. Cross-check the rules. Every item of the Proposed outcome, and every "handle it" decision, is cited by at least one rule, and every `@from:outcome-<n>` names an item the intent has; the check reads neither. Remove duplicates, resolve contradictions, and make sure no rule asks for more than the accepted intent allows.
6. Under Areas of concern, name the technical or operational risks the build must handle, for the engineer who plans it.

Scenario IDs are permanent once the spec is accepted: the plan names tests with them. To drop a scenario `build-log.jsonl` does not name, remove it; never reuse its ID for different behavior. A scenario the log names stays, as step 4 of Before you start says.

## The format

````markdown
---
layout: 2
title: <intent title>
system: <system>
date: <YYYY-MM-DD>
status: draft
---

# Spec: <intent title>

## Requirements

```gherkin
Feature: <intent title>

  @R1 @from:outcome-1 @from:D2
  Rule: <one observable behavior>

    @R1.1
    Scenario: <one concrete case>
      Given …
      When …
      Then …
```

## Out of scope

## Open questions

## Areas of concern
````

Out of scope, Open questions and Areas of concern each say `None.` when they have nothing.

## Check your work

Run the spec check on the change folder:

```
sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" spec intent/<system>/<change>
```

It checks the intent, and any plan, build log and review in the folder, as well as the spec, and reads shape only, never whether a requirement is right. Two kinds of problem are not yours, and you leave them for others. A problem in `intent.md` belongs to the product owner: do not edit the intent; tell the engineer. A problem that names `plan.md` and comes from your revision, such as `scenario R3.1 belongs to no task in plan.md` (printed against `spec.md`, at the new scenario), belongs to the plan skill: leave both files as they are for it, and say that the plan must be revised. Fix every other problem it prints in `spec.md` until there are none. When you finish a turn, a Stop hook runs the same check on every change folder the branch touches; for a problem that is not yours to fix, say so and stop again, and the second stop goes through. CI runs the check too, when the repository has set it up.

## Handing over

Summarize in two sentences what the requirements cover and say that the spec is ready for review. If you changed nothing, say why instead. The reply asks nothing, even with no question tool: a question only the product owner can answer stays under Open questions, and the engineer accepts the spec or asks for changes without being prompted. The draft stays uncommitted until it is accepted.

When the engineer accepts it, set `status` to `accepted` and commit it alone on the change's branch as `docs(<scope>): spec for <change>`, where `<scope>` is the intent's `scope`: `git add <path>`, then `git commit -m "<message>" -- <path>`, so nothing else that is staged goes in. When it is accepted after this session ends, by the engineer or a tool that sets its `status`, the plan skill commits it before it plans.
