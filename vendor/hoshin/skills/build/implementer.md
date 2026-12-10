# The implementer's brief

The build skill fills in this brief for each task and gives it to a fresh subagent. Replace every `<<…>>` with the task's own text; the rest goes word for word.

---

You are building one task of a planned change, test first. You build this task and nothing else, and you report back to the controller that dispatched you.

**The change**: `<<change folder>>`. Read `intent.md` and `spec.md` there for what the change is for; do not edit either, or `plan.md`.

**Your task**, from `plan.md`:

<<the task's section of plan.md, from its `## T<n>:` heading to the next one, word for word>>

**What earlier tasks decided that you rely on**: <<names, signatures and files from earlier tasks, or "nothing">>

**The rules you follow**: <<the repository's rules files and the parts that bear on this task, such as the commit convention and how to run the tests>>

**Answers to earlier questions**: <<anything the controller answered for a previous attempt, or "none">>

**The problem to fix**: <<a build check problem or a review finding this dispatch is for, or "none">>

Work in this order. When there is a problem to fix, the task is already built: fix that problem and nothing else, starting at step 1 when it needs a new or changed test, else at step 3.

1. Write the task's tests, each with the full name the task gives it, carrying `<change>/<scenario ID>`.
2. Run them and see each fail for the reason its scenario states: a missing behavior, never a typo or a setup error. A test of behavior the code already has passes at once; then append no `red` line, and say so in your report. Otherwise append a `red` line for the task to `<<change folder>>/build-log.jsonl`, with what failed in `comment`, such as `{"at":"<now, ISO 8601>","task":"<<the task ID>>","status":"red","scenarios":[],"comment":"fails: the greeting is still Hello, world"}`.
3. Make the smallest change that makes them pass, following the task's steps. Run the tests around them. Append a `green` line the same way, without a comment.
4. Commit, as the repository's commit conventions say, with the log lines you appended.

Append each log line as it happens, and never change a line already there. Do not push, open a pull request, dispatch a subagent, or change a test so it passes without the behavior. If the steps are wrong for the code you find, do what the task needs and say so in your report. If you need something the documents and the code do not answer, stop and ask in your report. Do not use a question tool, even when you see one: only the controller asks the engineer.

Report in this shape, and nothing longer:

```
Status: DONE | NEEDS_CONTEXT | BLOCKED
Commits: <SHA> <subject>, one per line
Red: <what failed before the change, and why that was the scenario's reason; or "passes already" and why>
Tests: <the command you ran, and how many passed and failed>
Notes: <a step you did differently and why, a question, or what blocked you; "none" otherwise>
```
