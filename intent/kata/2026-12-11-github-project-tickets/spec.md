---
layout: 2
title: Track a system's tickets on a GitHub project instead of Jira
system: kata
date: 2026-12-11
status: draft
---

# Spec: Track a system's tickets on a GitHub project instead of Jira

## Requirements

```gherkin
Feature: Track a system's tickets on a GitHub project instead of Jira

  @R1 @from:outcome-1 @from:D1 @from:D2
  Rule: A system names exactly one tracker in its tracker.json

    @R1.1
    Scenario: A tracker.json names a GitHub project
      Given intent/kata/tracker.json holds tracker "github", project owner "satish-krishna" and number 3, repository "satish-krishna/kata", and a field "Size" with default "M" on "In Progress"
      When Kata reads the tracker setup of system "kata"
      Then the host is "https://github.com", the status field is "Status", and the field "Size" applies on "In Progress"
      And an "on" list in a Jira setup is refused, and a tracker of an unknown kind such as "linear" is refused by name

    @R1.2
    Scenario: A leftover jira.json reads as Jira until the next save
      Given system "kata" has the jira.json the first version wrote, with a field "labels"
      When Kata reads the tracker setup, and the engineer then saves the same Jira site
      Then it reads as Jira, and after the save tracker.json holds tracker "jira" with the field "labels" and jira.json is gone

    @R1.3
    Scenario: Choosing GitHub over Jira switches the tracker
      Given intent/kata/tracker.json holds a Jira setup with a field "labels"
      When the engineer saves a GitHub project for system "kata"
      Then tracker.json holds the GitHub project and no fields from Jira
      And saving GitHub again keeps GitHub's own fields

    @R1.4
    Scenario: A bad GitHub setup is refused and nothing is written
      Given system "kata" has no tracker.json
      When the engineer saves an owner "-acme", a project number 0, a repository "acme" or "acme/../x", or a host "http://ghe.acme.test"
      Then each is refused and system "kata" still has no tracker

  @R2 @from:outcome-2 @from:outcome-3 @from:D4
  Rule: An issue is read with where it stands on the project

    @R2.1
    Scenario: An issue is named in full or in the system's repository
      Given system "kata" names repository "acme/app"
      When the engineer gives "#42", "42", "acme/app#42" or "https://github.com/acme/app/issues/42"
      Then each names issue "acme/app#42", while "acme/web#7" names another repository
      And without a repository "#42" is refused as "not a GitHub ticket, such as owner/repo#42"

    @R2.2
    Scenario: An issue reads with its status on the project
      Given issue "acme/app#42" is on project acme/3 in status "In Progress" and on another project too
      When Kata reads ticket "#42" for system "kata"
      Then it has summary "Export to CSV", status "In Progress" from this project, and its issue link
      And an issue GitHub does not show reads as "GitHub has no ticket acme/app#404, or it is hidden from you"

    @R2.3
    Scenario: An issue not on the project has no status
      Given issue "acme/app#7" is not on project acme/3
      When Kata reads it
      Then it is marked not in the project and has no status

  @R3 @from:outcome-4 @from:D3 @from:constraint-3 @from:constraint-4
  Rule: A move sets the Status field to another option and fills empty defaults

    @R3.1
    Scenario: The moves are the other status options
      Given project acme/3's Status has Todo, In Progress, In Review and Done, and issue "#42" is In Progress
      When the engineer asks to move the issue
      Then the choices are "→ Todo", "→ In Review" and "→ Done", and nothing is changed
      And an issue not on the project is offered all four

    @R3.2
    Scenario: A move sets the status and fills empty defaults
      Given tracker.json gives "Size" the default "M" on "In Review" and "Points" the default 1, and issue "#42" already has 2 points
      When the engineer moves "#42" to In Review
      Then Kata sets Status to In Review and Size to M, and leaves Points alone

    @R3.3
    Scenario: An issue off the project is added before its move
      Given issue "#7" is not on project acme/3
      When the engineer moves it to Done
      Then Kata adds it to the project, then sets Status to Done and fills Points with 1

    @R3.4
    Scenario: A status no longer on the board is refused
      Given project acme/3 has no status option "opt-gone"
      When the engineer moves "#42" with "opt-gone"
      Then nothing changes and the engineer reads "GitHub does not offer that move for acme/app#42 now"

  @R4 @from:outcome-6 @from:D5 @from:constraint-1 @from:constraint-2
  Rule: The GitHub token is the engineer's, kept apart from Jira's

    @R4.1
    Scenario: The GitHub token comes from its own variable before the store
      Given KATA_GITHUB_TOKEN is "from-env" and the credential store holds "from-store" under "github:https://github.com"
      When Kata reads the token for https://github.com
      Then it uses "from-env", without the variable "from-store", and a Jira token for the same address is a different entry

    @R4.2
    Scenario: No GitHub token means no request
      Given no GitHub token is stored for the host and KATA_GITHUB_TOKEN is unset
      When Kata reads issue "#42"
      Then no request reaches GitHub and the engineer reads that no GitHub token is saved, naming KATA_GITHUB_TOKEN

    @R4.3
    Scenario: Who am I warns when the token lacks the project scope
      Given GitHub reports the token's scopes without "project"
      When the engineer tests the GitHub setup
      Then it names the user and warns that moves will fail until the scope is added

    @R4.4
    Scenario: github.com and Enterprise Server have their own API
      When Kata reaches host "https://github.com" or "https://ghe.acme.test"
      Then it calls "https://api.github.com/graphql" or "https://ghe.acme.test/api/graphql"

  @R5 @from:outcome-2 @from:constraint-5
  Rule: A new change starts from an issue as from a Jira ticket

    @R5.1
    Scenario: A new change starts from a GitHub issue
      Given system "demo" tracks project acme/3 for repository "acme/app"
      When the engineer previews a new change from "#42" with the notes "Admins first"
      Then the task quotes issue "acme/app#42" fenced as github-issue, with its fields and the notes after it
      And it tells the intent skill to record "ticket: acme/app#42", and holds no token

  @R6 @from:outcome-5 @from:outcome-7 @from:D6
  Rule: One tickets switch and tracker-neutral calls on every host

    @R6.1
    Scenario: With tickets off nothing reaches GitHub
      Given tickets are switched off and system "kata" tracks a GitHub project
      When the engineer reads, lists moves for, moves or tests an issue
      Then every call refuses because tickets are switched off, and no request reaches GitHub

    @R6.2
    Scenario: kata changes ticket moves prints the GitHub moves as JSON
      Given KATA_TICKETS_ENABLED and KATA_GITHUB_TOKEN are set
      When a host runs "kata changes ticket setup" with a GitHub setup, then "moves" and "show" for "#42"
      Then tracker.json names GitHub, the moves print as JSON with their labels, and the issue prints with its tracker and status

    @R6.3
    Scenario: The settings choose GitHub for a system
      Given system "shop" tracks Jira
      When the engineer chooses GitHub for it in the Tickets settings and gives owner, project number, repository and a token
      Then the dialog warns that this replaces the Jira setup, saves the GitHub setup, and stores the token for https://github.com

    @R6.4
    Scenario: The change page shows the issue and the statuses to move to
      Given change "greet-by-name" is linked to issue "acme/shop#12" in status "In Progress"
      When the engineer opens the change and asks to move it
      Then the page shows the issue, its status, a link to open it in GitHub, and one move per other status, and the one picked is sent
```

## Out of scope

- Creating an issue for a change that has none (D7).
- Opening or closing an issue on a move (D3).
- Reaching GitHub through `gh` or a tool server in runs.

## Open questions

None.

## Areas of concern

- **Security (policy: security-review):** the GitHub token is a credential; it must not reach the webview, a run-spec, an event or a log, and requests go only to the API of the host the repository names, over HTTPS. Issue text is untrusted input to the run's task.
- **Architecture (policy: kata-architecture):** which tracker a system uses, which moves are offered and which defaults fill are computed in `kata-sdlc`; the screens show what it returns.
- **Renames:** the Jira names were unreleased, so they change without a compatibility layer, except that a settings file and a jira.json written by the first version still read.
