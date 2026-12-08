//! A system's knowledge: every file of each repository's context folder, and the system's `policies.md`, read for a
//! screen to browse. [`super::context::list`] says which contexts exist and whether each is out of date; this reads
//! what they say.
//!
//! A context folder holds `overview.md` (the front matter), the section files the hoshin context skill writes
//! (`rules.md`, `capabilities.md`, `data-and-concepts.md`, `integrations.md`, `constraints-and-gaps.md`,
//! `workflows.md`), any other Markdown the engineer added, and a `screenshots/` folder. The older single-file layout
//! is one file. The files come in the order the skill writes them, then any others by name.

use super::context::{self, HoshinContext};
use super::view::{root_of, HoshinDocument, OpenError};
use super::{is_folder_name, CONTEXT_DIR, INTENT_DIR};
use crate::git::Repo;
use serde::Serialize;
use std::path::Path;

/// The system-level file every change's design reads first.
pub const POLICIES_FILE: &str = "policies.md";

/// The section files of a context folder, in the order the hoshin context skill writes them.
const SECTIONS: [&str; 7] = [
    "overview.md",
    "rules.md",
    "capabilities.md",
    "data-and-concepts.md",
    "integrations.md",
    "constraints-and-gaps.md",
    "workflows.md",
];

/// What a file of a context folder holds.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinKnowledgeKind {
    /// Markdown, with its body read.
    Markdown,
    /// A picture (`png`, `jpg`, `jpeg`, `gif`, `svg`, `webp`); listed, not read.
    Image,
    /// Anything else; listed, not read.
    Other,
}

/// One file of a context folder.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinKnowledgeFile {
    /// The file from its context folder, with `/`: `rules.md`, `screenshots/home.png`.
    pub name: String,
    /// The file from the repository root, with `/`.
    pub path: String,
    /// The first `# ` heading of a Markdown file, else its name without the extension.
    pub title: String,
    pub kind: HoshinKnowledgeKind,
    /// The body after the front matter, for Markdown only.
    pub markdown: Option<String>,
}

/// One repository's context: what [`context::list`] says about it, and its files.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinKnowledgeFolder {
    pub context: HoshinContext,
    pub files: Vec<HoshinKnowledgeFile>,
}

/// A system's knowledge.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinKnowledge {
    pub system: String,
    /// `intent/<system>/policies.md`, when there is one.
    pub policies: Option<HoshinDocument>,
    /// Each repository's context, by repository.
    pub repositories: Vec<HoshinKnowledgeFolder>,
}

/// The knowledge of every system under `intent/` in the repository `folder` is in, by system.
pub fn knowledge(folder: &Path) -> Result<Vec<HoshinKnowledge>, OpenError> {
    let root = root_of(folder)?;
    let git = Repo::open(&root).ok();
    Ok(super::view::folders(&root.join(INTENT_DIR))
        .into_iter()
        .map(|system| system_knowledge(&root, git.as_ref(), &system))
        .collect())
}

/// The knowledge of one system of the repository at `root`.
pub fn system(folder: &Path, system: &str) -> Result<HoshinKnowledge, OpenError> {
    if !is_folder_name(system) {
        return Err(OpenError::BadName(system.to_string()));
    }
    let root = root_of(folder)?;
    let git = Repo::open(&root).ok();
    Ok(system_knowledge(&root, git.as_ref(), system))
}

fn system_knowledge(root: &Path, git: Option<&Repo>, system: &str) -> HoshinKnowledge {
    let system_dir = root.join(INTENT_DIR).join(system);
    let policies = std::fs::read_to_string(system_dir.join(POLICIES_FILE))
        .ok()
        .map(|text| HoshinDocument {
            path: format!("{INTENT_DIR}/{system}/{POLICIES_FILE}"),
            markdown: crate::frontmatter::body(&text).to_string(),
        });
    let context_dir = system_dir.join(CONTEXT_DIR);
    let repositories = context::list(root, git, system)
        .into_iter()
        .map(|context| {
            let folder = context_dir.join(&context.repository);
            let files = if folder.is_dir() {
                folder_files(
                    &folder,
                    &format!("{INTENT_DIR}/{system}/{CONTEXT_DIR}/{}", context.repository),
                )
            } else {
                // The single-file layout: the context is its one file.
                let name = format!("{}.md", context.repository);
                file(&context_dir.join(&name), name, &context.path)
                    .into_iter()
                    .collect()
            };
            HoshinKnowledgeFolder { context, files }
        })
        .collect();
    HoshinKnowledge {
        system: system.to_string(),
        policies,
        repositories,
    }
}

/// Every file under a context folder, one level of subfolders deep, in the skill's order then by name.
fn folder_files(dir: &Path, rel: &str) -> Vec<HoshinKnowledgeFile> {
    let mut names: Vec<String> = Vec::new();
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_file() {
            names.push(name);
        } else if kind.is_dir() {
            for inner in std::fs::read_dir(entry.path())
                .into_iter()
                .flatten()
                .flatten()
            {
                let Ok(inner_name) = inner.file_name().into_string() else {
                    continue;
                };
                if !inner_name.starts_with('.') && inner.file_type().is_ok_and(|t| t.is_file()) {
                    names.push(format!("{name}/{inner_name}"));
                }
            }
        }
    }
    let rank = |n: &str| {
        SECTIONS
            .iter()
            .position(|s| *s == n)
            .unwrap_or(if n.contains('/') {
                SECTIONS.len() + 1
            } else {
                SECTIONS.len()
            })
    };
    names.sort_by(|a, b| rank(a).cmp(&rank(b)).then_with(|| a.cmp(b)));
    names
        .into_iter()
        .filter_map(|name| {
            let path = format!("{rel}/{name}");
            file(&dir.join(&name), name, &path)
        })
        .collect()
}

fn file(on_disk: &Path, name: String, path: &str) -> Option<HoshinKnowledgeFile> {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase());
    let kind = match ext.as_deref() {
        Some("md") => HoshinKnowledgeKind::Markdown,
        Some("png" | "jpg" | "jpeg" | "gif" | "svg" | "webp") => HoshinKnowledgeKind::Image,
        _ => HoshinKnowledgeKind::Other,
    };
    let base = name.rsplit('/').next().unwrap_or(&name);
    let stem = base.rsplit_once('.').map_or(base, |(s, _)| s).to_string();
    let markdown = match kind {
        HoshinKnowledgeKind::Markdown => {
            Some(crate::frontmatter::body(&std::fs::read_to_string(on_disk).ok()?).to_string())
        }
        _ => None,
    };
    let title = markdown
        .as_deref()
        .and_then(|m| {
            m.lines()
                .find_map(|l| l.strip_prefix("# ").map(|t| t.trim().to_string()))
        })
        .filter(|t| !t.is_empty())
        .unwrap_or(stem);
    Some(HoshinKnowledgeFile {
        path: path.to_string(),
        name,
        title,
        kind,
        markdown,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil;

    #[test]
    fn a_context_folder_reads_every_file_in_the_skills_order() {
        let dir = tempfile::tempdir().unwrap();
        let root = testutil::repo(dir.path(), "shop");
        let ctx = "intent/demo/context/shop";
        testutil::write(
            &root,
            &format!("{ctx}/overview.md"),
            "---\nsystem: demo\nrepository: shop\ndate: 2026-12-01\n---\n# Context: shop\nSells things.\n",
        );
        testutil::write(&root, &format!("{ctx}/workflows.md"), "# Workflows\n");
        testutil::write(&root, &format!("{ctx}/rules.md"), "# Rules\n- C1 ...\n");
        testutil::write(&root, &format!("{ctx}/notes.md"), "no heading\n");
        testutil::write(&root, &format!("{ctx}/screenshots/home.png"), "png");
        testutil::write(&root, &format!("{ctx}/.hidden.md"), "#");
        testutil::write(
            &root,
            "intent/demo/policies.md",
            "---\nsystem: demo\n---\n# Policies\n| Area | Owner |\n",
        );
        testutil::write(
            &root,
            "intent/demo/context/legacy.md",
            "---\nrepository: legacy\n---\n# Legacy\n",
        );

        let all = knowledge(&root.join("intent")).unwrap();
        assert_eq!(all.len(), 1);
        let k = all.into_iter().next().unwrap();
        assert_eq!(k.system, "demo");
        let policies = k.policies.unwrap();
        assert_eq!(policies.path, "intent/demo/policies.md");
        assert!(policies.markdown.starts_with("# Policies"));

        let names: Vec<_> = k
            .repositories
            .iter()
            .map(|r| r.context.repository.as_str())
            .collect();
        assert_eq!(names, ["legacy", "shop"]);
        let legacy = &k.repositories[0];
        assert_eq!(legacy.files.len(), 1);
        assert_eq!(legacy.files[0].path, "intent/demo/context/legacy.md");
        assert_eq!(legacy.files[0].title, "Legacy");

        let shop = &k.repositories[1];
        let files: Vec<_> = shop.files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(
            files,
            [
                "overview.md",
                "rules.md",
                "workflows.md",
                "notes.md",
                "screenshots/home.png"
            ]
        );
        assert_eq!(shop.files[0].title, "Context: shop");
        assert!(!shop.files[0]
            .markdown
            .as_deref()
            .unwrap()
            .contains("system:"));
        assert_eq!(shop.files[3].title, "notes");
        assert_eq!(shop.files[4].kind, HoshinKnowledgeKind::Image);
        assert_eq!(
            shop.files[4].path,
            "intent/demo/context/shop/screenshots/home.png"
        );
        assert!(shop.files[4].markdown.is_none());
    }

    #[test]
    fn a_system_without_context_has_no_repositories_and_bad_names_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = testutil::repo(dir.path(), "plain");
        assert!(knowledge(&root).unwrap().is_empty());
        let k = system(&root, "demo").unwrap();
        assert!(k.repositories.is_empty() && k.policies.is_none());
        assert!(matches!(system(&root, ".."), Err(OpenError::BadName(_))));
    }
}
