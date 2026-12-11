//! The repository mode's commands: thin calls over `kata_sdlc::repo`, run off the async worker. The same values
//! `kata changes` prints for other hosts.

use kata_core::RunSpec;
use kata_sdlc::repo::{
    accept, checks, delete, diff, knowledge, machine,
    runspec::{self, HoshinRunRequest},
    stage::HoshinAction,
    view,
};
use kata_sdlc::tracker::{
    self, Access, Ticket, TicketMove, TicketStatus, TrackerKind, TrackerSetup,
};
use std::path::{Path, PathBuf};

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| e.to_string())?
}

fn root(folder: &str) -> Result<PathBuf, String> {
    view::root_of(Path::new(folder)).map_err(|e| e.to_string())
}

/// Whether this machine can run the mode, with the plugin a run in `workdir` would be given.
#[tauri::command]
pub async fn changes_ready(workdir: Option<String>) -> Result<machine::HoshinReadiness, String> {
    blocking(move || {
        Ok(machine::readiness(&machine::Machine::detect_in(
            workdir.as_deref().map(Path::new),
        )))
    })
    .await
}

#[tauri::command]
pub async fn changes_repo(folder: String) -> Result<view::HoshinRepoView, String> {
    blocking(move || view::repo(Path::new(&folder)).map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn changes_show(
    folder: String,
    system: String,
    change: String,
) -> Result<view::HoshinChangeView, String> {
    blocking(move || view::change(&root(&folder)?, &system, &change).map_err(|e| e.to_string()))
        .await
}

/// Every system's knowledge: each repository's context folder in full, and the system's policies.
#[tauri::command]
pub async fn changes_context(folder: String) -> Result<Vec<knowledge::HoshinKnowledge>, String> {
    blocking(move || knowledge::knowledge(Path::new(&folder)).map_err(|e| e.to_string())).await
}

/// What the change's branch changed against the default branch.
#[tauri::command]
pub async fn changes_diff(
    folder: String,
    system: String,
    change: String,
) -> Result<diff::HoshinDiff, String> {
    blocking(move || diff::diff(&root(&folder)?, &system, &change).map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn changes_set(
    folder: String,
    system: String,
    change: String,
    action: HoshinAction,
) -> Result<view::HoshinChangeView, String> {
    blocking(move || {
        accept::apply(&root(&folder)?, &system, &change, action).map_err(|e| e.to_string())
    })
    .await
}

/// Deletes a change whose build has not started, and answers the repository as it reads after.
#[tauri::command]
pub async fn changes_delete(
    folder: String,
    system: String,
    change: String,
) -> Result<view::HoshinRepoView, String> {
    blocking(move || delete::delete(&root(&folder)?, &system, &change).map_err(|e| e.to_string()))
        .await
}

#[tauri::command]
pub async fn changes_check(
    folder: String,
    system: String,
    change: String,
) -> Result<Vec<checks::HoshinCheck>, String> {
    blocking(move || {
        let root = root(&folder)?;
        let current = view::change(&root, &system, &change).map_err(|e| e.to_string())?;
        let (plugin_dir, runtime) =
            match machine::readiness(&machine::Machine::detect_in(Some(&root))) {
                machine::HoshinReadiness::Ready {
                    plugin_dir,
                    runtime,
                    ..
                } => (plugin_dir, runtime),
                machine::HoshinReadiness::Blocked { message, .. } => return Err(message),
            };
        Ok(checks::checks_for(&root, &current)
            .into_iter()
            .map(|kind| checks::run(&root, &plugin_dir, &runtime, &current.folder, kind))
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn changes_runspec(folder: String, request: HoshinRunRequest) -> Result<RunSpec, String> {
    blocking(move || {
        runspec::spec_with(&root(&folder)?, &request, &access()).map_err(|e| e.to_string())
    })
    .await
}

/// What this machine gives a ticket call: the Workbench's switch and Jira email, each token from its variable or
/// the credential store.
fn access() -> Access {
    Access::from_settings(&kata_sdlc::store::load_settings().tickets)
}

/// Which systems of the repository have a tracker, and whether a token is kept for each site.
#[tauri::command]
pub async fn ticket_status(folder: String) -> Result<TicketStatus, String> {
    blocking(move || Ok(tracker::status(&root(&folder)?, &access()))).await
}

/// One ticket with the fields the system's `tracker.json` maps.
#[tauri::command]
pub async fn ticket_show(folder: String, system: String, key: String) -> Result<Ticket, String> {
    blocking(move || {
        tracker::ticket(&root(&folder)?, &system, &key, &access()).map_err(|e| e.to_string())
    })
    .await
}

/// The moves the ticket can make now.
#[tauri::command]
pub async fn ticket_moves(
    folder: String,
    system: String,
    key: String,
) -> Result<Vec<TicketMove>, String> {
    blocking(move || {
        tracker::moves(&root(&folder)?, &system, &key, &access()).map_err(|e| e.to_string())
    })
    .await
}

/// Moves the ticket with the move the engineer picked; answers the ticket as it reads after.
#[tauri::command]
pub async fn ticket_move(
    folder: String,
    system: String,
    key: String,
    id: String,
) -> Result<Ticket, String> {
    blocking(move || {
        tracker::move_ticket(&root(&folder)?, &system, &key, &id, &access())
            .map_err(|e| e.to_string())
    })
    .await
}

/// The account the token signs in as on the system's site.
#[tauri::command]
pub async fn ticket_whoami(folder: String, system: String) -> Result<String, String> {
    blocking(move || {
        tracker::whoami(&root(&folder)?, &system, &access()).map_err(|e| e.to_string())
    })
    .await
}

/// Sets a system's tracker and site in its `tracker.json`, making the file the first time; answers the status.
#[tauri::command]
pub async fn ticket_save_setup(
    folder: String,
    system: String,
    setup: TrackerSetup,
) -> Result<TicketStatus, String> {
    blocking(move || {
        tracker::save_setup(&root(&folder)?, &system, &setup, &access()).map_err(|e| e.to_string())
    })
    .await
}

/// Saves the tickets switch and the Jira email, keeping the rest of the settings; answers the settings as saved.
#[tauri::command]
pub async fn ticket_save_settings(
    settings: kata_sdlc::store::TicketSettings,
) -> Result<kata_sdlc::store::Settings, String> {
    blocking(move || {
        let mut all = kata_sdlc::store::load_settings();
        all.tickets = kata_sdlc::store::TicketSettings {
            enabled: settings.enabled,
            jira_email: settings
                .jira_email
                .map(|e| e.trim().to_string())
                .filter(|e| !e.is_empty()),
        };
        kata_sdlc::store::save_settings(&all).map_err(|e| e.to_string())?;
        Ok(all)
    })
    .await
}

/// Keeps a token for a tracker's site in the credential store, or forgets it when `token` is empty. The token goes
/// one way: no command reads it back.
#[tauri::command]
pub async fn ticket_save_token(
    kind: TrackerKind,
    host: String,
    token: String,
) -> Result<(), String> {
    blocking(move || {
        let host = tracker::config::normalize_host(&host)
            .ok_or_else(|| format!("{host:?} is not an https address"))?;
        tracker::token::save(kind, &host, &token, &tracker::token::Keychain)
            .map_err(|e| e.to_string())
    })
    .await
}
