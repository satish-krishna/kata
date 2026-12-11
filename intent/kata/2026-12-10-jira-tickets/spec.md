---
layout: 2
title: Start changes from Jira tickets and move the tickets on
system: kata
date: 2026-12-10
status: draft
---

# Spec: Start changes from Jira tickets and move the tickets on

## Requirements

```gherkin
Feature: Start changes from Jira tickets and move the tickets on

  @R1 @from:outcome-4 @from:D3
  Rule: A system's Jira site and fields are read from its jira.json

    @R1.1
    Scenario: A system with a jira.json has Jira
      Given intent/kata/jira.json holds host "https://acme.atlassian.net", project "KATA" and a field "customfield_10050" mapped as "Acceptance criteria"
      When Kata reads the Jira setup of system "kata"
      Then the host is "https://acme.atlassian.net" with no trailing slash
      And the field "customfield_10050" is mapped under the heading "Acceptance criteria"

    @R1.2
    Scenario: A system without a jira.json has no Jira
      Given system "kata" has no jira.json
      When Kata reads the Jira setup of system "kata"
      Then there is none, and the change screens offer nothing of Jira for it

    @R1.3
    Scenario: A field entry needs a mapping or a default
      Given intent/kata/jira.json has a field "labels" with neither "as" nor "default"
      When Kata reads the Jira setup of system "kata"
      Then it refuses the file, naming the field "labels"

    @R1.4
    Scenario: The engineer gives a system its Jira site for the first time
      Given system "kata" has no jira.json
      When the engineer saves site "https://acme.atlassian.net/" and project "kata" for it in the Jira settings
      Then intent/kata/jira.json holds host "https://acme.atlassian.net" and project "KATA"
      And a site that is not an https address, or a project key that does not start with a letter, is refused and nothing is written

    @R1.5
    Scenario: Changing the site keeps the fields
      Given intent/kata/jira.json holds host "https://old.atlassian.net", project "OLD" and a field "labels" with a default
      When the engineer saves site "https://jira.acme.test" with no project
      Then the file holds host "https://jira.acme.test", no project, and the field "labels" with its default

  @R2 @from:outcome-6 @from:D2
  Rule: Kata tells Jira Cloud from Data Center by asking the site

    @R2.1
    Scenario Outline: The site's deployment type picks the API and the sign-in
      Given the site answers serverInfo with deploymentType "<type>"
      When Kata signs a request with email "dev@acme.test" and token "t0k"
      Then it uses API version "<api>" and an Authorization header of kind "<auth>"

      Examples:
        | type       | api | auth   |
        | Cloud      | 3   | Basic  |
        | Server     | 2   | Bearer |
        | DataCenter | 2   | Bearer |

  @R3 @from:outcome-1 @from:D1
  Rule: A ticket's text is read and shown before the change's run starts

    @R3.1
    Scenario: The ticket fills the new change's description
      Given ticket "KATA-42" has summary "Export to CSV", a description, and "customfield_10050" holding "Rows keep their order"
      When the engineer previews a new change in system "kata" from ticket "KATA-42"
      Then the run's task quotes the summary, the description, and "Rows keep their order" under "Acceptance criteria"
      And it tells the intent skill to record ticket "KATA-42" in the intent's front matter

    @R3.2
    Scenario: The engineer's own words go with the ticket
      Given ticket "KATA-42" exists
      When the engineer previews a new change from "KATA-42" with the description "Start with the admin page"
      Then the task holds the ticket's text and, after it, "Start with the admin page" as the engineer's notes

    @R3.3
    Scenario: A Cloud description in Atlassian document format reads as Markdown
      Given a Cloud ticket whose description is a document with a heading "Why", a paragraph and a two-item bullet list
      When Kata reads the ticket
      Then its description is "## Why", the paragraph, and two "- " lines

  @R4 @from:D6
  Rule: Jira's refusals reach the engineer in plain words and nothing starts

    @R4.1
    Scenario Outline: A refused read stops the preview
      Given Jira answers the ticket read with status <status>
      When the engineer previews a new change from ticket "KATA-404"
      Then no run-spec is made and the engineer reads "<message>"

      Examples:
        | status | message                                          |
        | 404    | Jira has no ticket KATA-404, or it is hidden from you |
        | 401    | Jira refused the token for https://acme.atlassian.net |

    @R4.2
    Scenario: No token means no request
      Given no token is stored for "https://acme.atlassian.net" and KATA_JIRA_TOKEN is unset
      When the engineer previews a new change from ticket "KATA-42"
      Then no request reaches Jira and the engineer reads that no Jira token is saved for the site

  @R5 @from:outcome-2
  Rule: A change remembers its ticket and shows where it stands

    @R5.1
    Scenario: The intent's front matter names the ticket
      Given the intent of change "export-csv" has the front matter line "ticket: KATA-42"
      When Kata reads the change
      Then the change's ticket is "KATA-42"

    @R5.2
    Scenario: The change page shows the ticket's status and link
      Given change "export-csv" is linked to ticket "KATA-42" whose status is "In Progress"
      When the engineer opens the change
      Then the page shows "KATA-42", "In Progress" and a link to https://acme.atlassian.net/browse/KATA-42

  @R6 @from:outcome-3 @from:outcome-4 @from:constraint-2 @from:constraint-3 @from:D4
  Rule: Only the engineer moves a ticket, to a status Jira offers, filling defaults that are empty

    @R6.1
    Scenario: The moves Jira offers are listed
      Given ticket "KATA-42" offers transitions "Start review" to "In Review" and "Done" to "Done"
      When the engineer asks to move the ticket
      Then the choices are "Start review → In Review" and "Done → Done"

    @R6.2
    Scenario: A move fills an empty field the transition accepts
      Given jira.json gives "labels" the default ["kata"] and "resolution" the default "Done"
      And transition "Done" accepts "resolution" and the ticket has no resolution
      When the engineer moves the ticket with "Done"
      Then Kata posts transition "Done" with resolution "Done" and no labels

    @R6.3
    Scenario: A default never overwrites a value the ticket has
      Given jira.json gives "labels" the default ["kata"], transition "Start review" accepts "labels", and the ticket has labels ["ui"]
      When the engineer moves the ticket with "Start review"
      Then Kata posts transition "Start review" with no fields

    @R6.4
    Scenario: A transition Jira no longer offers is refused
      Given ticket "KATA-42" no longer offers transition "31"
      When the engineer moves the ticket with "31"
      Then nothing is posted and the engineer reads that Jira does not offer that move now

  @R7 @from:outcome-5 @from:constraint-1
  Rule: The Jira switch is off by default and the token stays out of files

    @R7.1
    Scenario: Settings start with Jira off
      Given a machine with no Workbench settings file
      When Kata reads the settings
      Then Jira is switched off and no email is set

    @R7.2
    Scenario: With Jira off nothing reaches Jira
      Given Jira is switched off and system "kata" has a jira.json
      When the engineer previews a new change from ticket "KATA-42"
      Then no request reaches Jira and the engineer reads that tickets are switched off

    @R7.3
    Scenario: The token comes from the environment before the credential store
      Given KATA_JIRA_TOKEN is "from-env" and the credential store holds "from-store" for the site
      When Kata reads the token for the site
      Then it uses "from-env"

    @R7.4
    Scenario: The settings file never holds the token
      Given the engineer saves Jira settings with email "dev@acme.test" and a token
      When the settings file is read back
      Then it holds the email and the switch, and no token

  @R8 @from:outcome-7 @from:D7
  Rule: Hosts other than the Workbench reach the same calls through kata changes ticket

    @R8.1
    Scenario: kata changes ticket show prints the ticket as JSON
      Given a repository whose system "kata" has a jira.json, and Jira switched on through KATA_TICKETS_ENABLED
      When a host runs "kata changes ticket show <repo> kata KATA-42"
      Then it prints the ticket's key, summary, status and URL as JSON and exits 0

    @R8.2
    Scenario: kata changes ticket login reads the token from standard input
      Given a host pipes "t0k" to "kata changes ticket login --host https://acme.atlassian.net"
      When the command runs
      Then the token is stored for that host and never appears in its arguments or output
```

## Out of scope

- Moving a ticket when a change's stage changes, or suggesting a move (D4).
- Creating a ticket for a change that has none (D5).
- A Jira tool server in runs (D1).

## Open questions

None.

## Areas of concern

- **Security (policy: security-review):** the token is a credential; it must not reach the webview, a run-spec, an event or a log, and a request must only go to the host the repository names over HTTPS. Ticket text is untrusted input to the run's task.
- **Architecture (policy: kata-architecture):** every Jira decision (which fields fill, which transition is offered, whether Jira is on) is computed in `kata-sdlc` and reaches the screens as data; the preview and the run use the same Rust call.
- **Credential store on Linux:** without a running Secret Service the store is unavailable; the environment variable is the fallback and the error must say so.
- **Network in tests:** the Jira client is tested against a local HTTP server, never a real site.
