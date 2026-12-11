---
title: Start changes from Jira tickets and move the tickets on
system: kata
date: 2026-12-10
status: draft
---

# Plan: Start changes from Jira tickets and move the tickets on

Kata talks to Jira's REST API itself, from a new `kata_sdlc::jira` module: the site's settings come from `intent/<system>/jira.json` and the token from the OS credential store. The new-change run-spec, `kata changes ticket` and the Workbench's Jira commands all call that module, and the change screens only show what it returns. Rust tests run with `cargo test -p kata-sdlc` (and `-p kata-cli --test changes_it`); frontend tests with `npm test -- --watch=false` in `app/`.

## T1: jira.json and the Jira settings

Scenarios: R1.1, R1.2, R1.3, R1.4, R1.5, R7.1, R7.4

### Tests

- `crates/kata-sdlc/src/tracker/config.rs`: `a_system_with_a_jira_json_has_jira__2026_12_10_jira_tickets_r1_1 [2026-12-10-jira-tickets/R1.1]`, asserting the host, project and field rules load from `intent/kata/jira.json`.
- `crates/kata-sdlc/src/tracker/config.rs`: `a_system_without_a_jira_json_has_no_jira__2026_12_10_jira_tickets_r1_2 [2026-12-10-jira-tickets/R1.2]`, asserting no file means no Jira for that system, not an error.
- `crates/kata-sdlc/src/tracker/config.rs`: `a_field_entry_needs_a_mapping_or_a_default__2026_12_10_jira_tickets_r1_3 [2026-12-10-jira-tickets/R1.3]`, asserting a field with neither `as` nor `default` is refused, naming the field.
- `crates/kata-sdlc/src/tracker/config.rs`: `the_engineer_sets_a_systems_site_for_the_first_time__2026_12_10_jira_tickets_r1_4 [2026-12-10-jira-tickets/R1.4]`, asserting the file is made with the host without its slash and the project in capitals, and a bad host, a bad project key or an unknown system is refused.
- `crates/kata-sdlc/src/tracker/config.rs`: `changing_the_site_keeps_the_fields__2026_12_10_jira_tickets_r1_5 [2026-12-10-jira-tickets/R1.5]`, asserting the field rules survive and an empty project is taken out.
- `crates/kata-sdlc/src/store.rs`: `settings_start_with_jira_off__2026_12_10_jira_tickets_r7_1 [2026-12-10-jira-tickets/R7.1]`, asserting a fresh settings file has Jira off and no email.
- `crates/kata-sdlc/src/store.rs`: `the_settings_file_never_holds_the_token__2026_12_10_jira_tickets_r7_4 [2026-12-10-jira-tickets/R7.4]`, asserting the saved file holds the switch and the email and no token.

### Steps

1. Add `ureq` 3 (native-tls, json), `keyring` 4 and `base64` to `crates/kata-sdlc/Cargo.toml`, and `pub mod jira;` to `lib.rs`.
2. In `jira/config.rs`, load `intent/<system>/jira.json` (`host`, `project`, `fields` of `field` plus `as` or `default`) with unknown keys refused, and accept an https host only (plain http for loopback, for tests).
3. In `jira/config.rs`, add `save_site(root, system, host, project)`: it makes or updates `jira.json`, keeping every other key, and writes nothing unless the result reads. `jira::status` lists the systems with no `jira.json` as `unconfigured`, so the settings can give them a site.
4. In `store.rs`, add `jira: JiraSettings { enabled, email }` to `Settings`, off by default, and regenerate bindings with `cargo test -p kata-sdlc --features ts export_bindings`.

## T2: The token in the credential store

Scenarios: R7.3, R8.2

### Tests

- `crates/kata-sdlc/src/tracker/token.rs`: `the_token_comes_from_the_environment_before_the_store__2026_12_10_jira_tickets_r7_3 [2026-12-10-jira-tickets/R7.3]`, asserting `KATA_JIRA_TOKEN` wins over a saved token.
- `crates/kata-sdlc/src/tracker/token.rs`: `kata_changes_ticket_login_reads_the_token_from_standard_input__2026_12_10_jira_tickets_r8_2 [2026-12-10-jira-tickets/R8.2]`, asserting a piped token is trimmed and saved under `jira:<host>`.

### Steps

1. In `jira/token.rs`, resolve the token from `KATA_JIRA_TOKEN`, then from `keyring` (service `kata`, account `jira:<host>`), behind a `Store` trait so tests use memory. Saving an empty token deletes the entry. `read_piped` reads a token from standard input.

## T3: The REST client, the variant and Atlassian document format

Scenarios: R2.1, R3.3, R6.1

### Tests

- `crates/kata-sdlc/src/tracker/jira/mod.rs`: `the_sites_deployment_type_picks_the_api_and_the_sign_in__2026_12_10_jira_tickets_r2_1 [2026-12-10-jira-tickets/R2.1]`, run over a Cloud and a Data Center fake site, asserting v3 with Basic and v2 with Bearer.
- `crates/kata-sdlc/src/tracker/jira/adf.rs`: `a_cloud_description_reads_as_markdown__2026_12_10_jira_tickets_r3_3 [2026-12-10-jira-tickets/R3.3]`, asserting headings, lists, code and links come out as Markdown.
- `crates/kata-sdlc/src/tracker/jira/mod.rs`: `the_moves_jira_offers_are_listed__2026_12_10_jira_tickets_r6_1 [2026-12-10-jira-tickets/R6.1]`, asserting each transition's name and target status.

### Steps

1. In `jira/client.rs`, detect the variant from `/rest/api/2/serverInfo` (`*.atlassian.net` means Cloud when it cannot be read), resolve field names through `/field`, read a ticket, list transitions with their fields and post a transition. Map refusals to `JiraError` with Jira's own message.
2. In `jira/adf.rs`, turn Atlassian document format into Markdown.
3. Add `jira/fake.rs`, a loopback Jira site for the tests.

## T4: Status, ticket, moves and the Jira switch

Scenarios: R4.2, R6.2, R6.3, R6.4, R7.2

### Tests

- `crates/kata-sdlc/src/tracker/mod.rs`: `no_token_means_no_request__2026_12_10_jira_tickets_r4_2 [2026-12-10-jira-tickets/R4.2]`, asserting the fake site saw no request.
- `crates/kata-sdlc/src/tracker/jira/moves.rs`: `a_move_fills_an_empty_field_the_transition_accepts__2026_12_10_jira_tickets_r6_2 [2026-12-10-jira-tickets/R6.2]`, asserting the default labels go in the move.
- `crates/kata-sdlc/src/tracker/jira/moves.rs`: `a_default_never_overwrites_a_value_the_ticket_has__2026_12_10_jira_tickets_r6_3 [2026-12-10-jira-tickets/R6.3]`, asserting a set field is left out.
- `crates/kata-sdlc/src/tracker/mod.rs`: `a_transition_jira_no_longer_offers_is_refused__2026_12_10_jira_tickets_r6_4 [2026-12-10-jira-tickets/R6.4]`, asserting nothing is posted.
- `crates/kata-sdlc/src/tracker/mod.rs`: `with_jira_off_nothing_reaches_jira__2026_12_10_jira_tickets_r7_2 [2026-12-10-jira-tickets/R7.2]`, asserting every call refuses with "tickets are switched off" and the site saw no request.

### Steps

1. In `jira/mod.rs`, `Access` carries the switch, the email and the token source (`from_settings`, `from_env`, `off`, `fixed`). `status`, `ticket`, `transitions`, `move_ticket` and `whoami` refuse before any request when Jira is off or no token is found.
2. In `jira/moves.rs`, `fields_for_move` fills only fields the transition accepts and the ticket leaves empty.

## T5: A new change from a ticket

Scenarios: R3.1, R3.2, R4.1, R5.1

### Tests

- `crates/kata-sdlc/src/repo/runspec.rs`: `the_ticket_fills_the_new_changes_description__2026_12_10_jira_tickets_r3_1 [2026-12-10-jira-tickets/R3.1]`, asserting the ticket is fenced as quoted material and the skill is told to record `ticket: KATA-42`.
- `crates/kata-sdlc/src/repo/runspec.rs`: `the_engineers_own_words_go_with_the_ticket__2026_12_10_jira_tickets_r3_2 [2026-12-10-jira-tickets/R3.2]`, asserting the notes follow the ticket.
- `crates/kata-sdlc/src/repo/runspec.rs`: `a_refused_read_stops_the_preview__2026_12_10_jira_tickets_r4_1 [2026-12-10-jira-tickets/R4.1]`, asserting the preview fails with Jira's reason.
- `crates/kata-sdlc/src/tracker/jira/mod.rs`: `a_refused_read_stops_with_jiras_reason__2026_12_10_jira_tickets_r4_1 [2026-12-10-jira-tickets/R4.1]`, asserting a 404 reads as not found.
- `crates/kata-sdlc/src/repo/docs.rs`: `the_intents_front_matter_names_the_ticket__2026_12_10_jira_tickets_r5_1 [2026-12-10-jira-tickets/R5.1]`, asserting `HoshinIntent.ticket`.

### Steps

1. `NewChange` gains an optional `ticket`; `spec_with` reads it through `jira::ticket` and builds the task with `new_change_task`.
2. `HoshinIntent` reads `ticket` from front matter. Regenerate the bindings.

## T6: kata changes ticket and the Workbench's commands

Scenarios: R8.1

### Tests

- `crates/kata-cli/tests/changes_it.rs`: `kata_changes_ticket_show_prints_the_ticket_as_json__2026_12_10_jira_tickets_r8_1 [2026-12-10-jira-tickets/R8.1]`, against a fake Data Center site.

### Steps

1. Add `kata changes ticket` with `status`, `show`, `transitions`, `move`, `whoami`, `site` and `login`, with Jira on through `KATA_TICKETS_ENABLED` and `KATA_JIRA_EMAIL`.
2. In `app/src-tauri/src/changes.rs`, add the `jira_*` commands and register them; `sdlc_save_settings` keeps the stored Jira settings.
3. In `dotnet/`, add the ticket calls to `IKataChanges`.

## T7: The change screens

Scenarios: R5.2, R1.4

### Tests

- `app/src/app/runner/changes-screen.spec.ts`: `KataChangesScreen with Jira gives a system its Jira site for the first time from the settings [2026-12-10-jira-tickets/R1.4]`, asserting the site, the project and the token are saved for system shop.
- `app/src/app/runner/changes-screen.spec.ts`: `KataChangesScreen with Jira shows the change page with the ticket, its status and a link [2026-12-10-jira-tickets/R5.2]`, asserting the key, the status and the link.

### Steps

1. Give the change screens' backend an optional `jira` port, implemented by the Workbench over the transport and by the browser fixtures.
2. The new-change form takes a ticket key with a Look up preview; the change head shows the ticket and Move ticket; a Jira settings dialog holds the switch, the email, and per system its site, project key and token (Save writes the system's `jira.json`, the first time too). Nothing of Jira shows while it is off.

## Engineering decisions

- Rust test names carry the scenario as `__2026_12_10_jira_tickets_r<n>_<m>` with `#[allow(non_snake_case)]`: an identifier cannot start with the change's date, so the double underscore is the only form `libtest-to-ctrf.ts` reads.
- HTTP through `ureq` 3 with native-tls, so the platform's certificate roots (and a corporate proxy's CA) apply.
