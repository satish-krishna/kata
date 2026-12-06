//! A change's `build-log.jsonl`: one JSON object per line, one line per task status change, appended as the build
//! goes. A task stands where its last line puts it; its title is the one its lines last named, its scenarios
//! those of its last line with a non-empty list, its comment and commit the latest given.

use serde::{Deserialize, Serialize};

/// Where a task stands.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinTaskStatus {
    Planned,
    InProgress,
    Red,
    Green,
    Done,
    Blocked,
}

impl HoshinTaskStatus {
    /// Whether the build is through with the task: `done` or `blocked`.
    pub fn settled(self) -> bool {
        matches!(self, HoshinTaskStatus::Done | HoshinTaskStatus::Blocked)
    }
}

/// One line of the log, as the plugin writes it.
#[derive(Deserialize, Clone, Debug)]
struct Line {
    at: String,
    task: String,
    status: HoshinTaskStatus,
    #[serde(default)]
    scenarios: Vec<String>,
    title: Option<String>,
    comment: Option<String>,
    commit: Option<String>,
}

/// One status change of a task, oldest first.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinTaskStep {
    pub at: String,
    pub status: HoshinTaskStatus,
    pub comment: Option<String>,
    pub commit: Option<String>,
}

/// A task as the log leaves it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinTask {
    /// `T<n>`.
    pub id: String,
    pub title: String,
    pub status: HoshinTaskStatus,
    /// The latest comment any of its lines gave.
    pub comment: Option<String>,
    pub scenarios: Vec<String>,
    /// The latest commit any of its lines named.
    pub commit: Option<String>,
    /// When its last line was written.
    pub at: String,
    pub steps: Vec<HoshinTaskStep>,
}

/// What a build log comes to: its tasks in the order they first appear, and the lines that could not be read.
#[derive(Serialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinBuildLog {
    pub tasks: Vec<HoshinTask>,
    /// One message per unreadable line, `line <n>: <reason>`. The build check holds the log to its full rules.
    pub unread: Vec<String>,
}

impl HoshinBuildLog {
    pub fn read(text: &str) -> HoshinBuildLog {
        let mut log = HoshinBuildLog::default();
        for (n, raw) in text.lines().enumerate() {
            if raw.trim().is_empty() {
                continue;
            }
            let line: Line = match serde_json::from_str(raw) {
                Ok(line) => line,
                Err(e) => {
                    log.unread.push(format!("line {}: {e}", n + 1));
                    continue;
                }
            };
            let step = HoshinTaskStep {
                at: line.at.clone(),
                status: line.status,
                comment: line.comment.clone().filter(|c| !c.is_empty()),
                commit: line.commit.clone().filter(|c| !c.is_empty()),
            };
            let task = match log.tasks.iter_mut().find(|t| t.id == line.task) {
                Some(task) => task,
                None => {
                    log.tasks.push(HoshinTask {
                        id: line.task.clone(),
                        title: String::new(),
                        status: line.status,
                        comment: None,
                        scenarios: Vec::new(),
                        commit: None,
                        at: line.at.clone(),
                        steps: Vec::new(),
                    });
                    log.tasks.last_mut().expect("just pushed")
                }
            };
            if let Some(title) = line.title.filter(|t| !t.is_empty()) {
                task.title = title;
            }
            if !line.scenarios.is_empty() {
                task.scenarios = line.scenarios;
            }
            if step.comment.is_some() {
                task.comment = step.comment.clone();
            }
            if step.commit.is_some() {
                task.commit = step.commit.clone();
            }
            task.status = line.status;
            task.at = line.at;
            task.steps.push(step);
        }
        log
    }

    /// Whether every task is `done` or `blocked`; false for an empty log.
    pub fn settled(&self) -> bool {
        !self.tasks.is_empty() && self.tasks.iter().all(|t| t.status.settled())
    }

    /// How many tasks stand at `status`.
    pub fn count(&self, status: HoshinTaskStatus) -> u32 {
        self.tasks.iter().filter(|t| t.status == status).count() as u32
    }

    /// The scenarios of `spec` that no task names, in the spec's order.
    pub fn unplanned(&self, spec: &[String]) -> Vec<String> {
        spec.iter()
            .filter(|id| !self.tasks.iter().any(|t| t.scenarios.contains(id)))
            .cloned()
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub const LOG: &str = r#"{"at":"2026-12-03T10:00:00Z","task":"T1","title":"Greet a visitor by the name they gave","status":"planned","scenarios":["R1.1","R1.2"]}
{"at":"2026-12-03T10:00:01Z","task":"T2","title":"Greet a visitor who gave no name","status":"planned","scenarios":["R2.1"]}
{"at":"2026-12-03T10:05:00Z","task":"T1","status":"red","scenarios":[],"comment":"fails: the greeting is still Hello, world"}

{"at":"2026-12-03T10:15:00Z","task":"T1","status":"done","scenarios":[],"commit":"3f9c2ab"}
"#;

    #[test]
    fn a_task_stands_where_its_last_line_puts_it() {
        let log = HoshinBuildLog::read(LOG);
        assert!(log.unread.is_empty());
        assert_eq!(log.tasks.len(), 2);
        let t1 = &log.tasks[0];
        assert_eq!(t1.id, "T1");
        assert_eq!(t1.title, "Greet a visitor by the name they gave");
        assert_eq!(t1.status, HoshinTaskStatus::Done);
        assert_eq!(t1.scenarios, ["R1.1", "R1.2"]);
        assert_eq!(
            t1.comment.as_deref(),
            Some("fails: the greeting is still Hello, world")
        );
        assert_eq!(t1.commit.as_deref(), Some("3f9c2ab"));
        assert_eq!(t1.at, "2026-12-03T10:15:00Z");
        assert_eq!(t1.steps.len(), 3);
        assert_eq!(log.tasks[1].status, HoshinTaskStatus::Planned);
        assert!(!log.settled());
        assert_eq!(log.count(HoshinTaskStatus::Done), 1);
    }

    #[test]
    fn every_status_word_is_read() {
        for (word, status) in [
            ("planned", HoshinTaskStatus::Planned),
            ("in-progress", HoshinTaskStatus::InProgress),
            ("red", HoshinTaskStatus::Red),
            ("green", HoshinTaskStatus::Green),
            ("done", HoshinTaskStatus::Done),
            ("blocked", HoshinTaskStatus::Blocked),
        ] {
            let line = format!(
                r#"{{"at":"2026-12-03T10:00:00Z","task":"T1","title":"t","status":"{word}","scenarios":[]}}"#
            );
            assert_eq!(HoshinBuildLog::read(&line).tasks[0].status, status);
        }
    }

    #[test]
    fn a_bad_line_is_reported_and_the_rest_read() {
        let log = HoshinBuildLog::read("not json\n{\"at\":\"x\",\"task\":\"T1\",\"status\":\"blocked\",\"scenarios\":[],\"comment\":\"waits\"}\n{\"at\":\"x\",\"task\":\"T2\",\"status\":\"finished\"}\n");
        assert_eq!(log.tasks.len(), 1);
        assert_eq!(log.unread.len(), 2);
        assert!(log.unread[0].starts_with("line 1:"));
        assert!(log.unread[1].starts_with("line 3:"));
        assert!(log.settled());
    }

    #[test]
    fn unplanned_scenarios_are_those_no_task_names() {
        let log = HoshinBuildLog::read(LOG);
        let spec = ["R1.1", "R1.2", "R2.1", "R3.1"].map(String::from);
        assert_eq!(log.unplanned(&spec), ["R3.1"]);
    }

    #[test]
    fn an_empty_log_is_not_settled() {
        assert!(!HoshinBuildLog::read("").settled());
    }
}
