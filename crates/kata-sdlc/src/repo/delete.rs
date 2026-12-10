//! Deleting a change whose build has not started: Kata removes its folder, `intent/<system>/<change>/`, from the
//! working tree and commits nothing. The change's branch, if it has one, stays; a folder that was committed shows
//! as deleted files the engineer commits or restores with git.

use super::view::{self, OpenError};
use std::path::Path;

/// Why a delete was refused.
#[derive(Debug, thiserror::Error)]
pub enum DeleteError {
    #[error(transparent)]
    Open(#[from] OpenError),
    #[error("{system}/{change} has started its build; only a change whose build has not started can be deleted")]
    Built { system: String, change: String },
    #[error("could not delete {path}: {reason}")]
    Remove { path: String, reason: String },
}

/// Deletes the change's folder when its build has not started, and returns the repository as it reads afterwards.
pub fn delete(
    root: &Path,
    system: &str,
    change: &str,
) -> Result<view::HoshinRepoView, DeleteError> {
    let before = view::change(root, system, change)?;
    if !before.row.deletable {
        return Err(DeleteError::Built {
            system: system.into(),
            change: change.into(),
        });
    }
    std::fs::remove_dir_all(root.join(&before.folder)).map_err(|e| DeleteError::Remove {
        path: before.folder.clone(),
        reason: e.to_string(),
    })?;
    Ok(view::repo(root)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repo::view::tests::fixture;

    #[test]
    fn an_unbuilt_change_is_deleted_with_its_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let after = delete(&root, "demo", "older").unwrap();
        assert!(!root.join("intent/demo/older").exists());
        let names: Vec<_> = after.systems[0]
            .changes
            .iter()
            .map(|c| c.change.as_str())
            .collect();
        assert_eq!(names, ["greet-by-name"]);
    }

    #[test]
    fn a_change_whose_build_started_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        assert!(matches!(
            delete(&root, "demo", "greet-by-name"),
            Err(DeleteError::Built { .. })
        ));
        assert!(root.join("intent/demo/greet-by-name/intent.md").exists());
    }

    #[test]
    fn names_that_leave_intent_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        for (system, change) in [("demo", ".."), ("..", "demo"), ("demo", "context")] {
            assert!(matches!(
                delete(&root, system, change),
                Err(DeleteError::Open(OpenError::BadName(_)))
            ));
        }
        assert!(matches!(
            delete(&root, "demo", "missing"),
            Err(DeleteError::Open(OpenError::NoChange { .. }))
        ));
        assert!(root.join("intent/demo/context/greeter.md").exists());
    }
}
