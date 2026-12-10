//! The repository mode's commands: thin calls over `kata_sdlc::repo`, run off the async worker. The same values
//! `kata changes` prints for other hosts.

use kata_core::RunSpec;
use kata_sdlc::repo::{
    accept, checks, delete, diff, knowledge, machine,
    runspec::{self, HoshinRunRequest},
    stage::HoshinAction,
    view,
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
    blocking(move || runspec::spec(&root(&folder)?, &request).map_err(|e| e.to_string())).await
}
