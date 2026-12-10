---
name: plan
description: Writes or revises a change's plan.md from its accepted spec - numbered tasks that each name their scenarios, the tests that prove them, each named with <change>/<scenario ID>, and then the implementation steps, small enough for a fresh subagent to build one task from it alone. Use when the engineer asks to plan a change under intent/<system>/<change>/ or to revise its plan, or for the next step after a spec is accepted. Not for writing tests or code; that is the build skill.
hooks:
  Stop:
    - hooks:
        - type: command
          command: sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" plan --hook
---

# Plan a change from its accepted spec, test first

You are turning an accepted spec into a plan that someone with no memory of this session can build: the build skill hands each task to a fresh subagent that reads that task, the intent and the spec, and nothing of your reasoning. Write `plan.md` beside `spec.md` in the change folder, `intent/<system>/<change>/`. Every command below runs from the root of the repository. The plan check enforces the layout in `${CLAUDE_PLUGIN_ROOT}/tools/GRAMMAR.md`, section Plan; this skill does not repeat its rules.

Write the plan as the document, not in Claude's plan mode: the engineer reviews and accepts `plan.md` the way they accepted the spec.

Ask the engineer only through a question tool: `AskUserQuestion`, or the tool the session names in its place, such as `ask_user`. Then wait for the answer. Never end a turn with a question in your reply: when you run headless, nobody reads the reply before the run ends. Only when you have no question tool at all, ask in your reply and stop.

## Before you plan

1. Read `spec.md`. A `rejected` spec is not planned. If its `status` is anything but `accepted`, pause: ask the engineer whether it was accepted, and write nothing until they say so. If they say it was, set `status: accepted`.
2. Work on the change's branch. If you are on the repository's default branch, or on a branch whose name does not contain the change's name, ask the engineer which branch to use or what to name a new one, and wait for the answer. The engineer chooses the name: never propose, derive or make one up.
3. Once the spec is `accepted` and you are on the change's branch, run `git status --porcelain -- intent/<system>/<change>/intent.md intent/<system>/<change>/spec.md`. Each file it lists whose `status` is `accepted` was accepted without reaching git: commit it alone before anything else, the intent first as `docs(<scope>): intent for <change>`, then the spec as `docs(<scope>): spec for <change>`, where `<scope>` is the intent's `scope`. For each, `git add <path>`, then `git commit -m "<message>" -- <path>`, so nothing else that is staged goes in. A document it does not list is committed already: do not commit it again.
4. Read `intent.md` and `spec.md` in full, and the system's context in `intent/<system>/context/`: each repository's `rules.md` and `constraints-and-gaps.md`. A context rule tagged `intent unknown`, or a known oddity, that the spec does not settle is a product question: ask the engineer rather than plan to keep or remove it on your own.
5. Read the repository's written rules: `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md` and the documents they point to, `.editorconfig`, and the CI workflows. Read the code the change touches, so every step names real files. Find out whether the repository's tests can write CTRF results; `GRAMMAR.md`, section Tests that ran, gives a reporter for the test runners it lists.
6. If the spec cannot be built as written (two scenarios contradict, or a product decision is missing), tell the engineer which scenarios and why, through the question tool, and wait for their decision. Engineering choices are yours. Product decisions are not.
7. If `plan.md` exists, revise it rather than start again, and set `status` back to `draft`. If `build-log.jsonl` exists too, the build has started, and every task the log holds stays as it is, but for the line below: never remove, renumber or retitle a logged task, and never change its `Scenarios:` line, because the log keeps the scenarios a task had when it was planned. Put new scenarios, and work that changes, in new tasks numbered after the last. When new tasks take over a logged task that is not `done`, leave the old task's section in place and add the line `Replaced by T<n>; not to be built.` under its `Scenarios:` line, naming every task that takes it over (`Replaced by T5, T6; not to be built.`); the build logs the old task `blocked`.

## Writing the tasks

`GRAMMAR.md`, section Plan, shows the layout of `plan.md` by example and lists what the plan check holds it to. Within it:

1. **Tasks.** Number the work in the order it is built. Each task is one commit's worth of work that leaves the tests green.
2. **Tests first.** For each scenario a task lists: the file its test goes in, the test's full name, and what it asserts, with the spec's example values. A Scenario Outline is one test run over its examples. A test may prove more than one scenario if it names each. A scenario that keeps behavior the code already has gets a test all the same; say in the task that it passes already, and why.
3. **Then the steps.** The implementation in order: the files to change or add, what changes in each, the signatures and names that later tasks rely on, and the command that runs the task's tests. Write what a newcomer to the code needs, and no more.
4. **Nothing beyond the spec.** Build what the spec asks and nothing more. An engineering decision the spec leaves open goes under `## Engineering decisions`, with the choice and why, so the pull request can name it.
5. **Results the build check reads.** The build runs the tests itself and writes CTRF to `.hoshin/results/`. When the reporter for the repository's test runner needs a change to a tracked file, such as a package and a reporter entry in the Jest or Vitest config, and the repository does not have it yet, T1's first steps add it. A reporter that is only a command the build runs, as for Rust, needs no step. When `GRAMMAR.md` lists no reporter for the runner, choose one that writes CTRF. Say what you chose under `## Engineering decisions`: the engineer accepts the new dependency with the plan. Leave CI as it is. The reporter goes in T1, not in a task of its own: every task proves a scenario.

How each test carries `<change>/<scenario ID>` into the CTRF results:

| Framework | Name |
|---|---|
| xUnit | `[Fact(DisplayName = "A plain name [greet-by-name/R1.1]")]`, or the same on `[Theory]` |
| NUnit | `[TestCase(TestName = "A plain name [greet-by-name/R1.1]")]` |
| MSTest | `[TestMethod("A plain name [greet-by-name/R1.1]")]` |
| Jest, Vitest | `it('greets a plain name [greet-by-name/R1.1]', …)` or `test(…)` |
| Rust | `fn greet_by_name_r1_1`, or `fn greet_by_name_r1_1_trims_the_name`: the snake-case ID in `GRAMMAR.md`, section Tests that ran, with one underscore before `r`, since rustc's `non_snake_case` lint warns on two. The ID is the whole function or module name, or starts it: after a word and a single `_`, `libtest-to-ctrf.ts` does not find it, and the plan check cannot tell. One test names one scenario. In the plan, follow the name with the ID in brackets, as the CTRF results will: `greet_by_name_r1_1 [greet-by-name/R1.1]`. The brackets go in the plan, never in the Rust code |

## Check your work

Run the plan check on the change folder, and fix every problem it prints in `plan.md` until there are none:

```
sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" plan intent/<system>/<change>
```

A problem in `intent.md` or `spec.md` is not yours to fix: tell the engineer. When you finish a turn, a Stop hook runs the same check on every change folder the branch touches.

## Handing over

Summarize the tasks in a few lines and say that the plan is ready for review. The reply asks nothing: the engineer accepts the plan or asks for changes without being prompted. The draft stays uncommitted until it is accepted.

When the engineer accepts it, set `status` to `accepted` and commit it alone as `docs(<scope>): plan for <change>`: `git add <path>`, then `git commit -m "<message>" -- <path>`. When it is accepted after this session ends, by the engineer or a tool that sets its `status`, the build skill commits it before it builds.
