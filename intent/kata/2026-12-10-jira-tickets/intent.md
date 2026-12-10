---
title: "Start changes from Jira tickets and move the tickets on"
system: kata
author: "Satish Krishna Pilla, product owner"
date: 2026-12-10
status: draft
scope: kata
context: [kata@89b416d]
---

# Intent: Start changes from Jira tickets and move the tickets on

## Problem

Teams that track work in Jira start an AI-SDLC change by copying the ticket's text into the New change form by hand, and the change then knows nothing of the ticket it came from. Moving the ticket along as the change progresses means leaving Kata for Jira each time. The ticket and the change drift apart, and the copy step loses fields the team relies on, such as acceptance criteria kept in a custom field.

## Proposed outcome

1. An engineer starting a new change can give a Jira ticket key instead of, or as well as, a description. Kata reads the ticket and shows its text before the run starts, and the intent run starts from that text.
2. The change remembers the ticket it came from, and its page shows the ticket's key, its current status and a link to it.
3. From a change linked to a ticket, the engineer can move the ticket to one of the statuses Jira allows next. Only the engineer's choice moves a ticket; nothing in Kata moves one on its own.
4. A repository says, per system, which Jira site it uses and which ticket fields matter: a field can be brought into the change's text under a heading the team names, or given a default value that Kata fills in when it moves a ticket.
5. All of this sits behind a Jira switch in the engineer's settings that is off by default. With it off, Kata shows nothing of Jira and talks to no Jira site.
6. It works with Jira Cloud and Jira Data Center, and Kata tells them apart from the site's address alone.
7. Dojo, the desktop host of Kata's change screens, offers the same, through the `kata` command it already runs.

**Success looks like:** an engineer types `KATA-42`, sees the ticket's summary and acceptance criteria, starts the change, and later moves `KATA-42` to "In Review" from the change's page without opening Jira.

## Affected users and systems

- **Users:** the engineer working changes in the Workbench or in Dojo. The team that keeps the repository decides which Jira site and fields a system uses.
- **Systems:** the Kata Workbench's change screens and settings, the `kata changes` command, the run screens package Dojo hosts, and the `Kata.Workflows` package. Jira Cloud or Jira Data Center, reached over its web API. The hoshin plugin is used as it is.

## Constraints

- The engineer's Jira token never sits in a file in the repository, in Kata's settings file, in a run-spec, in a run's events or in a log. It is kept in the operating system's credential store, which the Workbench and Dojo share on one machine; an environment variable can supply it instead.
- A ticket moves only on the engineer's own action, to a status Jira offers for that ticket at that moment.
- A field default never overwrites a value the ticket already has.
- Ticket text is written by whoever can edit the ticket; it reaches the run as quoted material, and the run keeps every guard an AI-SDLC run has today.
- Runs get no Jira tool server; Kata does not hand Jira to the agent.

## Decisions

| # | Situation | Decision | What should happen |
|---|---|---|---|
| D1 | How Kata reaches Jira | handle it | Kata calls Jira's web API itself. No Jira tool server is added to runs. |
| D2 | Jira Cloud or Data Center | handle it | Both. Kata asks the site which it is; the repository names only the site's address. |
| D3 | Where a system's Jira site and fields are kept | handle it | In the repository, per system, so the whole team shares them. The switch, the engineer's email and the token stay on the engineer's machine. |
| D4 | Moving a ticket when a stage of the change ends | out of scope | No suggestion or automatic move; the engineer moves the ticket by hand. |
| D5 | Creating a ticket for a change that has none | out of scope | Later. Field defaults are meant to fill a new ticket too when this comes. |
| D6 | The ticket key is unknown, or the token is missing or refused | handle it | The engineer sees Jira's reason in plain words and nothing starts. |
| D7 | Dojo runs Shokunin workflows on a server | handle it | The server makes no Jira calls; only the desktop does. |

## Open questions

None.
