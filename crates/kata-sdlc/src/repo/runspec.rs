//! The run-spec of a run of a hoshin skill in a repository: the context, a new change's intent, or an action a
//! change offers. Every run works in the repository's root with the hoshin plugin required, is never bare, and
//! runs under `mode = "auto"` with Kata's `ask_user` for every question the skill asks the engineer.
//!
//! The plan skill writes `plan.md`, which the engineer accepts like the intent and the spec; the build builds from
//! the accepted plan, a subagent per task. A plan run may not edit the change's intent or spec, a build may not edit
//! its plan either, and a build's push and pull request each pause on the operator.

use super::stage::{HoshinAction, HoshinNote};
use super::view::{self, OpenError, INTENT_FILE, PLAN_FILE, SPEC_FILE};
use super::{is_folder_name, INTENT_DIR};
use crate::permissions::{rule_path, slashes};
use kata_core::spec::{
    Auth, Given, Interactive, Leash, PermissionMode, Permissions, PluginConfig, UnmatchedPolicy,
};
use kata_core::RunSpec;
use serde::Deserialize;
use std::collections::BTreeMap;
use std::path::Path;

const HOSHIN: &str = "hoshin";

/// How long a build may run, and any other run.
pub const BUILD_TIMEOUT_SECS: u64 = 4 * 60 * 60;
pub const RUN_TIMEOUT_SECS: u64 = 60 * 60;
/// How long a question or a plan may wait for the operator.
pub const ANSWER_TIMEOUT_SECS: u64 = 60 * 60;

/// A run a host asks for.
#[derive(Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinRunRequest {
    /// Build or refresh the system's context files.
    Context { system: String },
    /// Write the intent of a new change from the engineer's description.
    NewChange { system: String, description: String },
    /// A run the change offers where it stands.
    Change {
        system: String,
        change: String,
        action: HoshinAction,
        /// The engineer's note: feedback for a revision, or instructions for a build or a review.
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional))]
        note: Option<String>,
    },
}

/// Why a run-spec was refused.
#[derive(Debug, thiserror::Error)]
pub enum RunSpecError {
    #[error(transparent)]
    Open(#[from] OpenError),
    #[error("{action:?} is not a run")]
    NotARun { action: HoshinAction },
    #[error("the change does not offer {action:?} where it stands now")]
    NotOffered { action: HoshinAction },
    #[error("{action:?} needs the engineer's feedback")]
    NoteRequired { action: HoshinAction },
    #[error("a new change needs a description")]
    NoDescription,
}

/// The run-spec name of every run of `change`, before the action's word: `hoshin/<system>/<change>/`.
pub fn run_prefix(system: &str, change: &str) -> String {
    format!("{HOSHIN}/{system}/{change}/")
}

fn word(action: HoshinAction) -> &'static str {
    match action {
        HoshinAction::AcceptIntent => "accept-intent",
        HoshinAction::RejectIntent => "reject-intent",
        HoshinAction::ReviseIntent => "intent",
        HoshinAction::WriteSpec | HoshinAction::ReviseSpec => "spec",
        HoshinAction::AcceptSpec => "accept-spec",
        HoshinAction::RejectSpec => "reject-spec",
        HoshinAction::WritePlan | HoshinAction::RevisePlan => "plan",
        HoshinAction::AcceptPlan => "accept-plan",
        HoshinAction::RejectPlan => "reject-plan",
        HoshinAction::Build => "build",
        HoshinAction::Review => "review",
        HoshinAction::Done => "done",
    }
}

fn with_note(mut task: String, heading: &str, note: Option<&str>) -> String {
    if let Some(note) = note.map(str::trim).filter(|n| !n.is_empty()) {
        task.push_str(&format!("\n\n{heading}\n{note}"));
    }
    task
}

/// What a run's rules depend on: the change folder and the documents in it the run may not edit, whether the run
/// builds, and whether it may push and open a pull request.
#[derive(Default)]
struct Place {
    folder: Option<std::path::PathBuf>,
    guarded: &'static [&'static str],
    build: bool,
    publishes: bool,
}

/// The run-spec for `request` in the repository at `root` (a root [`view::repo`] returned).
pub fn spec(root: &Path, request: &HoshinRunRequest) -> Result<RunSpec, RunSpecError> {
    let workdir = slashes(root);
    let (name, task, place) = match request {
        HoshinRunRequest::Context { system } => {
            let system = system.trim();
            if !is_folder_name(system) {
                return Err(OpenError::BadName(system.to_string()).into());
            }
            (
                format!("{HOSHIN}/{system}/context"),
                format!(
                    "Use the hoshin context skill (/hoshin:context) for system {system}: build or refresh the context folder of this repository under {INTENT_DIR}/{system}/context/."
                ),
                Place::default(),
            )
        }
        HoshinRunRequest::NewChange {
            system,
            description,
        } => {
            if !is_folder_name(system) {
                return Err(OpenError::BadName(system.clone()).into());
            }
            let description = description.trim();
            if description.is_empty() {
                return Err(RunSpecError::NoDescription);
            }
            (
                format!("{HOSHIN}/{system}/new-change"),
                format!(
                    "Use the hoshin intent skill (/hoshin:intent) to write the intent of a new change in system {system}, interviewing the engineer as the product owner. The engineer describes it so:\n{description}"
                ),
                Place::default(),
            )
        }
        HoshinRunRequest::Change {
            system,
            change,
            action,
            note,
        } => {
            let action = *action;
            if !action.is_run() {
                return Err(RunSpecError::NotARun { action });
            }
            let current = view::change(root, system, change)?;
            if !current.actions.contains(&action) {
                return Err(RunSpecError::NotOffered { action });
            }
            let folder = &current.folder;
            let note = note.as_deref();
            if action.note() == HoshinNote::Required && note.is_none_or(|n| n.trim().is_empty()) {
                return Err(RunSpecError::NoteRequired { action });
            }
            let task = match action {
                HoshinAction::ReviseIntent => with_note(
                    format!("Use the hoshin intent skill (/hoshin:intent) to revise the intent of change {change} in system {system}, {folder}/{INTENT_FILE}."),
                    "The engineer's feedback on it:",
                    note,
                ),
                HoshinAction::WriteSpec => with_note(
                    format!("Use the hoshin spec skill (/hoshin:spec) to write the spec of change {change} in system {system}, {folder}/{SPEC_FILE}, from its accepted intent."),
                    "Instructions from the engineer:",
                    note,
                ),
                HoshinAction::ReviseSpec => with_note(
                    format!("Use the hoshin spec skill (/hoshin:spec) to revise the spec of change {change} in system {system}, {folder}/{SPEC_FILE}."),
                    "The engineer's feedback on it:",
                    note,
                ),
                HoshinAction::WritePlan => with_note(
                    format!("Use the hoshin plan skill (/hoshin:plan) to write the plan of change {change} in system {system}, {folder}/{PLAN_FILE}, from its accepted spec."),
                    "Instructions from the engineer:",
                    note,
                ),
                HoshinAction::RevisePlan => with_note(
                    format!("Use the hoshin plan skill (/hoshin:plan) to revise the plan of change {change} in system {system}, {folder}/{PLAN_FILE}."),
                    "The engineer's feedback on it:",
                    note,
                ),
                HoshinAction::Build => with_note(
                    format!(
                        "Use the hoshin build skill (/hoshin:build) to build change {change} in system {system} from its accepted plan, {folder}/{PLAN_FILE}. \
                         If the build log already has tasks, continue from where they stand."
                    ),
                    "Instructions from the engineer for this run:",
                    note,
                ),
                HoshinAction::Review => with_note(
                    format!("Use the hoshin review skill (/hoshin:review) to review change {change} in system {system}, recording the round in {folder}/review.md."),
                    "Instructions from the engineer for this review:",
                    note,
                ),
                HoshinAction::Done => with_note(
                    format!(
                        "Finish change {change} in system {system}. Commit any of its documents under {folder} that are left uncommitted, \
                         push the change's branch, and open its pull request with gh, unless one is already open for the branch \
                         (check with `gh pr view`); when one is open, push the branch and give the pull request's URL instead. \
                         Describe the change in the pull request from {folder}/{INTENT_FILE} and {folder}/{SPEC_FILE}."
                    ),
                    "Instructions from the engineer for the pull request:",
                    note,
                ),
                _ => unreachable!("is_run() admits only these"),
            };
            let guarded: &'static [&'static str] = match action {
                HoshinAction::WritePlan | HoshinAction::RevisePlan => &[INTENT_FILE, SPEC_FILE],
                HoshinAction::Build => &[INTENT_FILE, SPEC_FILE, PLAN_FILE],
                _ => &[],
            };
            (
                format!("{}{}", run_prefix(system, change), word(action)),
                task,
                Place {
                    folder: Some(root.join(folder)),
                    guarded,
                    build: action == HoshinAction::Build,
                    publishes: matches!(action, HoshinAction::Build | HoshinAction::Done),
                },
            )
        }
    };

    let mut permissions = Permissions {
        mode: PermissionMode::Auto,
        allow: Vec::new(),
        deny: Vec::new(),
        ask: Vec::new(),
        unmatched: UnmatchedPolicy::Ask,
    };
    let build = place.build;
    if let Some(folder) = &place.folder {
        for file in place.guarded {
            permissions
                .deny
                .push(format!("Edit({})", rule_path(&folder.join(file))));
        }
    }
    if place.publishes {
        // Pushing and opening the pull request reach outside the machine, so each pauses on the operator.
        permissions.ask.extend([
            "Bash(git push:*)".to_string(),
            "Bash(gh pr create:*)".to_string(),
        ]);
    }
    Ok(RunSpec {
        name,
        task,
        workdir,
        plugins: BTreeMap::from([(HOSHIN.to_string(), PluginConfig::default())]),
        given: Some(Given {
            required_plugins: vec![HOSHIN.to_string()],
            build,
            ..Given::default()
        }),
        auth: Auth {
            bare: false,
            token_env: None,
        },
        interactive: Interactive {
            enabled: true,
            answer_timeout_secs: Some(ANSWER_TIMEOUT_SECS),
        },
        leash: Leash {
            timeout_secs: Some(if build {
                BUILD_TIMEOUT_SECS
            } else {
                RUN_TIMEOUT_SECS
            }),
            ..Leash::default()
        },
        permissions,
        ..RunSpec::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repo::view::tests::fixture;

    fn change(change: &str, action: HoshinAction, note: Option<&str>) -> HoshinRunRequest {
        HoshinRunRequest::Change {
            system: "demo".into(),
            change: change.into(),
            action,
            note: note.map(String::from),
        }
    }

    #[test]
    fn a_build_builds_from_the_plan_and_cannot_rewrite_its_documents() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let spec = spec(
            &root,
            &change("greet-by-name", HoshinAction::Build, Some("Keep it small.")),
        )
        .unwrap();
        assert_eq!(spec.name, "hoshin/demo/greet-by-name/build");
        assert_eq!(spec.workdir, slashes(&root));
        assert!(spec.task.contains("/hoshin:build"));
        assert!(spec.task.contains("intent/demo/greet-by-name/plan.md"));
        assert!(!spec.task.contains("PlanMode"));
        assert!(spec
            .task
            .ends_with("Instructions from the engineer for this run:\nKeep it small."));
        assert_eq!(spec.permissions.mode, PermissionMode::Auto);
        assert_eq!(
            spec.permissions.ask,
            ["Bash(git push:*)", "Bash(gh pr create:*)"]
        );
        assert!(spec.permissions.allow.is_empty());
        assert_eq!(spec.permissions.deny.len(), 3);
        assert!(spec
            .permissions
            .deny
            .iter()
            .all(|r| r.starts_with("Edit(//")));
        assert!(spec.permissions.deny[1].ends_with("/intent/demo/greet-by-name/spec.md)"));
        assert!(spec.permissions.deny[2].ends_with("/intent/demo/greet-by-name/plan.md)"));
        let given = spec.given.as_ref().unwrap();
        assert_eq!(given.required_plugins, ["hoshin"]);
        assert!(given.build);
        assert!(spec.plugins.contains_key("hoshin"));
        assert!(!spec.auth.bare);
        assert!(spec.interactive.enabled);
        assert_eq!(spec.leash.timeout_secs, Some(BUILD_TIMEOUT_SECS));
        assert!(
            kata_core::spec::validate(&spec).is_ok(),
            "{:?}",
            kata_core::spec::validate(&spec)
        );
    }

    #[test]
    fn a_reviewed_change_is_done_by_opening_its_pull_request() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let folder = root.join("intent/demo/greet-by-name");
        let mut log = std::fs::read_to_string(folder.join("build-log.jsonl")).unwrap();
        log.push_str(
            "{\"at\":\"2026-12-03T10:09:00Z\",\"task\":\"T2\",\"status\":\"done\",\"scenarios\":[]}\n",
        );
        std::fs::write(folder.join("build-log.jsonl"), log).unwrap();
        assert!(matches!(
            spec(&root, &change("greet-by-name", HoshinAction::Done, None)),
            Err(RunSpecError::NotOffered { .. })
        ));
        std::fs::write(
            folder.join("review.md"),
            "# Review: greet-by-name\n\n## Review 1\n\nNo findings.\n",
        )
        .unwrap();
        let spec = spec(
            &root,
            &change("greet-by-name", HoshinAction::Done, Some("Link the issue.")),
        )
        .unwrap();
        assert_eq!(spec.name, "hoshin/demo/greet-by-name/done");
        assert!(spec.task.contains("gh pr view"));
        assert!(spec.task.contains("unless one is already open"));
        assert!(spec.task.ends_with("Link the issue."));
        assert_eq!(
            spec.permissions.ask,
            ["Bash(git push:*)", "Bash(gh pr create:*)"]
        );
        assert!(spec.permissions.deny.is_empty());
        assert!(!spec.given.as_ref().unwrap().build);
        assert!(spec.interactive.enabled);
        assert!(
            kata_core::spec::validate(&spec).is_ok(),
            "{:?}",
            kata_core::spec::validate(&spec)
        );
    }

    #[test]
    fn a_document_run_carries_the_note_and_no_rules() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let spec = spec(
            &root,
            &change("older", HoshinAction::ReviseIntent, Some("Name the users.")),
        )
        .unwrap();
        assert_eq!(spec.name, "hoshin/demo/older/intent");
        assert!(spec.task.contains("/hoshin:intent"));
        assert!(spec
            .task
            .ends_with("The engineer's feedback on it:\nName the users."));
        assert!(spec.permissions.ask.is_empty() && spec.permissions.deny.is_empty());
        assert!(!spec.given.unwrap().build);
        assert_eq!(spec.leash.timeout_secs, Some(RUN_TIMEOUT_SECS));
    }

    #[test]
    fn a_plan_run_writes_the_plan_and_cannot_rewrite_the_intent_or_the_spec() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let folder = root.join("intent/demo/greet-by-name");
        std::fs::remove_file(folder.join("plan.md")).unwrap();
        let spec = spec(
            &root,
            &change(
                "greet-by-name",
                HoshinAction::WritePlan,
                Some("Keep tasks small."),
            ),
        )
        .unwrap();
        assert_eq!(spec.name, "hoshin/demo/greet-by-name/plan");
        assert!(spec.task.contains("/hoshin:plan"));
        assert!(spec
            .task
            .contains("intent/demo/greet-by-name/plan.md, from its accepted spec"));
        assert!(spec
            .task
            .ends_with("Instructions from the engineer:\nKeep tasks small."));
        assert!(spec.permissions.ask.is_empty());
        assert_eq!(spec.permissions.deny.len(), 2);
        assert!(spec.permissions.deny[1].ends_with("/intent/demo/greet-by-name/spec.md)"));
        assert!(!spec.given.as_ref().unwrap().build);
        assert_eq!(spec.leash.timeout_secs, Some(RUN_TIMEOUT_SECS));

        std::fs::write(folder.join("plan.md"), crate::repo::docs::tests::PLAN).unwrap();
        assert!(matches!(
            super::spec(
                &root,
                &change("greet-by-name", HoshinAction::RevisePlan, None)
            ),
            Err(RunSpecError::NoteRequired { .. })
        ));
        let revise = super::spec(
            &root,
            &change("greet-by-name", HoshinAction::RevisePlan, Some("Split T1.")),
        )
        .unwrap();
        assert_eq!(revise.name, "hoshin/demo/greet-by-name/plan");
        assert!(revise.task.contains("to revise the plan"));
        assert!(revise
            .task
            .ends_with("The engineer's feedback on it:\nSplit T1."));
        assert!(matches!(
            super::spec(
                &root,
                &change("greet-by-name", HoshinAction::AcceptPlan, None)
            ),
            Err(RunSpecError::NotARun { .. })
        ));
    }

    #[test]
    fn only_offered_runs_are_composed() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        assert!(matches!(
            spec(&root, &change("older", HoshinAction::Build, None)),
            Err(RunSpecError::NotOffered { .. })
        ));
        assert!(matches!(
            spec(&root, &change("older", HoshinAction::AcceptIntent, None)),
            Err(RunSpecError::NotARun { .. })
        ));
        assert!(matches!(
            spec(&root, &change("../x", HoshinAction::Build, None)),
            Err(RunSpecError::Open(_))
        ));
    }

    #[test]
    fn a_revision_needs_feedback() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        for note in [None, Some("  ")] {
            assert!(matches!(
                spec(&root, &change("older", HoshinAction::ReviseIntent, note)),
                Err(RunSpecError::NoteRequired { .. })
            ));
        }
    }

    #[test]
    fn context_and_new_change_runs() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let context = spec(
            &root,
            &HoshinRunRequest::Context {
                system: "demo".into(),
            },
        )
        .unwrap();
        assert_eq!(context.name, "hoshin/demo/context");
        assert!(context.task.contains("/hoshin:context"));
        let new = HoshinRunRequest::NewChange {
            system: "demo".into(),
            description: "  Let visitors pick a language.  ".into(),
        };
        let new = spec(&root, &new).unwrap();
        assert!(new
            .task
            .ends_with("The engineer describes it so:\nLet visitors pick a language."));
        assert!(matches!(
            spec(
                &root,
                &HoshinRunRequest::NewChange {
                    system: "demo".into(),
                    description: " ".into()
                }
            ),
            Err(RunSpecError::NoDescription)
        ));
    }

    #[test]
    fn context_run_works_in_a_repo_without_intent_and_refuses_bad_system_names() {
        let dir = tempfile::tempdir().unwrap();
        let root = crate::testutil::repo(dir.path(), "plain");
        assert!(view::repo(&root).unwrap().systems.is_empty());

        let context = spec(
            &root,
            &HoshinRunRequest::Context {
                system: "  plain  ".into(),
            },
        )
        .unwrap();
        assert_eq!(context.name, "hoshin/plain/context");
        assert!(context.task.contains("/hoshin:context"));
        assert!(context.task.contains("intent/plain/context/"));
        assert!(
            kata_core::spec::validate(&context).is_ok(),
            "{:?}",
            kata_core::spec::validate(&context)
        );

        for bad in ["", "   ", "../escape", ".hidden"] {
            assert!(
                matches!(
                    spec(&root, &HoshinRunRequest::Context { system: bad.into() }),
                    Err(RunSpecError::Open(OpenError::BadName(_)))
                ),
                "{bad:?} must be refused"
            );
        }
    }

    #[test]
    fn requests_read_from_json() {
        let request: HoshinRunRequest = serde_json::from_str(
            r#"{"kind":"change","system":"demo","change":"older","action":"reviseIntent","note":"x"}"#,
        )
        .unwrap();
        assert_eq!(
            request,
            change("older", HoshinAction::ReviseIntent, Some("x"))
        );
    }
}
