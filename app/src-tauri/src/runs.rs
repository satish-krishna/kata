//! The table of live runs behind the Workbench's `run_spec`. Pure and generic over
//! the child handle so tests can use a fake; the app uses `CommandChild`.

use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};
use tauri_plugin_shell::process::CommandChild;

/// One run the backend is tracking.
pub struct LiveRun<C = CommandChild> {
    pub id: u64,
    pub workdir: PathBuf,
    pub child: Option<C>,
}

/// What the close guard shows of a live run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LiveSummary {
    pub id: u64,
    pub workdir: PathBuf,
}

/// Every live run, keyed by id.
pub struct RunTable<C = CommandChild> {
    runs: BTreeMap<u64, LiveRun<C>>,
}

impl<C> Default for RunTable<C> {
    fn default() -> Self {
        Self {
            runs: BTreeMap::new(),
        }
    }
}

/// A folder compared by its components, case-folded and with either slash, so `D:\ws\app` and `d:/ws/app/`
/// are one folder.
fn folder_key(path: &Path) -> Vec<String> {
    let text = path.to_string_lossy().replace('\\', "/");
    Path::new(&text)
        .components()
        .filter(|c| !matches!(c, Component::CurDir))
        .map(|c| c.as_os_str().to_string_lossy().to_lowercase())
        .collect()
}

impl<C> RunTable<C> {
    /// Decide whether a run in `workdir` may start: never two runs in one folder, and one run at a time.
    pub fn claim(&self, workdir: &Path) -> Result<(), String> {
        let folder = folder_key(workdir);
        if self.runs.values().any(|r| folder_key(&r.workdir) == folder) {
            return Err(format!(
                "Another run is already working in {}.",
                workdir.display()
            ));
        }
        if !self.runs.is_empty() {
            return Err("Another task is already running.".into());
        }
        Ok(())
    }

    /// Every live run, oldest id first.
    pub fn live(&self) -> Vec<LiveSummary> {
        self.runs
            .values()
            .map(|r| LiveSummary {
                id: r.id,
                workdir: r.workdir.clone(),
            })
            .collect()
    }

    pub fn insert(&mut self, run: LiveRun<C>) {
        self.runs.insert(run.id, run);
    }

    /// Remove only `id`, so a stale reader never clears a newer run.
    pub fn remove(&mut self, id: u64) -> Option<LiveRun<C>> {
        self.runs.remove(&id)
    }

    pub fn get_mut(&mut self, id: u64) -> Option<&mut LiveRun<C>> {
        self.runs.get_mut(&id)
    }
}

/// Put the run id and the event's position in the run around a kata event, leaving the event itself unchanged.
pub fn wrap(run_id: u64, seq: u64, event: Value) -> Value {
    serde_json::json!({ "runId": run_id, "seq": seq, "event": event })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn live(id: u64, workdir: &str) -> LiveRun<()> {
        LiveRun {
            id,
            workdir: PathBuf::from(workdir),
            child: None,
        }
    }

    fn table(runs: Vec<LiveRun<()>>) -> RunTable<()> {
        let mut t = RunTable::<()>::default();
        for r in runs {
            t.insert(r);
        }
        t
    }

    #[test]
    fn claim_allows_the_first_run() {
        let t = RunTable::<()>::default();
        assert!(t.claim(Path::new("D:/ws/app")).is_ok());
    }

    #[test]
    fn claim_refuses_a_second_run_in_the_same_folder() {
        let t = table(vec![live(1, r"D:\ws\app")]);
        let err = t.claim(Path::new("D:/ws/app/")).unwrap_err();
        assert_eq!(err, "Another run is already working in D:/ws/app/.");
    }

    #[test]
    fn claim_refuses_a_second_run_elsewhere() {
        let t = table(vec![live(1, "D:/ws/app")]);
        assert_eq!(
            t.claim(Path::new("D:/ws/api")).unwrap_err(),
            "Another task is already running."
        );
    }

    #[test]
    fn live_lists_every_run_oldest_first() {
        let t = table(vec![live(2, "D:/o"), live(1, "D:/c/a")]);
        let ids: Vec<u64> = t.live().iter().map(|r| r.id).collect();
        assert_eq!(ids, [1, 2]);
    }

    #[test]
    fn remove_ignores_a_stale_id() {
        let mut t = table(vec![live(2, "D:/ws/app")]);
        assert!(t.remove(1).is_none());
        assert_eq!(t.live().len(), 1);
        assert!(t.remove(2).is_some());
        assert!(t.live().is_empty());
    }

    #[test]
    fn wrap_puts_the_run_id_and_the_position_around_the_event_unchanged() {
        let event = json!({ "type": "turn", "n": 3 });
        let wrapped = wrap(7, 12, event.clone());
        assert_eq!(wrapped, json!({ "runId": 7, "seq": 12, "event": event }));
    }
}
