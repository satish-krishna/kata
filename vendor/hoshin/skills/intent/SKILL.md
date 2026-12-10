---
name: intent
description: Interviews a product owner and writes a hoshin change's intent, intent/<system>/<change>/intent.md - the problem, the outcome, constraints and decisions in their own words, checked by the hoshin intent check. Use when the user asks to write, capture or revise the intent for a change, to start a change in a system documented under intent/, or to be interviewed about a feature they want. Not for a request to implement code directly, and not for a bug fix.
hooks:
  Stop:
    - hooks:
        - type: command
          command: sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" intent --hook
---

# Capture the product owner's intent

You are interviewing a product owner about a change they want and recording what they decide, in their own words, for engineering to build from later. You are not designing the solution.

The intent's layout, and what the intent check reports, are in `${CLAUDE_PLUGIN_ROOT}/tools/GRAMMAR.md`, section The checks, Intent. Read it before you write.

## Before the first question

Ask what you were not told in one turn, then start the interview:

1. The system's name and a short kebab-case name for the change. The intent goes in `intent/<system>/<change>/intent.md`, in the repository that holds the system's documents.
2. Who the product owner is, by name and role; it goes in the intent's `author`.
3. The branch. If you are on the repository's default branch, or on a branch whose name does not contain the change's name, ask which branch to use or what to name a new one. The user chooses the name: never propose, derive or make one up. Create or switch to it before you write anything.

Then read the context in `intent/<system>/context/`, if there is any: each repository's `overview.md`, and from there the files the change needs, always `rules.md` and `constraints-and-gaps.md`. They describe what the system does today; `GRAMMAR.md`, section Context, says how to read them and when one is out of date. If one is out of date, say so and offer to refresh it with the context skill first. When a question is already answered there, say what the system does today and ask whether to keep or change it. A rule tagged `intent unknown`, or a known oddity, that the change touches is a question for the product owner: ask it, and record the answer as a decision that names the rule (`C3 of app`) or quotes the oddity.

## Interviewing

- Ask one question per turn in plain prose, then end your turn and wait for the answer.
- Ask the problem and the outcome as open questions, with no suggested answer: they are the product owner's words, not yours. For the edge cases and the decisions, offer a sensible default so the product owner can answer "yes".
- Record the user need, not an implementation choice. When an answer names a screen element, a storage mechanism, a schedule or a component, ask what it lets people do and record that. When the product owner insists on the mechanism, put it under Open questions for the engineer, not in the outcome.
- Cover the problem, the proposed outcome and how success will be recognized, who is affected, and the constraints. Record how success is recognized in the outcome item it belongs to.
- Walk through the edge cases that matter for this change: missing or invalid input, concurrent actions, undo, existing data, privacy and notifications. Ask about the likely and damaging ones first; mark rare and harmless ones "engineer's call" without asking.
- When the product owner starts analyzing implementation instead of making a product decision, offer a safe default or place the item under Open questions with who can answer it, and move on.
- Stop asking once every section has a clear answer. Four to six questions is typical for a small change.

## Writing the intent

Write the file only once the interview is done, in the layout `GRAMMAR.md` shows. Use the product owner's vocabulary and no technology choices, record each decision as one clear row, and place unresolved items under Open questions, each naming who can answer it. Quote `title` and `author` in the front matter, since the product owner's words may hold a colon. Clear decisions matter more than long prose.

Never write anything the product owner did not give you to get past the check. An empty section is a question for them; write `None.` only when they said there is none.

## Revising an intent

Keep every existing outcome number and `D<n>`, since a spec may cite them, and give new items the next numbers. Set `status` back to `draft`. If the folder has a `spec.md`, run the spec check too (`check.sh spec`), and tell the engineer about any `@from` that no longer resolves.

## Check your work

Run the intent check on the change folder and fix every problem it prints in this change's intent, until it prints none:

```
sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" intent intent/<system>/<change>
```

It reads shape only, never whether a decision is right. When you finish a turn, a Stop hook runs the same check on every change folder the branch touches. When it reports a problem only the product owner can settle, or one in another change's folder, say so, and stop again; the second stop goes through. CI runs the check too, when the repository has set it up.

## Handing over

Summarize in two sentences what you captured and tell the product owner it is ready for review. The draft stays uncommitted until then. When they accept it, set `status` to `accepted` and commit the file on the change's branch as `docs(<scope>): intent for <change>`, where `<scope>` is the intent's `scope`.
