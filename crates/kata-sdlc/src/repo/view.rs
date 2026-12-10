//! What the screens read: a repository's systems, context files and changes, and one change in full.

use super::build_log::{HoshinBuildLog, HoshinTask, HoshinTaskStatus};
use super::context::{self, HoshinContext};
use super::docs::{HoshinIntent, HoshinPlan, HoshinSpec};
use super::review::HoshinReview;
use super::stage::{Facts, HoshinAction, HoshinOffer, HoshinStage, HoshinStep};
use super::{is_folder_name, CONTEXT_DIR, INTENT_DIR};
use crate::git::Repo;
use serde::Serialize;
use std::path::{Path, PathBuf};

pub const INTENT_FILE: &str = "intent.md";
pub const SPEC_FILE: &str = "spec.md";
pub const PLAN_FILE: &str = "plan.md";
pub const BUILD_LOG_FILE: &str = "build-log.jsonl";
pub const REVIEW_FILE: &str = "review.md";

/// Why a folder cannot be opened, or a change cannot be read.
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum OpenError {
    #[error("{0} is not inside a git repository")]
    NotARepository(String),
    #[error("the repository at {0} has no working tree")]
    Bare(String),
    #[error("{0:?} is not a system or change name")]
    BadName(String),
    #[error("there is no change {system}/{change}")]
    NoChange { system: String, change: String },
}

/// The repository a folder belongs to: its root, the branch checked out, and its systems.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinRepoView {
    pub root: PathBuf,
    /// The checked-out branch; `None` on a detached `HEAD` or before the first commit.
    pub branch: Option<String>,
    /// The systems under `intent/`, by name. Empty when the repository has no `intent/` folder yet.
    pub systems: Vec<HoshinSystemView>,
}

/// One system: its context files and its changes.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinSystemView {
    pub name: String,
    pub contexts: Vec<HoshinContext>,
    /// Newest first: by the intent's date, then by name.
    pub changes: Vec<HoshinChangeRow>,
}

/// A change as a list shows it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinChangeRow {
    pub system: String,
    /// The change folder's name.
    pub change: String,
    /// The intent's title, else the folder's name.
    pub title: String,
    pub author: Option<String>,
    pub date: Option<String>,
    pub scope: Option<String>,
    pub stage: HoshinStage,
    pub tasks: HoshinTaskCounts,
    /// Findings still open in the review; 0 without one.
    pub open_findings: u32,
    /// The run-spec name every run of this change starts with, so a host can tell its runs from others.
    pub run_prefix: String,
    /// Reviewed with no finding left open: a list may hide it.
    pub completed: bool,
    /// The build has not started, so the change can be deleted (`kata changes delete`) without losing built work.
    pub deletable: bool,
}

/// How many of a change's tasks stand where.
#[derive(Serialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinTaskCounts {
    pub total: u32,
    pub done: u32,
    pub blocked: u32,
}

/// One document of a change: its path from the root and its body (the text after the front matter), for the
/// screen to render. The front matter's fields reach the screen through the change's other fields.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinDocument {
    pub path: String,
    pub markdown: String,
}

/// One change in full.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinChangeView {
    pub row: HoshinChangeRow,
    /// The change folder from the repository root, with `/`: `intent/<system>/<change>`.
    pub folder: String,
    pub intent: HoshinIntent,
    pub intent_document: HoshinDocument,
    pub spec: Option<HoshinSpec>,
    pub spec_document: Option<HoshinDocument>,
    pub plan: Option<HoshinPlan>,
    pub plan_document: Option<HoshinDocument>,
    /// The build log's tasks, in the order they were first logged.
    pub tasks: Vec<HoshinTask>,
    /// The spec's scenarios no task names yet.
    pub unplanned: Vec<String>,
    /// Lines of the build log that could not be read.
    pub unread_log_lines: Vec<String>,
    pub review: Option<HoshinReview>,
    pub review_document: Option<HoshinDocument>,
    /// What the engineer can do next, the main action first.
    pub actions: Vec<HoshinAction>,
    /// The same actions as a screen offers them, in the same order.
    pub offers: Vec<HoshinOffer>,
    /// The pipeline (intent, spec, plan, build, review) and where the change stands in it.
    pub steps: Vec<HoshinStep>,
    /// The run-spec name every run of this change starts with, so a host can tell its runs from others.
    pub run_prefix: String,
}

/// The root of the git repository `folder` is in, its working tree.
pub fn root_of(folder: &Path) -> Result<PathBuf, OpenError> {
    let shown = || folder.display().to_string();
    let repo =
        git2::Repository::discover(folder).map_err(|_| OpenError::NotARepository(shown()))?;
    repo.workdir()
        .map(|w| dunce(w.to_path_buf()))
        .ok_or_else(|| OpenError::Bare(shown()))
}

/// A working tree path without the trailing separator libgit2 gives it.
fn dunce(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy();
    let trimmed = text.trim_end_matches(['/', '\\']);
    if trimmed.is_empty() || trimmed.len() == text.len() {
        path
    } else {
        PathBuf::from(trimmed.to_string())
    }
}

/// Folder names directly under `dir`, sorted, without hidden ones.
pub(crate) fn folders(dir: &Path) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| is_folder_name(n))
        .collect();
    names.sort();
    names
}

/// Opens the repository `folder` is in and reads every system under its `intent/`.
pub fn repo(folder: &Path) -> Result<HoshinRepoView, OpenError> {
    let root = root_of(folder)?;
    let git = Repo::open(&root).ok();
    let branch = git.as_ref().and_then(|g| g.current_branch());
    let intent = root.join(INTENT_DIR);
    let systems = folders(&intent)
        .into_iter()
        .map(|name| {
            let mut changes: Vec<HoshinChangeRow> = folders(&intent.join(&name))
                .into_iter()
                .filter(|c| c != CONTEXT_DIR)
                .filter_map(|c| read_change(&root, &name, &c).map(|v| v.row))
                .collect();
            changes.sort_by(|a, b| b.date.cmp(&a.date).then_with(|| b.change.cmp(&a.change)));
            HoshinSystemView {
                contexts: context::list(&root, git.as_ref(), &name),
                name,
                changes,
            }
        })
        .collect();
    Ok(HoshinRepoView {
        root,
        branch,
        systems,
    })
}

/// One change of the repository at `root` (a root [`repo`] returned).
pub fn change(root: &Path, system: &str, change: &str) -> Result<HoshinChangeView, OpenError> {
    if !is_folder_name(system) {
        return Err(OpenError::BadName(system.to_string()));
    }
    if !is_folder_name(change) || change == CONTEXT_DIR {
        return Err(OpenError::BadName(change.to_string()));
    }
    read_change(root, system, change).ok_or_else(|| OpenError::NoChange {
        system: system.into(),
        change: change.into(),
    })
}

fn read_change(root: &Path, system: &str, change: &str) -> Option<HoshinChangeView> {
    let folder = format!("{INTENT_DIR}/{system}/{change}");
    let dir = root.join(INTENT_DIR).join(system).join(change);
    let read = |file: &str| std::fs::read_to_string(dir.join(file)).ok();
    let document = |file: &str, text: String| HoshinDocument {
        path: format!("{folder}/{file}"),
        markdown: crate::frontmatter::body(&text).to_string(),
    };

    let intent_text = read(INTENT_FILE)?;
    let intent = HoshinIntent::read(&intent_text);
    let spec_text = read(SPEC_FILE);
    let spec = spec_text.as_deref().map(HoshinSpec::read);
    let plan_text = read(PLAN_FILE);
    let plan = plan_text.as_deref().map(HoshinPlan::read);
    let log = read(BUILD_LOG_FILE)
        .map(|t| HoshinBuildLog::read(&t))
        .unwrap_or_default();
    let review_text = read(REVIEW_FILE);
    let review = review_text.as_deref().map(HoshinReview::read);

    let stage = HoshinStage::of(&Facts {
        intent: intent.status,
        spec: spec.as_ref().map(|s| s.status),
        plan: plan.as_ref().map(|p| p.status),
        log: &log,
        review: review.as_ref(),
    });
    let row = HoshinChangeRow {
        system: system.into(),
        change: change.into(),
        title: intent.title.clone().unwrap_or_else(|| change.to_string()),
        author: intent.author.clone(),
        date: intent.date.clone(),
        scope: intent.scope.clone(),
        stage,
        tasks: HoshinTaskCounts {
            total: log.tasks.len() as u32,
            done: log.count(HoshinTaskStatus::Done),
            blocked: log.count(HoshinTaskStatus::Blocked),
        },
        open_findings: review.as_ref().map_or(0, |r| r.open),
        run_prefix: super::runspec::run_prefix(system, change),
        completed: stage.completed(review.as_ref().map_or(0, |r| r.open)),
        // No task logged: the folder holds documents only, whatever their statuses say.
        deletable: log.tasks.is_empty(),
    };
    let unplanned = spec
        .as_ref()
        .filter(|_| !log.tasks.is_empty())
        .map(|s| log.unplanned(&s.scenario_ids()))
        .unwrap_or_default();
    Some(HoshinChangeView {
        offers: stage
            .actions()
            .into_iter()
            .map(HoshinAction::offer)
            .collect(),
        actions: stage.actions(),
        steps: stage.steps(),
        run_prefix: super::runspec::run_prefix(system, change),
        intent_document: document(INTENT_FILE, intent_text),
        intent,
        spec_document: spec_text.map(|t| document(SPEC_FILE, t)),
        spec,
        plan_document: plan_text.map(|t| document(PLAN_FILE, t)),
        plan,
        tasks: log.tasks,
        unplanned,
        unread_log_lines: log.unread,
        review_document: review_text.map(|t| document(REVIEW_FILE, t)),
        review,
        folder,
        row,
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::repo::docs::tests::{INTENT, PLAN, SPEC};
    use crate::testutil;

    const LOG: &str = r#"{"at":"2026-12-03T10:00:00Z","task":"T1","title":"Greet by name","status":"planned","scenarios":["R1.1","R1.2"]}
{"at":"2026-12-03T10:00:01Z","task":"T2","title":"Wire the page","status":"planned","scenarios":[]}
{"at":"2026-12-03T10:05:00Z","task":"T1","status":"done","scenarios":[],"commit":"3f9c2ab"}
"#;

    /// A repository with system `demo`: a context file and the changes `greet-by-name` (spec and plan accepted, one
    /// of two tasks done) and `older` (an intent draft from an earlier date).
    pub fn fixture(dir: &Path) -> PathBuf {
        let root = testutil::repo(dir, "greeter");
        testutil::write(&root, "intent/demo/greet-by-name/intent.md", INTENT);
        testutil::write(&root, "intent/demo/greet-by-name/spec.md", SPEC);
        testutil::write(
            &root,
            "intent/demo/greet-by-name/plan.md",
            &PLAN.replace("status: draft", "status: accepted"),
        );
        testutil::write(&root, "intent/demo/greet-by-name/build-log.jsonl", LOG);
        testutil::write(
            &root,
            "intent/demo/older/intent.md",
            "---\ntitle: Older\ndate: 2026-11-01\nstatus: draft\n---\n",
        );
        testutil::write(&root, "intent/demo/not-a-change/notes.md", "no intent here");
        testutil::write(
            &root,
            "intent/demo/context/greeter.md",
            "---\nsystem: demo\nrepository: greeter\ndate: 2026-12-01\n---\n",
        );
        root
    }

    #[test]
    fn a_folder_inside_the_repository_opens_the_repository() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let view = repo(&root.join("intent").join("demo")).unwrap();
        assert_eq!(
            std::fs::canonicalize(&view.root).unwrap(),
            std::fs::canonicalize(&root).unwrap()
        );
        assert_eq!(view.branch.as_deref(), Some("main"));
        assert_eq!(view.systems.len(), 1);
        let demo = &view.systems[0];
        assert_eq!(demo.name, "demo");
        assert_eq!(demo.contexts.len(), 1);
        let names: Vec<_> = demo.changes.iter().map(|c| c.change.as_str()).collect();
        assert_eq!(names, ["greet-by-name", "older"]);
        let row = &demo.changes[0];
        assert_eq!(row.title, "Greet visitors by name");
        assert_eq!(row.stage, HoshinStage::Building);
        assert_eq!(
            row.tasks,
            HoshinTaskCounts {
                total: 2,
                done: 1,
                blocked: 0
            }
        );
        assert!(
            !row.deletable,
            "a change with logged tasks keeps its folder"
        );
        assert!(!row.completed);
        assert_eq!(demo.changes[1].stage, HoshinStage::IntentDraft);
        assert!(demo.changes[1].deletable);
    }

    #[test]
    fn a_repository_without_intent_has_no_systems() {
        let dir = tempfile::tempdir().unwrap();
        let root = testutil::repo(dir.path(), "plain");
        assert!(repo(&root).unwrap().systems.is_empty());
    }

    #[test]
    fn a_folder_outside_git_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(
            repo(dir.path()),
            Err(OpenError::NotARepository(_))
        ));
    }

    #[test]
    fn one_change_reads_in_full() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let view = change(&root, "demo", "greet-by-name").unwrap();
        assert_eq!(view.folder, "intent/demo/greet-by-name");
        assert_eq!(
            view.intent_document.path,
            "intent/demo/greet-by-name/intent.md"
        );
        assert!(view
            .intent_document
            .markdown
            .contains("# Intent: Greet visitors by name"));
        for doc in [
            Some(&view.intent_document),
            view.spec_document.as_ref(),
            view.plan_document.as_ref(),
        ] {
            let doc = doc.unwrap();
            assert!(!doc.markdown.contains("status:"), "{}", doc.path);
        }
        assert_eq!(
            view.spec.as_ref().unwrap().scenario_ids(),
            ["R1.1", "R1.2", "R2.1"]
        );
        assert_eq!(view.tasks.len(), 2);
        assert_eq!(view.unplanned, ["R2.1"]);
        assert!(view.review.is_none());
        assert_eq!(view.actions, [HoshinAction::Build]);
    }

    #[test]
    fn names_that_leave_intent_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        assert!(matches!(
            change(&root, "..", "x"),
            Err(OpenError::BadName(_))
        ));
        assert!(matches!(
            change(&root, "demo", "../demo"),
            Err(OpenError::BadName(_))
        ));
        assert!(matches!(
            change(&root, "demo", "context"),
            Err(OpenError::BadName(_))
        ));
        assert!(matches!(
            change(&root, "demo", "missing"),
            Err(OpenError::NoChange { .. })
        ));
        assert!(matches!(
            change(&root, "demo", "not-a-change"),
            Err(OpenError::NoChange { .. })
        ));
    }
}
