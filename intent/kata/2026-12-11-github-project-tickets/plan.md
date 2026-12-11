---
title: Track a system's tickets on a GitHub project instead of Jira
system: kata
date: 2026-12-11
status: draft
---

# Plan: Track a system's tickets on a GitHub project instead of Jira

`kata_sdlc::jira` becomes `kata_sdlc::tracker`, which reads `intent/<system>/tracker.json` and dispatches each call to the Jira client (moved to `tracker/jira/`) or a new GitHub Projects client (`tracker/github/`) over GitHub's GraphQL API. The CLI, the Workbench commands, `Kata.Workflows` and the screens package get tracker-neutral names. Rust tests run with `cargo test -p kata-sdlc` and `cargo test -p kata-cli --test changes_it`; frontend tests with `npm test -- --watch=false` in `app/`.

## T1: tracker.json and the tracker module

Scenarios: R1.1, R1.2, R1.3, R1.4, R4.1

### Tests

- `crates/kata-sdlc/src/tracker/config.rs`: `a_systems_tracker_json_names_github__2026_12_11_github_project_tickets_r1_1 [2026-12-11-github-project-tickets/R1.1]`, asserting the GitHub setup's defaults and that `on` in Jira and an unknown tracker are refused.
- `crates/kata-sdlc/src/tracker/config.rs`: `a_leftover_jira_json_reads_as_jira_until_the_next_save__2026_12_11_github_project_tickets_r1_2 [2026-12-11-github-project-tickets/R1.2]`, asserting the save writes tracker.json with the fields and removes jira.json.
- `crates/kata-sdlc/src/tracker/config.rs`: `choosing_github_over_jira_switches_the_tracker__2026_12_11_github_project_tickets_r1_3 [2026-12-11-github-project-tickets/R1.3]`, asserting Jira's fields are dropped and GitHub's kept on a second save.
- `crates/kata-sdlc/src/tracker/config.rs`: `a_bad_github_setup_is_refused_and_nothing_is_written__2026_12_11_github_project_tickets_r1_4 [2026-12-11-github-project-tickets/R1.4]`, asserting each bad setup fails and no file appears.
- `crates/kata-sdlc/src/tracker/token.rs`: `the_github_token_comes_from_its_own_variable_before_the_store__2026_12_11_github_project_tickets_r4_1 [2026-12-11-github-project-tickets/R4.1]`, asserting `KATA_GITHUB_TOKEN` wins and the store entry is `github:<host>`.

### Steps

1. Move `jira/` to `tracker/` (`client.rs` becomes `tracker/jira/mod.rs`), with `TrackerKind`, `TicketError`, `Ticket`, `TicketMove` and `TicketStatus` shared by both trackers.
2. In `tracker/config.rs`, read `tracker.json` (tagged by `tracker`) or a legacy `jira.json`; `save_setup` keeps fields for the same kind, starts afresh for the other, and removes `jira.json`.
3. In `tracker/token.rs`, key the store and the variable by tracker kind.
4. In `store.rs`, rename the settings to `tickets: { enabled, jiraEmail }`, still reading the old `jira` key.

## T2: The GitHub Projects client

Scenarios: R2.1, R2.2, R2.3, R3.1, R3.2, R3.3, R3.4, R4.2, R4.3, R4.4, R6.1

### Tests

- `crates/kata-sdlc/src/tracker/github/mod.rs`: `an_issue_is_named_in_full_or_in_the_systems_repository__2026_12_11_github_project_tickets_r2_1 [2026-12-11-github-project-tickets/R2.1]`, asserting each accepted and refused form.
- `crates/kata-sdlc/src/tracker/github/mod.rs`: `github_com_and_enterprise_server_have_their_own_api__2026_12_11_github_project_tickets_r4_4 [2026-12-11-github-project-tickets/R4.4]`, asserting both API addresses.
- `crates/kata-sdlc/src/tracker/mod.rs`: `an_issue_reads_with_its_status_on_the_project__2026_12_11_github_project_tickets_r2_2 [2026-12-11-github-project-tickets/R2.2]`, asserting the status comes from this project and the 404 wording.
- `crates/kata-sdlc/src/tracker/mod.rs`: `an_issue_not_on_the_project_has_no_status__2026_12_11_github_project_tickets_r2_3 [2026-12-11-github-project-tickets/R2.3]`, asserting `in_project` is false.
- `crates/kata-sdlc/src/tracker/mod.rs`: `the_moves_are_the_other_status_options__2026_12_11_github_project_tickets_r3_1 [2026-12-11-github-project-tickets/R3.1]`, asserting the labels and that no mutation is sent.
- `crates/kata-sdlc/src/tracker/mod.rs`: `a_move_sets_the_status_and_fills_empty_defaults__2026_12_11_github_project_tickets_r3_2 [2026-12-11-github-project-tickets/R3.2]`, asserting the two field updates in order.
- `crates/kata-sdlc/src/tracker/mod.rs`: `an_issue_off_the_project_is_added_before_its_move__2026_12_11_github_project_tickets_r3_3 [2026-12-11-github-project-tickets/R3.3]`, asserting the add comes first.
- `crates/kata-sdlc/src/tracker/mod.rs`: `a_status_no_longer_on_the_board_is_refused__2026_12_11_github_project_tickets_r3_4 [2026-12-11-github-project-tickets/R3.4]`, asserting no mutation.
- `crates/kata-sdlc/src/tracker/mod.rs`: `no_github_token_means_no_request__2026_12_11_github_project_tickets_r4_2 [2026-12-11-github-project-tickets/R4.2]`, asserting the fake site saw nothing.
- `crates/kata-sdlc/src/tracker/mod.rs`: `who_am_i_warns_when_the_token_lacks_the_project_scope__2026_12_11_github_project_tickets_r4_3 [2026-12-11-github-project-tickets/R4.3]`, asserting the warning from `X-OAuth-Scopes`.
- `crates/kata-sdlc/src/tracker/mod.rs`: `with_tickets_off_nothing_reaches_github__2026_12_11_github_project_tickets_r6_1 [2026-12-11-github-project-tickets/R6.1]`, asserting every call refuses before a request.

### Steps

1. In `tracker/github/mod.rs`, parse issue references, read the issue with its project items and the project's fields, list the other Status options, and move: check everything first, add the item if missing, set Status, then fill empty defaults (single select, iteration, text, number, date).
2. Add `tracker/fake.rs`, a loopback server shared by both trackers, and `tracker/github/fake.rs`, a project board.

## T3: A new change from an issue

Scenarios: R5.1

### Tests

- `crates/kata-sdlc/src/repo/runspec.rs`: `a_new_change_starts_from_a_github_issue__2026_12_11_github_project_tickets_r5_1 [2026-12-11-github-project-tickets/R5.1]`, asserting the fenced issue, the ticket line and no token.

### Steps

1. `new_change_task` names the tracker in its fence and wording.

## T4: kata changes ticket, the Workbench commands and Kata.Workflows

Scenarios: R6.2

### Tests

- `crates/kata-cli/tests/changes_it.rs`: `kata_changes_ticket_moves_prints_the_github_moves_as_json__2026_12_11_github_project_tickets_r6_2 [2026-12-11-github-project-tickets/R6.2]`, against a fake GitHub API.

### Steps

1. `kata changes ticket` gets `moves`, `move`, `setup` and `login --tracker`, with `KATA_TICKETS_ENABLED`.
2. The Tauri commands become `ticket_*`; regenerate bindings for `kata-sdlc` and `kata-app`.
3. In `dotnet/`, `KataTicketAccess`, `KataTracker`, `TicketMovesAsync`, `TicketMoveAsync`, `TicketSetupAsync` and `TicketLoginAsync`.

## T5: The change screens

Scenarios: R6.3, R6.4

### Tests

- `app/src/app/runner/changes-screen.spec.ts`: `KataChangesScreen with a GitHub project chooses GitHub for a system and saves its project and token [2026-12-11-github-project-tickets/R6.3]`.
- `app/src/app/runner/changes-screen.spec.ts`: `KataChangesScreen with a GitHub project shows the issue, its Status and the other statuses to move to [2026-12-11-github-project-tickets/R6.4]`.

### Steps

1. The screens' backend port becomes `tickets: KataTicketBackend`; the Workbench and the browser fixtures implement it.
2. The Tickets dialog picks Jira or GitHub per system, with each tracker's own inputs and a token, and warns when the choice replaces the other tracker.

## Engineering decisions

- GraphQL, not REST: GitHub Projects v2 has no REST API for field values.
- Kata's own HTTP client, never `gh`: `hidden_command` refuses it, and the engineer's `gh` login is not Kata's credential.
- `GITHUB_TOKEN` is not read, so a CI token never moves a board by accident.
