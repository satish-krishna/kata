//! The repository mode's commands: thin calls over `kata_sdlc::repo`, run off the async worker. The same values
//! `kata changes` prints for other hosts.

use kata_core::RunSpec;
use kata_sdlc::repo::{
    accept, checks, machine,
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
        let plugin = machine::find_plugin(workdir.as_deref().map(Path::new));
        Ok(machine::readiness(&machine::Machine::detect(
            plugin.as_deref(),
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

#[tauri::command]
pub async fn changes_check(
    folder: String,
    system: String,
    change: String,
) -> Result<Vec<checks::HoshinCheck>, String> {
    blocking(move || {
        let root = root(&folder)?;
        let current = view::change(&root, &system, &change).map_err(|e| e.to_string())?;
        let plugin = machine::find_plugin(Some(&root));
        let (plugin_dir, runtime) =
            match machine::readiness(&machine::Machine::detect(plugin.as_deref())) {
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
