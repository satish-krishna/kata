---
title: "Track a system's tickets on a GitHub project instead of Jira"
system: kata
author: "Satish Krishna Pilla, product owner"
date: 2026-12-11
status: draft
scope: kata
context: [kata@b5c5f34]
---

# Intent: Track a system's tickets on a GitHub project instead of Jira

## Problem

Kata can start a change from a Jira ticket and move the ticket on, but teams that plan their work on a GitHub project board have no such path. They copy the issue's text into the New change form by hand and move the card on the board themselves, so the change and the issue drift apart the same way Jira tickets did before.

## Proposed outcome

1. A system's tickets live in exactly one tracker, Jira or a GitHub project, never both. The repository names it per system, and the engineer can switch a system from one to the other in the ticket settings.
2. With a GitHub project, an engineer starts a new change from an issue, named as `owner/repo#42`, the issue's address, or `#42` when the system names its repository. Kata reads the issue and shows its text before the run starts, as it does for a Jira ticket.
3. The change page shows the issue, where it stands on the project's Status field, and a link to it. An issue that is not on the project yet says so.
4. The engineer moves the issue to any other Status option the project offers. An issue not on the project is added to it on its first move. Field defaults the repository names fill project fields the issue leaves empty, and never overwrite one.
5. The switch that keeps Jira off by default now covers tickets of either kind: with it off, Kata shows nothing of either tracker and talks to neither.
6. github.com and GitHub Enterprise Server both work, told apart by the host the repository names.
7. Dojo, the desktop host of Kata's change screens, offers the same through the `kata` command it already runs; the screens package calls a backend the host provides, which now has tracker-neutral names.

**Success looks like:** an engineer types `#42`, sees the issue's summary, starts the change, and later moves the issue to "In review" on the team's board from the change's page without opening GitHub.

## Affected users and systems

- **Users:** the engineer working changes in the Workbench or in Dojo. The team that keeps the repository decides which tracker, project and fields a system uses.
- **Systems:** the Workbench's change screens and settings, the `kata changes ticket` command, the run screens package Dojo hosts, and the `Kata.Workflows` package. GitHub's GraphQL API on github.com or on an Enterprise Server. The hoshin plugin is used as it is.

## Constraints

- The engineer's GitHub token never sits in a file in the repository, in Kata's settings file, in a run-spec, in a run's events or in a log. It is kept in the operating system's credential store, under its own entry beside the Jira one, or supplied by an environment variable.
- Kata never starts `gh` or `git` to reach GitHub; it calls the API itself.
- An issue moves only on the engineer's own action. Kata never opens or closes an issue.
- A field default never overwrites a value the project already holds for the issue.
- Issue text reaches the run as quoted material, with every guard an AI-SDLC run has today.

## Decisions

| # | Situation | Decision | What should happen |
|---|---|---|---|
| D1 | A system names both trackers | handle it | Impossible by construction: one `tracker.json` per system names one tracker. Saving the other kind replaces the file. |
| D2 | A repository still holds the `jira.json` the first version wrote | handle it | It is read as a Jira setup; the next save writes `tracker.json` and removes `jira.json`. |
| D3 | What a move on a GitHub project means | handle it | Setting the project's Status single-select to another of its options. The issue's open or closed state is left alone. |
| D4 | An issue not on the project yet | handle it | It reads with no status, and its first move adds it to the project. |
| D5 | Which GitHub token works | handle it | A classic token with the `project` and `repo` scopes for a board a user owns; a fine-grained token works for an organization's board. Who am I warns when the `project` scope is missing. |
| D6 | Names that said Jira | handle it | Renamed now while unreleased: the Rust module, the CLI subcommands, the .NET types, the screens' backend and the settings switch say ticket or tracker. |
| D7 | Creating an issue for a change that has none | out of scope | Later, as for Jira. |

## Open questions

None.
