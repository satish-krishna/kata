//! What closing the Workbench does while runs are live: ask first, naming every live run, then cancel
//! them all on a confirm. Pure, so the table of outcomes is tested without a window; the
//! `CloseRequested` handler and `sdlc_close_answer` in `lib.rs` are thin wrappers.
use crate::runs::LiveSummary;
use serde::Serialize;

/// The channel the question is announced on.
pub const CLOSE_ASKED_EVENT: &str = "sdlc://close-asked";

/// How long the host waits for cancelled runs to leave the table before it closes anyway.
pub const CANCEL_WAIT_SECS: u64 = 10;

/// Where the engineer is in the question.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CloseAnswer {
    NotAsked,
    Confirm,
    Decline,
}

/// One line of the question: what a live run does.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct RunningLine {
    /// What it does, e.g. "a run in D:/ws/app".
    pub what: String,
}

/// What the window does next.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum CloseOutcome {
    /// The window closes.
    Close,
    /// The close is prevented and the question goes to the engineer.
    Ask { running: Vec<RunningLine> },
    /// Cancel these runs, wait for the table to empty, then close.
    CancelThenClose {
        #[cfg_attr(feature = "ts", ts(type = "Array<number>"))]
        ids: Vec<u64>,
    },
    /// Nothing changes.
    Stay,
}

/// Decide what closing the window does. The question is asked only while runs are live; a confirm that
/// arrives after they ended closes at once, as a confirm with nothing to cancel.
pub fn on_close(live: &[LiveSummary], answer: CloseAnswer) -> CloseOutcome {
    match answer {
        CloseAnswer::NotAsked | CloseAnswer::Confirm if live.is_empty() => CloseOutcome::Close,
        CloseAnswer::NotAsked => CloseOutcome::Ask {
            running: live
                .iter()
                .map(|run| RunningLine {
                    what: format!("a run in {}", run.workdir.display()),
                })
                .collect(),
        },
        CloseAnswer::Confirm => CloseOutcome::CancelThenClose {
            ids: live.iter().map(|r| r.id).collect(),
        },
        CloseAnswer::Decline => CloseOutcome::Stay,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn run(id: u64, workdir: &str) -> LiveSummary {
        LiveSummary {
            id,
            workdir: PathBuf::from(workdir),
        }
    }

    #[test]
    fn closing_rows() {
        let live = vec![run(1, "D:/ws/app"), run(2, "D:/ws/api")];
        // Nothing live, not asked: the window closes.
        assert_eq!(on_close(&[], CloseAnswer::NotAsked), CloseOutcome::Close);
        // Live runs, not asked yet: ask, one line per run.
        assert_eq!(
            on_close(&live, CloseAnswer::NotAsked),
            CloseOutcome::Ask {
                running: vec![
                    RunningLine {
                        what: "a run in D:/ws/app".into()
                    },
                    RunningLine {
                        what: "a run in D:/ws/api".into()
                    },
                ],
            }
        );
        // A confirm cancels every live run, then closes.
        assert_eq!(
            on_close(&live, CloseAnswer::Confirm),
            CloseOutcome::CancelThenClose { ids: vec![1, 2] }
        );
        // A decline changes nothing.
        assert_eq!(on_close(&live, CloseAnswer::Decline), CloseOutcome::Stay);
        // A confirm after the runs ended closes at once.
        assert_eq!(on_close(&[], CloseAnswer::Confirm), CloseOutcome::Close);
    }
}
