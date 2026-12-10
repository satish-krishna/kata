//! The hoshin 2.0 repository mode: one git repository, its `intent/` folder as the whole record.
//!
//! Hoshin 2.0 keeps a change in `intent/<system>/<change>/` (`intent.md`, `spec.md`, `build-log.jsonl` and
//! `review.md`) and a system's context in `intent/<system>/context/<repository>.md`. The only state is the
//! `status` field of the intent's and the spec's front matter; the build log and the review say how far the
//! build and the review got. Kata reads those files itself and asks the plugin only to run its checks.
//!
//! Every decision the screens show is made here: the stage of a change, the actions it offers, the task list a
//! build log comes to and the open findings of a review. A host (the Workbench over Tauri, Dojo over the `kata`
//! CLI) passes the answers through unchanged.

pub mod accept;
pub mod build_log;
pub mod checks;
pub mod context;
pub mod delete;
pub mod diff;
pub mod docs;
pub mod knowledge;
pub mod machine;
pub mod review;
pub mod runspec;
pub mod stage;
pub mod view;

use std::path::{Component, Path};

/// The folder under a repository's root that holds every system's documents.
pub const INTENT_DIR: &str = "intent";

/// The folder under a system's folder that holds its context files; never a change.
pub const CONTEXT_DIR: &str = "context";

/// Whether `name` is safe to join under `intent/` as one folder: a single normal path part, so a name from a
/// host can never reach outside the repository.
pub fn is_folder_name(name: &str) -> bool {
    if name.is_empty()
        || name.trim() != name
        || name.starts_with('.')
        || name.contains(['/', '\\', ':'])
    {
        return false;
    }
    let mut parts = Path::new(name).components();
    matches!(
        (parts.next(), parts.next()),
        (Some(Component::Normal(_)), None)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_names_stay_inside_intent() {
        assert!(is_folder_name("greet-by-name"));
        assert!(is_folder_name("2026-12-06-photos"));
        for bad in [
            "", " ", " a", "a ", ".", "..", ".hidden", "a/b", "a\\b", "/abs", "C:",
        ] {
            assert!(!is_folder_name(bad), "{bad:?} must be refused");
        }
    }
}
