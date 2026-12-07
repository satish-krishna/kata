//! Runs the plugin's checks on a change and reads their answers.
//!
//! Each check is a plain TypeScript entry in the plugin's `tools/` (`check-intent.ts`, `check-spec.ts`,
//! `check-build.ts`, `check-review.ts`), run by Node.js or Bun from the repository root with `--json`. Exit 0 and 1
//! print `{ "problems": [...] }`; exit 2 means the check could not run, with the reason on standard error. Kata
//! starts nothing but the runtime, through [`kata_core::proc::run_limited`].

use super::machine::{program, HoshinRuntime};
use super::stage::HoshinStage;
use super::view::HoshinChangeView;
use kata_core::proc::{run_limited, Bound, Limited, Outcome};
use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::path::Path;
use std::time::Duration;

/// Where the build skill writes test results for the build check, from the repository root.
pub const RESULTS_DIR: &str = ".hoshin/results";

/// How long one check may run.
pub const LIMIT: Duration = Duration::from_secs(60);

/// One of the plugin's checks of a change.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinCheckKind {
    Intent,
    Spec,
    Plan,
    Build,
    Review,
}

impl HoshinCheckKind {
    fn word(self) -> &'static str {
        match self {
            HoshinCheckKind::Intent => "intent",
            HoshinCheckKind::Spec => "spec",
            HoshinCheckKind::Plan => "plan",
            HoshinCheckKind::Build => "build",
            HoshinCheckKind::Review => "review",
        }
    }
}

/// One problem a check found.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinProblem {
    pub file: String,
    /// 0 when no line applies.
    pub line: u32,
    pub message: String,
}

/// What one check came to.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinCheckOutcome {
    Passed,
    Problems {
        problems: Vec<HoshinProblem>,
    },
    /// The check could not run: a document it cannot read, a missing results folder, or a runtime failure.
    CouldNotRun {
        message: String,
    },
}

/// One check and what it came to.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinCheck {
    pub check: HoshinCheckKind,
    pub outcome: HoshinCheckOutcome,
}

/// The checks that say something about `change` where it stands: the plan check once there is a plan, else the spec
/// check once there is a spec (each reads the intent, the build log and the review too), else the intent check; the build check once the build has
/// logged a task and results exist; the review check once there is a review.
pub fn checks_for(root: &Path, change: &HoshinChangeView) -> Vec<HoshinCheckKind> {
    let mut out = vec![if change.plan.is_some() {
        HoshinCheckKind::Plan
    } else if change.spec.is_some() {
        HoshinCheckKind::Spec
    } else {
        HoshinCheckKind::Intent
    }];
    let built = matches!(
        change.row.stage,
        HoshinStage::Building | HoshinStage::Built | HoshinStage::Reviewed
    );
    if built && root.join(RESULTS_DIR).is_dir() {
        out.push(HoshinCheckKind::Build);
    }
    if change.review.is_some() {
        out.push(HoshinCheckKind::Review);
    }
    out
}

#[derive(Deserialize)]
struct Answer {
    problems: Vec<HoshinProblem>,
}

/// Runs `check` on the change folder `folder` (from the repository root) with the plugin at `plugin_dir`.
pub fn run(
    root: &Path,
    plugin_dir: &Path,
    runtime: &HoshinRuntime,
    folder: &str,
    check: HoshinCheckKind,
) -> HoshinCheck {
    let entry = plugin_dir
        .join("tools")
        .join(format!("check-{}.ts", check.word()));
    let mut args: Vec<OsString> = vec![entry.into_os_string(), folder.into(), "--json".into()];
    if check == HoshinCheckKind::Build {
        args.extend([OsString::from("--results"), RESULTS_DIR.into()]);
    }
    let program = Path::new(program(runtime));
    let outcome = run_limited(&Limited {
        program,
        args,
        cwd: root,
        env: &[],
        stdin: None,
        bound: Bound::Within(LIMIT),
        keep_stdout: true,
    });
    HoshinCheck {
        check,
        outcome: outcome_of(outcome),
    }
}

fn outcome_of(outcome: Outcome) -> HoshinCheckOutcome {
    let could_not = |message: String| HoshinCheckOutcome::CouldNotRun { message };
    match outcome {
        Outcome::Exited {
            code: Some(code @ (0 | 1)),
            stdout,
            tail,
        } => match serde_json::from_slice::<Answer>(&stdout) {
            Ok(answer) if answer.problems.is_empty() && code == 0 => HoshinCheckOutcome::Passed,
            Ok(answer) if !answer.problems.is_empty() => HoshinCheckOutcome::Problems {
                problems: answer.problems,
            },
            Ok(_) => could_not(format!("the check exited {code} without saying why")),
            Err(e) => could_not(format!(
                "the check's answer could not be read: {e}. {}",
                tail.trim()
            )),
        },
        Outcome::Exited { code, tail, .. } => could_not(
            Some(tail.trim().to_string())
                .filter(|t| !t.is_empty())
                .unwrap_or_else(|| format!("the check exited with {code:?}")),
        ),
        Outcome::TimedOut { .. } => {
            could_not(format!("the check ran past {} seconds", LIMIT.as_secs()))
        }
        Outcome::Cancelled { .. } => could_not("the check was cancelled".into()),
        Outcome::NotStarted(e) => could_not(format!("the check could not start: {e}")),
        Outcome::WaitFailed(e) => could_not(format!("the check failed: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repo::view::{self, tests::fixture};
    use std::path::PathBuf;

    fn plugin() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests")
            .join("hoshin-plugin")
    }

    fn node() -> HoshinRuntime {
        HoshinRuntime::Node {
            version: String::new(),
        }
    }

    #[test]
    fn the_checks_follow_the_stage() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let older = view::change(&root, "demo", "older").unwrap();
        assert_eq!(checks_for(&root, &older), [HoshinCheckKind::Intent]);
        let building = view::change(&root, "demo", "greet-by-name").unwrap();
        assert_eq!(checks_for(&root, &building), [HoshinCheckKind::Plan]);
        std::fs::remove_file(root.join("intent/demo/greet-by-name/plan.md")).unwrap();
        let unplanned = view::change(&root, "demo", "greet-by-name").unwrap();
        assert_eq!(checks_for(&root, &unplanned), [HoshinCheckKind::Spec]);
        std::fs::create_dir_all(root.join(RESULTS_DIR)).unwrap();
        std::fs::write(
            root.join("intent/demo/greet-by-name/review.md"),
            "# Review: greet-by-name\n",
        )
        .unwrap();
        let building = view::change(&root, "demo", "greet-by-name").unwrap();
        assert_eq!(
            checks_for(&root, &building),
            [HoshinCheckKind::Spec, HoshinCheckKind::Review]
        );
    }

    #[test]
    fn a_sound_spec_passes_and_a_bad_one_has_problems() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let folder = "intent/demo/greet-by-name";
        let passed = run(&root, &plugin(), &node(), folder, HoshinCheckKind::Spec);
        assert_eq!(passed.outcome, HoshinCheckOutcome::Passed, "{passed:?}");

        let spec = root.join(folder).join("spec.md");
        let text = std::fs::read_to_string(&spec)
            .unwrap()
            .replace("    @R1.2\n", "    @R1.1\n");
        std::fs::write(&spec, text).unwrap();
        let failed = run(&root, &plugin(), &node(), folder, HoshinCheckKind::Spec);
        let HoshinCheckOutcome::Problems { problems } = failed.outcome else {
            panic!("{failed:?}");
        };
        assert!(
            problems.iter().any(|p| p.file.ends_with("spec.md")),
            "{problems:?}"
        );
    }

    #[test]
    fn a_missing_folder_could_not_run() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let check = run(
            &root,
            &plugin(),
            &node(),
            "intent/demo/missing",
            HoshinCheckKind::Intent,
        );
        assert!(
            matches!(&check.outcome, HoshinCheckOutcome::CouldNotRun { message } if message.contains("no such change folder")),
            "{check:?}"
        );
    }
}
