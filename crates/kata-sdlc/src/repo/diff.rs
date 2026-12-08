//! What a change's branch changed: its working folder against the point where the branch left the default branch,
//! with each file marked as committed, uncommitted or both, its hunks, and the files each build task's commit
//! touched. Read with libgit2; nothing is written, the index included.
//!
//! The default branch is the one `origin/HEAD` names, else the first of `origin/main`, `origin/master`, `main` and
//! `master` the repository has. Without any of them, or before the first commit, the base is `HEAD` and only the
//! uncommitted work shows.

use super::view::{self, OpenError};
use git2::{Delta, DiffOptions, Oid, Patch, Repository, Tree};
use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;

/// The most lines a file's hunks carry; a longer patch is cut and marked `truncated`.
pub const MAX_LINES_PER_FILE: usize = 2000;

/// How a file changed.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinFileStatus {
    Added,
    Modified,
    Deleted,
    Renamed,
}

/// What a line of a hunk is.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinLineKind {
    Context,
    Added,
    Removed,
}

/// One line of a hunk, with its numbers on each side.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinDiffLine {
    pub kind: HoshinLineKind,
    pub old: Option<u32>,
    pub new: Option<u32>,
    /// The line without its ending.
    pub text: String,
}

/// One hunk of a file.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinHunk {
    /// `@@ -a,b +c,d @@ ...`, without its ending.
    pub header: String,
    pub lines: Vec<HoshinDiffLine>,
}

/// One changed file.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinDiffFile {
    /// From the repository root, with `/`; the new path of a renamed file.
    pub path: String,
    /// The old path of a renamed file.
    pub old_path: Option<String>,
    pub status: HoshinFileStatus,
    pub insertions: u32,
    pub deletions: u32,
    /// A commit on the branch since the base changed it.
    pub committed: bool,
    /// The working folder changes it against `HEAD`.
    pub uncommitted: bool,
    pub binary: bool,
    /// More than [`MAX_LINES_PER_FILE`] lines changed, so the hunks stop there.
    pub truncated: bool,
    pub hunks: Vec<HoshinHunk>,
}

/// The files one build task's commit changed.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinTaskFiles {
    /// `T<n>`.
    pub task: String,
    pub commit: String,
    pub files: Vec<String>,
}

/// What a change's branch changed.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinDiff {
    /// The branch checked out; `None` on a detached or unborn `HEAD`.
    pub branch: Option<String>,
    /// The default branch the base was taken from, `origin/main` for one; `None` when the base is `HEAD`.
    pub base_branch: Option<String>,
    /// The commit the branch left the default branch at; `None` before the first commit.
    pub base: Option<String>,
    pub files: Vec<HoshinDiffFile>,
    pub insertions: u32,
    pub deletions: u32,
    /// For each build task whose log names a commit the repository has, the files that commit changed.
    pub tasks: Vec<HoshinTaskFiles>,
}

fn failed(action: &str, e: git2::Error) -> crate::git::GitError {
    crate::git::GitError::from_git2(action, e)
}

/// Why a diff could not be read.
#[derive(Debug, thiserror::Error)]
pub enum DiffError {
    #[error(transparent)]
    Open(#[from] OpenError),
    #[error(transparent)]
    Git(#[from] crate::git::GitError),
}

/// What the branch of the change `system/change`, checked out in the repository at `root`, changed.
pub fn diff(root: &Path, system: &str, change: &str) -> Result<HoshinDiff, DiffError> {
    let view = view::change(root, system, change)?;
    let repo = Repository::open(root).map_err(|e| failed("rev-parse --git-dir", e))?;
    let head = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
    let branch = repo
        .head()
        .ok()
        .filter(|h| h.is_branch())
        .and_then(|h| h.shorthand().ok().map(str::to_string));
    let (base_branch, base) = match &head {
        Some(head) => match default_branch(&repo) {
            Some((name, tip)) => match repo.merge_base(head.id(), tip) {
                Ok(b) => (Some(name), Some(b)),
                Err(_) => (None, Some(head.id())),
            },
            None => (None, Some(head.id())),
        },
        None => (None, None),
    };
    let tree_of = |id: Option<Oid>| -> Result<Option<Tree>, git2::Error> {
        id.map(|id| repo.find_commit(id).and_then(|c| c.tree()))
            .transpose()
    };
    let base_tree = tree_of(base).map_err(|e| failed("merge-base", e))?;
    let head_tree =
        tree_of(head.as_ref().map(|h| h.id())).map_err(|e| failed("rev-parse HEAD", e))?;

    let paths = |d: &git2::Diff| -> HashSet<String> {
        d.deltas()
            .flat_map(|d| [d.old_file().path(), d.new_file().path()])
            .flatten()
            .map(slash)
            .collect()
    };
    let committed = repo
        .diff_tree_to_tree(base_tree.as_ref(), head_tree.as_ref(), None)
        .map_err(|e| failed("diff base..HEAD", e))?;
    let committed = paths(&committed);
    let mut opts = untracked();
    let uncommitted = repo
        .diff_tree_to_workdir_with_index(head_tree.as_ref(), Some(&mut opts))
        .map_err(|e| failed("diff HEAD", e))?;
    let uncommitted = paths(&uncommitted);

    let mut opts = untracked();
    let mut whole = repo
        .diff_tree_to_workdir_with_index(base_tree.as_ref(), Some(&mut opts))
        .map_err(|e| failed("diff base", e))?;
    whole
        .find_similar(None)
        .map_err(|e| failed("diff base", e))?;

    let mut files = Vec::new();
    let (mut insertions, mut deletions) = (0u32, 0u32);
    for idx in 0..whole.deltas().len() {
        let Some(delta) = whole.get_delta(idx) else {
            continue;
        };
        let status = match delta.status() {
            Delta::Added | Delta::Untracked => HoshinFileStatus::Added,
            Delta::Deleted => HoshinFileStatus::Deleted,
            Delta::Renamed => HoshinFileStatus::Renamed,
            Delta::Modified | Delta::Typechange | Delta::Copied => HoshinFileStatus::Modified,
            _ => continue,
        };
        let new_path = delta.new_file().path().map(slash);
        let old_path = delta.old_file().path().map(slash);
        let Some(path) = new_path.clone().or_else(|| old_path.clone()) else {
            continue;
        };
        let touched = |set: &HashSet<String>| {
            set.contains(&path) || old_path.as_ref().is_some_and(|o| set.contains(o))
        };
        let (in_commits, in_folder) = (touched(&committed), touched(&uncommitted));
        let mut file = HoshinDiffFile {
            old_path: old_path.filter(|o| status == HoshinFileStatus::Renamed && *o != path),
            committed: in_commits,
            uncommitted: in_folder,
            path,
            status,
            insertions: 0,
            deletions: 0,
            binary: delta.flags().is_binary(),
            truncated: false,
            hunks: Vec::new(),
        };
        if let Ok(Some(patch)) = Patch::from_diff(&whole, idx) {
            read_patch(&patch, &mut file);
        }
        insertions += file.insertions;
        deletions += file.deletions;
        files.push(file);
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));

    let tasks = view
        .tasks
        .iter()
        .filter_map(|t| {
            let commit = t.commit.as_deref()?;
            let found = repo.revparse_single(commit).ok()?.peel_to_commit().ok()?;
            let tree = found.tree().ok()?;
            let parent = found.parent(0).ok().and_then(|p| p.tree().ok());
            let d = repo
                .diff_tree_to_tree(parent.as_ref(), Some(&tree), None)
                .ok()?;
            let mut files: Vec<String> = d
                .deltas()
                .filter_map(|d| d.new_file().path().or(d.old_file().path()).map(slash))
                .collect();
            files.sort();
            Some(HoshinTaskFiles {
                task: t.id.clone(),
                commit: commit.to_string(),
                files,
            })
        })
        .collect();

    Ok(HoshinDiff {
        branch,
        base_branch,
        base: base.map(|b| b.to_string()),
        files,
        insertions,
        deletions,
        tasks,
    })
}

fn untracked() -> DiffOptions {
    let mut opts = DiffOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .show_untracked_content(true);
    opts
}

fn slash(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// The default branch's name and tip.
fn default_branch(repo: &Repository) -> Option<(String, Oid)> {
    let named = repo
        .find_reference("refs/remotes/origin/HEAD")
        .ok()
        .and_then(|r| r.symbolic_target().ok().flatten().map(str::to_string));
    let candidates = named.into_iter().chain(
        [
            "refs/remotes/origin/main",
            "refs/remotes/origin/master",
            "refs/heads/main",
            "refs/heads/master",
        ]
        .map(str::to_string),
    );
    for name in candidates {
        if let Ok(r) = repo.find_reference(&name) {
            if let Ok(c) = r.peel_to_commit() {
                let short = name
                    .strip_prefix("refs/remotes/")
                    .or_else(|| name.strip_prefix("refs/heads/"))
                    .unwrap_or(&name)
                    .to_string();
                return Some((short, c.id()));
            }
        }
    }
    None
}

fn read_patch(patch: &Patch, file: &mut HoshinDiffFile) {
    if let Ok((_, adds, dels)) = patch.line_stats() {
        file.insertions = adds as u32;
        file.deletions = dels as u32;
    }
    if file.binary {
        return;
    }
    let mut shown = 0usize;
    for h in 0..patch.num_hunks() {
        let Ok((hunk, count)) = patch.hunk(h) else {
            continue;
        };
        let mut lines = Vec::new();
        for l in 0..count {
            if shown >= MAX_LINES_PER_FILE {
                file.truncated = true;
                break;
            }
            let Ok(line) = patch.line_in_hunk(h, l) else {
                continue;
            };
            let kind = match line.origin() {
                ' ' => HoshinLineKind::Context,
                '+' => HoshinLineKind::Added,
                '-' => HoshinLineKind::Removed,
                _ => continue,
            };
            shown += 1;
            lines.push(HoshinDiffLine {
                kind,
                old: line.old_lineno(),
                new: line.new_lineno(),
                text: String::from_utf8_lossy(line.content())
                    .trim_end_matches(['\r', '\n'])
                    .to_string(),
            });
        }
        file.hunks.push(HoshinHunk {
            header: String::from_utf8_lossy(hunk.header())
                .trim_end_matches(['\r', '\n'])
                .to_string(),
            lines,
        });
        if file.truncated {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repo::view::tests::fixture;
    use crate::testutil;

    #[test]
    fn a_branch_shows_committed_and_uncommitted_work_against_main() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        testutil::commit_file(
            &root,
            "intent/demo/greet-by-name/intent.md",
            &std::fs::read_to_string(root.join("intent/demo/greet-by-name/intent.md")).unwrap(),
            "intent",
        );
        testutil::run(&root, &["switch", "-q", "-c", "greet"]).unwrap();
        testutil::commit_file(&root, "src/greet.rs", "fn greet() {}\n", "T1");
        let t1 = testutil::run(&root, &["rev-parse", "--short", "HEAD"]).unwrap();
        // The build log names T1's real commit.
        let log = format!(
            "{{\"at\":\"2026-12-03T10:00:00Z\",\"task\":\"T1\",\"title\":\"Greet\",\"status\":\"done\",\"scenarios\":[],\"commit\":\"{t1}\"}}\n"
        );
        testutil::write(&root, "intent/demo/greet-by-name/build-log.jsonl", &log);
        testutil::write(&root, "src/greet.rs", "fn greet() {}\nfn wave() {}\n");
        testutil::write(&root, "src/new.rs", "new\n");

        let d = diff(&root, "demo", "greet-by-name").unwrap();
        assert_eq!(d.branch.as_deref(), Some("greet"));
        assert_eq!(d.base_branch.as_deref(), Some("main"));
        let greet = d.files.iter().find(|f| f.path == "src/greet.rs").unwrap();
        assert_eq!(greet.status, HoshinFileStatus::Added);
        assert!(greet.committed && greet.uncommitted);
        assert_eq!(greet.insertions, 2);
        assert_eq!(greet.hunks.len(), 1);
        assert_eq!(greet.hunks[0].lines[1].kind, HoshinLineKind::Added);
        assert_eq!(greet.hunks[0].lines[1].new, Some(2));
        assert_eq!(greet.hunks[0].lines[1].text, "fn wave() {}");
        let new = d.files.iter().find(|f| f.path == "src/new.rs").unwrap();
        assert!(!new.committed && new.uncommitted);
        assert!(d.files.iter().all(|f| f.path != "README.md"));
        assert_eq!(d.tasks.len(), 1);
        assert_eq!(d.tasks[0].task, "T1");
        assert_eq!(d.tasks[0].files, ["src/greet.rs"]);
    }

    #[test]
    fn on_the_default_branch_only_uncommitted_work_shows() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let d = diff(&root, "demo", "greet-by-name").unwrap();
        assert_eq!(d.base_branch.as_deref(), Some("main"));
        assert!(d.files.iter().all(|f| !f.committed && f.uncommitted));
        // The fixture's T1 names a commit the repository does not have.
        assert!(d.tasks.is_empty());
    }

    #[test]
    fn a_missing_change_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        assert!(matches!(
            diff(&root, "demo", "missing"),
            Err(DiffError::Open(OpenError::NoChange { .. }))
        ));
    }
}
