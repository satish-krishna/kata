//! A system's repository contexts, and whether each is out of date. Since hoshin 3.0 a repository's context is a
//! folder, `intent/<system>/context/<repository>/`, whose `overview.md` carries the front matter; a context file of the
//! older single-file layout, `intent/<system>/context/<repository>.md`, is still listed, and the plugin's context check
//! reports it.
//!
//! A context file is out of date when the repository has commits since its `source_commit` that touch anything
//! outside `intent/`: `git rev-list --count <source_commit>..HEAD -- . ":(exclude)intent"`, counted here with
//! libgit2 ([`crate::git::Repo::count_since`]).

use super::{CONTEXT_DIR, INTENT_DIR};
use crate::frontmatter;
use crate::git::Repo;
use serde::Serialize;
use std::path::Path;

/// Whether a context file still describes the repository.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinFreshness {
    /// No commit since its `source_commit` changed the repository outside `intent/`.
    Fresh,
    /// That many commits did.
    Stale { commits: u32 },
    /// It could not be told: no `source_commit`, or a commit the repository does not have.
    Unknown { reason: String },
}

/// One repository's context.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinContext {
    /// The repository: the context folder's name, or the file's name without `.md`.
    pub repository: String,
    /// The file holding its front matter (a folder's `overview.md`), from the repository root, with `/`.
    pub path: String,
    pub source_commit: Option<String>,
    pub date: Option<String>,
    pub freshness: HoshinFreshness,
}

/// The contexts of `system`, sorted by repository. A system without a `context` folder has none.
pub fn list(root: &Path, repo: Option<&Repo>, system: &str) -> Vec<HoshinContext> {
    let dir = root.join(INTENT_DIR).join(system).join(CONTEXT_DIR);
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };
    // (repository, its file from the context folder)
    let mut found: Vec<(String, String)> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let kind = e.file_type().ok()?;
            if kind.is_dir() && e.path().join(OVERVIEW).is_file() {
                Some((name.clone(), format!("{name}/{OVERVIEW}")))
            } else if kind.is_file() && name.ends_with(".md") {
                Some((name.trim_end_matches(".md").to_string(), name))
            } else {
                None
            }
        })
        .collect();
    found.sort();
    found
        .into_iter()
        .map(|(repository, file)| {
            let text = std::fs::read_to_string(dir.join(&file)).unwrap_or_default();
            let source_commit =
                frontmatter::field(&text, "source_commit").filter(|v| !v.is_empty());
            HoshinContext {
                repository,
                path: format!("{INTENT_DIR}/{system}/{CONTEXT_DIR}/{file}"),
                freshness: freshness(repo, source_commit.as_deref()),
                date: frontmatter::field(&text, "date").filter(|v| !v.is_empty()),
                source_commit,
            }
        })
        .collect()
}

/// The file of a context folder that carries its front matter.
const OVERVIEW: &str = "overview.md";

fn freshness(repo: Option<&Repo>, source_commit: Option<&str>) -> HoshinFreshness {
    let Some(commit) = source_commit else {
        return HoshinFreshness::Unknown {
            reason: "the file names no source_commit".into(),
        };
    };
    let Some(repo) = repo else {
        return HoshinFreshness::Unknown {
            reason: "the folder is not a git repository".into(),
        };
    };
    match repo.count_since(commit, &["."], &[INTENT_DIR]) {
        Ok(0) => HoshinFreshness::Fresh,
        Ok(commits) => HoshinFreshness::Stale { commits },
        Err(_) => HoshinFreshness::Unknown {
            reason: format!("the repository has no commit {commit}"),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil;

    fn context(commit: &str) -> String {
        format!("---\nsystem: demo\nrepository: greeter\nsource_commit: {commit}\ndate: 2026-12-06\n---\n# Context: greeter\n")
    }

    #[test]
    fn a_context_file_is_fresh_until_code_outside_intent_changes() {
        let dir = tempfile::tempdir().unwrap();
        let root = testutil::repo(dir.path(), "greeter");
        let head = testutil::run(&root, &["rev-parse", "HEAD"]).unwrap();
        testutil::commit_file(
            &root,
            "intent/demo/context/greeter.md",
            &context(&head),
            "context",
        );
        testutil::commit_file(
            &root,
            "intent/demo/x/intent.md",
            "---\nstatus: draft\n---\n",
            "intent",
        );
        let repo = Repo::open(&root).unwrap();

        let listed = list(&root, Some(&repo), "demo");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].repository, "greeter");
        assert_eq!(listed[0].path, "intent/demo/context/greeter.md");
        assert_eq!(listed[0].date.as_deref(), Some("2026-12-06"));
        assert_eq!(listed[0].freshness, HoshinFreshness::Fresh);

        testutil::commit_file(&root, "src/a.js", "1", "code");
        testutil::commit_file(&root, "src/b.js", "2", "code");
        let want = testutil::run(
            &root,
            &[
                "rev-list",
                "--count",
                &format!("{head}..HEAD"),
                "--",
                ".",
                ":(exclude)intent",
            ],
        )
        .unwrap();
        assert_eq!(want, "2");
        let repo = Repo::open(&root).unwrap();
        assert_eq!(
            list(&root, Some(&repo), "demo")[0].freshness,
            HoshinFreshness::Stale { commits: 2 }
        );
    }

    #[test]
    fn a_missing_or_unknown_commit_cannot_be_told() {
        let dir = tempfile::tempdir().unwrap();
        let root = testutil::repo(dir.path(), "greeter");
        testutil::write(
            &root,
            "intent/demo/context/a.md",
            "---\nsystem: demo\n---\n",
        );
        testutil::write(
            &root,
            "intent/demo/context/b.md",
            &context("0123456789abcdef0123456789abcdef01234567"),
        );
        testutil::write(&root, "intent/demo/context/notes.txt", "not a context file");
        let repo = Repo::open(&root).unwrap();
        let listed = list(&root, Some(&repo), "demo");
        assert_eq!(listed.len(), 2);
        assert!(matches!(
            listed[0].freshness,
            HoshinFreshness::Unknown { .. }
        ));
        assert!(
            matches!(&listed[1].freshness, HoshinFreshness::Unknown { reason } if reason.contains("no commit"))
        );
    }

    #[test]
    fn a_context_folder_is_read_from_its_overview() {
        let dir = tempfile::tempdir().unwrap();
        let root = testutil::repo(dir.path(), "greeter");
        let head = testutil::run(&root, &["rev-parse", "HEAD"]).unwrap();
        testutil::commit_file(
            &root,
            "intent/demo/context/greeter/overview.md",
            &context(&head),
            "context",
        );
        testutil::write(
            &root,
            "intent/demo/context/greeter/rules.md",
            "# Rules: greeter\n",
        );
        testutil::write(&root, "intent/demo/context/notes/readme.txt", "no overview");
        let repo = Repo::open(&root).unwrap();

        let listed = list(&root, Some(&repo), "demo");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].repository, "greeter");
        assert_eq!(listed[0].path, "intent/demo/context/greeter/overview.md");
        assert_eq!(listed[0].date.as_deref(), Some("2026-12-06"));
        assert_eq!(listed[0].freshness, HoshinFreshness::Fresh);
    }

    #[test]
    fn a_system_without_context_has_none() {
        let dir = tempfile::tempdir().unwrap();
        assert!(list(dir.path(), None, "demo").is_empty());
    }
}
