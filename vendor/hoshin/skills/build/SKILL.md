---
name: build
description: Builds a change from its accepted plan.md, one task at a time, each by a fresh implementer subagent working test first, while this session keeps build-log.jsonl, runs the build check on the CTRF test results, has the change reviewed independently and opens the pull request. Use when the engineer asks to build, implement, continue or finish a change under intent/<system>/<change>/ whose plan exists. Not for planning; that is the plan skill.
hooks:
  Stop:
    - hooks:
        - type: command
          command: sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" build --hook
---

# Build a change from its plan, a subagent per task

You are the controller of the build. A fresh implementer subagent builds each task of `plan.md`, test first; you brief it, check what it reports, and keep the record: `build-log.jsonl`, the build check, the review and the pull request. You do not write the change's code yourself; a fix goes to a subagent too. The change folder is `intent/<system>/<change>/`, and every command below runs from the root of the repository. What each document must hold, and what each check reports, is in `${CLAUDE_PLUGIN_ROOT}/tools/GRAMMAR.md`; the checks enforce it, so this skill does not repeat it.

Ask the engineer only through a question tool: `AskUserQuestion`, or the tool the session names in its place, such as `ask_user`. Then wait for the answer. Never end a turn with a question in your reply: when you run headless, nobody reads the reply before the run ends. Only when you have no question tool at all, ask in your reply and stop.

## Before you build

1. Read `spec.md` and `plan.md`. A `rejected` spec or plan is not built. If there is no `plan.md`, say that the change needs a plan from the plan skill, and stop. If the spec's or the plan's `status` is anything but `accepted`, pause: ask the engineer whether it was accepted, and change nothing until they say so. If they say it was, set `status: accepted`.
2. Work on the change's branch. If you are on the repository's default branch, or on a branch whose name does not contain the change's name, ask the engineer which branch to use or what to name a new one, and wait for the answer. The engineer chooses the name: never propose, derive or make one up.
3. Run `git status --porcelain -- intent/<system>/<change>/intent.md intent/<system>/<change>/spec.md intent/<system>/<change>/plan.md`. Each file it lists was accepted without reaching git: commit it alone before anything else, in this order, as `docs(<scope>): intent for <change>`, `docs(<scope>): spec for <change>` and `docs(<scope>): plan for <change>`, where `<scope>` is the intent's `scope`. For each, `git add <path>`, then `git commit -m "<message>" -- <path>`, so nothing else that is staged goes in. A document it does not list is committed already: do not commit it again.
4. Run the plan check, `sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" plan intent/<system>/<change>`. A problem it prints is the plan's, not yours: tell the engineer and stop.
5. Read the repository's written rules (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md` and the documents they point to, `.editorconfig`, the CI workflows), so you can name the ones each task needs in its brief.
6. If `build-log.jsonl` exists, this is a build that stopped part way, or one whose plan was revised after it started: read each task's last line, and go on from where each task stands. A task logged `done` is not built again. A task the plan marks `Replaced by T<n>` is never built:
   - If its last line is `done`, the plan replaces finished work, which the plan skill never does: tell the engineer and stop.
   - If its last line is `in-progress`, `red` or `green`, it may have left work behind: run `git status --porcelain` and `git log` since its `in-progress` line. If it left any, uncommitted or committed, ask the engineer whether to discard it or hand it to the task that replaces it, and put the answer in that task's brief.
   - Unless its last line is already `blocked`, append `blocked` with a comment naming the tasks that replace it.
7. Append a `planned` line to `build-log.jsonl` for every task of the plan that the log does not hold yet, with the plan's title and scenarios. For such a task the plan marks `Replaced by`, follow it with the `blocked` line of step 6.

## Each task, one at a time

Never run two implementers at once: each builds on the commits before it.

1. Append `in-progress` for the task, and note the commit you are at (`git rev-parse HEAD`).
2. Dispatch a fresh subagent as the implementer, with the brief in `implementer.md` beside this skill, filled in for the task. The brief carries the task's section of `plan.md` word for word, the paths of the intent and the spec, the rules it must follow, and what earlier tasks decided that this one relies on. It carries nothing else of your reasoning.
3. Wait for its report, and act on its status:
   - `DONE`: go on to step 4.
   - `NEEDS_CONTEXT`: answer from the documents and the code, and dispatch a fresh implementer with the answer added to the brief. A product question goes to the engineer first, through the question tool.
   - `BLOCKED`: if a product decision is missing, ask the engineer. Otherwise brief a fresh implementer with what blocked the last one. If the task cannot be built as the plan says, the plan has to change: log the task `blocked`, with a comment saying why, and tell the engineer that the plan needs revising with the plan skill.
4. Verify the report before you log the task done: the log holds the task's `red` line, with what failed in `comment`, before its `green` line, unless the report says the task's tests passed already because they keep behavior the code had; `git log <noted commit>..HEAD` holds the task's commit; and the task's tests pass when you run them. When one of these does not hold, dispatch a fresh implementer to put it right.
5. Append `done` with the task's last commit SHA in `commit`; that line goes in with the next commit.

**A fix** to a task already done, from the build check or the review, goes the same way: append `in-progress` for the task the fix belongs to (the one whose code or tests it changes; the latest such task when it spans several), dispatch a fresh implementer with the problem in the brief, verify, and append `done` again. A task's last line decides where it stands.

Append each line as it happens, and never rewrite one: a tool shows where each task stands from its last line. `GRAMMAR.md`, section Build log, lists the fields. For example:

```json
{"at":"2026-12-06T12:00:00Z","task":"T1","title":"Greet a plain name","status":"planned","scenarios":["R1.1"]}
{"at":"2026-12-06T12:01:30Z","task":"T1","status":"in-progress","scenarios":[]}
{"at":"2026-12-06T12:04:10Z","task":"T1","status":"red","scenarios":[],"comment":"fails: the greeting is still Hello, world"}
{"at":"2026-12-06T12:08:40Z","task":"T1","status":"green","scenarios":[]}
{"at":"2026-12-06T12:09:55Z","task":"T1","status":"done","scenarios":[],"commit":"3f9c2ab","comment":"greets the name given"}
```

The implementer appends the task's `red` and `green` lines; you append the others. A task is `blocked` only when you cannot go on without the engineer, and its `comment` says what you need from them, or when the plan marks it `Replaced by`, and its `comment` names the tasks that replace it. Never log `blocked` or `done` to get past the Stop hook. Only when you must stop before the build is done (you have no question tool, or the engineer said to stop), the hook lists what is unfinished: say in your reply that the build is not finished and why, and stop again. The second stop goes through.

## Check

1. If `.gitignore` does not hold `.hoshin/`, add it and commit `.gitignore` alone, in the repository's convention. Make every other edit first: the Stop hook takes any changed file outside `intent/` and `.hoshin/` that is newer than the results as a sign they are stale.
2. Empty `.hoshin/results/`, then run the full build and test suite the way the repository's CI does, with no warnings it would fail on, writing CTRF results to `.hoshin/results/`. `GRAMMAR.md`, section Tests that ran, gives the reporter for each test runner.
3. Run the build check, and have every problem it prints fixed until it prints none:

   ```
   sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" build intent/<system>/<change> --results .hoshin/results
   ```

   A problem in the code or the tests is a fix, made as above; then go back to step 2, since the results are stale. A skipped test proves nothing. Never skip, delete or weaken a test to quiet the check. A problem in `intent.md`, `spec.md` or `plan.md` is not yours to fix: tell the engineer.

When you finish, a Stop hook runs the same check; `GRAMMAR.md`, section Stop hook, says when.

## Review

1. Dispatch a fresh subagent as the reviewer, with the `hoshin:review` skill. Give it the change folder, the base branch, and nothing of your own reasoning. Wait for its report.
2. Have every `high` finding fixed, and every `medium` one that is cheap to fix, each as a fix, then run Check again. If the fixes were more than small, have the change reviewed once more. Stop after two review rounds.
3. Commit the rest of `build-log.jsonl`, and `review.md` if the reviewer left any of it uncommitted, naming each path in `git commit -- <path>` so nothing else that is staged goes in.

## Hand over

1. Before you push, `git status` shows nothing uncommitted outside `.hoshin/`.
2. If the engineer has not asked you to open a pull request, ask before you push.
3. Open the pull request with a title in the repository's convention. The description holds what the change does in a few lines from the intent, each scenario and the test that proves it, the plan's engineering decisions and any made while building, and the review summary with any finding still open.
4. When CI fails, read why, have it fixed, and push again. Never skip, delete or weaken a test or a check to get green.
