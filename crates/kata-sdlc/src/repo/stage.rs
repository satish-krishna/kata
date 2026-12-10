//! Where a change stands and what can be done with it next, decided from its files alone.
//!
//! The stage follows the documents in order: the intent's status, then the spec's, then the plan's, then the build
//! log, then the review. Facts only a host has (a run of the change is live) are applied by [`HoshinAction::offered`]'s caller.

use super::build_log::HoshinBuildLog;
use super::docs::HoshinDocStatus;
use super::review::HoshinReview;
use serde::{Deserialize, Serialize};

/// Where a change stands.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinStage {
    /// The intent is a draft, or its status cannot be read.
    IntentDraft,
    /// The product owner rejected the intent.
    IntentRejected,
    /// The intent is accepted and there is no spec yet.
    ReadyForSpec,
    /// The spec is a draft, or its status cannot be read.
    SpecDraft,
    SpecRejected,
    /// The spec is accepted and there is no plan yet.
    ReadyToPlan,
    /// The plan is a draft, or its status cannot be read.
    PlanDraft,
    PlanRejected,
    /// The plan is accepted and the build has not logged a task.
    ReadyToBuild,
    /// A task is planned, in progress, red or green.
    Building,
    /// Every task is done or blocked, and there is no review yet.
    Built,
    /// The review has at least one round.
    Reviewed,
}

/// A step of a change's pipeline, one per document: the intent, the spec, the plan, the build and the review.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinStepName {
    Intent,
    Spec,
    Plan,
    Build,
    Review,
}

/// Where a step stands against the change's stage.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinStepState {
    Done,
    /// The step the change is at: its document is being written, revised or decided.
    Current,
    Ahead,
}

/// One step of the pipeline.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinStep {
    pub name: HoshinStepName,
    pub state: HoshinStepState,
}

/// Something the engineer can do with a change from where it stands.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinAction {
    /// Set the intent's status to `accepted` (no run).
    AcceptIntent,
    /// Set the intent's status to `rejected` (no run).
    RejectIntent,
    /// Run the intent skill again with the engineer's note.
    ReviseIntent,
    /// Run the spec skill.
    WriteSpec,
    AcceptSpec,
    RejectSpec,
    /// Run the spec skill again with the engineer's note.
    ReviseSpec,
    /// Run the plan skill.
    WritePlan,
    AcceptPlan,
    RejectPlan,
    /// Run the plan skill again with the engineer's note.
    RevisePlan,
    /// Run the build skill: start, continue or address review findings.
    Build,
    /// Run the review skill.
    Review,
    /// Finish a reviewed change: push its branch and open its pull request, unless one is already open.
    Done,
}

/// What a change's files say about it.
pub struct Facts<'a> {
    pub intent: HoshinDocStatus,
    /// `None` when there is no `spec.md`.
    pub spec: Option<HoshinDocStatus>,
    /// `None` when there is no `plan.md`.
    pub plan: Option<HoshinDocStatus>,
    pub log: &'a HoshinBuildLog,
    pub review: Option<&'a HoshinReview>,
}

impl HoshinStage {
    pub fn of(facts: &Facts) -> HoshinStage {
        match facts.intent {
            HoshinDocStatus::Rejected => return HoshinStage::IntentRejected,
            HoshinDocStatus::Draft | HoshinDocStatus::Unknown => return HoshinStage::IntentDraft,
            HoshinDocStatus::Accepted => {}
        }
        match facts.spec {
            None => return HoshinStage::ReadyForSpec,
            Some(HoshinDocStatus::Rejected) => return HoshinStage::SpecRejected,
            Some(HoshinDocStatus::Draft | HoshinDocStatus::Unknown) => {
                return HoshinStage::SpecDraft
            }
            Some(HoshinDocStatus::Accepted) => {}
        }
        match facts.plan {
            None => return HoshinStage::ReadyToPlan,
            Some(HoshinDocStatus::Rejected) => return HoshinStage::PlanRejected,
            Some(HoshinDocStatus::Draft | HoshinDocStatus::Unknown) => {
                return HoshinStage::PlanDraft
            }
            Some(HoshinDocStatus::Accepted) => {}
        }
        if facts.log.tasks.is_empty() {
            HoshinStage::ReadyToBuild
        } else if !facts.log.settled() {
            HoshinStage::Building
        } else if facts.review.is_some_and(|r| !r.rounds.is_empty()) {
            HoshinStage::Reviewed
        } else {
            HoshinStage::Built
        }
    }

    /// The step the change is at.
    pub fn step(self) -> HoshinStepName {
        match self {
            HoshinStage::IntentDraft | HoshinStage::IntentRejected => HoshinStepName::Intent,
            HoshinStage::ReadyForSpec | HoshinStage::SpecDraft | HoshinStage::SpecRejected => {
                HoshinStepName::Spec
            }
            HoshinStage::ReadyToPlan | HoshinStage::PlanDraft | HoshinStage::PlanRejected => {
                HoshinStepName::Plan
            }
            HoshinStage::ReadyToBuild | HoshinStage::Building => HoshinStepName::Build,
            HoshinStage::Built | HoshinStage::Reviewed => HoshinStepName::Review,
        }
    }

    /// Whether the change is finished: reviewed, with no finding left open.
    pub fn completed(self, open_findings: u32) -> bool {
        self == HoshinStage::Reviewed && open_findings == 0
    }

    /// The pipeline, in order: the steps before [`HoshinStage::step`] are done, the ones after it are ahead.
    pub fn steps(self) -> Vec<HoshinStep> {
        use HoshinStepName::*;
        let at = self.step();
        [Intent, Spec, Plan, Build, Review]
            .into_iter()
            .map(|name| HoshinStep {
                name,
                state: match (name as u8).cmp(&(at as u8)) {
                    std::cmp::Ordering::Less => HoshinStepState::Done,
                    std::cmp::Ordering::Equal => HoshinStepState::Current,
                    std::cmp::Ordering::Greater => HoshinStepState::Ahead,
                },
            })
            .collect()
    }

    /// The actions a change at this stage offers, in the order the screens show them; the first is the main one.
    pub fn actions(self) -> Vec<HoshinAction> {
        use HoshinAction::*;
        match self {
            HoshinStage::IntentDraft => vec![AcceptIntent, ReviseIntent, RejectIntent],
            HoshinStage::IntentRejected => vec![ReviseIntent],
            HoshinStage::ReadyForSpec => vec![WriteSpec, ReviseIntent],
            HoshinStage::SpecDraft => vec![AcceptSpec, ReviseSpec, RejectSpec],
            HoshinStage::SpecRejected => vec![ReviseSpec],
            HoshinStage::ReadyToPlan => vec![WritePlan, ReviseSpec],
            HoshinStage::PlanDraft => vec![AcceptPlan, RevisePlan, RejectPlan],
            HoshinStage::PlanRejected => vec![RevisePlan],
            HoshinStage::ReadyToBuild | HoshinStage::Building => vec![Build],
            HoshinStage::Built => vec![Review, Build],
            HoshinStage::Reviewed => vec![Build, Review, Done],
        }
    }
}

impl HoshinAction {
    /// The actions `stage` offers once a host's live facts are applied: while a run of the change is live,
    /// nothing is offered, since one folder holds one run at a time.
    pub fn offered(stage: HoshinStage, run_live: bool) -> Vec<HoshinAction> {
        if run_live {
            Vec::new()
        } else {
            stage.actions()
        }
    }

    /// Whether the action is a run of a skill, rather than an edit Kata makes itself.
    pub fn is_run(self) -> bool {
        !matches!(
            self,
            HoshinAction::AcceptIntent
                | HoshinAction::RejectIntent
                | HoshinAction::AcceptSpec
                | HoshinAction::RejectSpec
                | HoshinAction::AcceptPlan
                | HoshinAction::RejectPlan
        )
    }
}

/// Whether an action takes the engineer's note.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinNote {
    /// The action takes no note.
    None,
    /// The run reads a note when the engineer gives one.
    Optional,
    /// A revision needs the engineer's feedback.
    Required,
}

/// An action as a screen offers it: whether it starts a run, and whether it takes a note.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinOffer {
    pub action: HoshinAction,
    /// A run of a skill (`kata changes runspec`), else an edit Kata makes (`kata changes set`).
    pub run: bool,
    pub note: HoshinNote,
}

impl HoshinAction {
    /// Whether the action takes the engineer's note.
    pub fn note(self) -> HoshinNote {
        match self {
            HoshinAction::ReviseIntent | HoshinAction::ReviseSpec | HoshinAction::RevisePlan => {
                HoshinNote::Required
            }
            HoshinAction::WriteSpec
            | HoshinAction::WritePlan
            | HoshinAction::Build
            | HoshinAction::Review
            | HoshinAction::Done => HoshinNote::Optional,
            _ => HoshinNote::None,
        }
    }

    pub fn offer(self) -> HoshinOffer {
        HoshinOffer {
            action: self,
            run: self.is_run(),
            note: self.note(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repo::build_log::HoshinBuildLog;

    const PLANNED: &str = r#"{"at":"2026-12-03T10:00:00Z","task":"T1","title":"t","status":"planned","scenarios":["R1.1"]}"#;
    const DONE: &str = r#"{"at":"2026-12-03T10:00:00Z","task":"T1","title":"t","status":"done","scenarios":["R1.1"]}"#;

    fn stage(
        intent: HoshinDocStatus,
        spec: Option<HoshinDocStatus>,
        log: &str,
        review: Option<&str>,
    ) -> HoshinStage {
        planned(intent, spec, Some(HoshinDocStatus::Accepted), log, review)
    }

    fn planned(
        intent: HoshinDocStatus,
        spec: Option<HoshinDocStatus>,
        plan: Option<HoshinDocStatus>,
        log: &str,
        review: Option<&str>,
    ) -> HoshinStage {
        let log = HoshinBuildLog::read(log);
        let review = review.map(HoshinReview::read);
        HoshinStage::of(&Facts {
            intent,
            spec,
            plan,
            log: &log,
            review: review.as_ref(),
        })
    }

    #[test]
    fn the_stage_follows_the_documents_in_order() {
        use HoshinDocStatus::*;
        use HoshinStage as S;
        let rows = [
            (Draft, None, "", None, S::IntentDraft),
            (Unknown, Some(Accepted), DONE, None, S::IntentDraft),
            (Rejected, None, "", None, S::IntentRejected),
            (Accepted, None, "", None, S::ReadyForSpec),
            (Accepted, Some(Draft), "", None, S::SpecDraft),
            (Accepted, Some(Unknown), "", None, S::SpecDraft),
            (Accepted, Some(Rejected), "", None, S::SpecRejected),
            (Accepted, Some(Accepted), "", None, S::ReadyToBuild),
            (Accepted, Some(Accepted), PLANNED, None, S::Building),
            (Accepted, Some(Accepted), DONE, None, S::Built),
            (Accepted, Some(Accepted), DONE, Some(""), S::Built),
            (
                Accepted,
                Some(Accepted),
                DONE,
                Some("## Review 1\n\nNo findings.\n"),
                S::Reviewed,
            ),
            (
                Accepted,
                Some(Accepted),
                PLANNED,
                Some("## Review 1\n"),
                S::Building,
            ),
        ];
        for (intent, spec, log, review, want) in rows {
            assert_eq!(
                stage(intent, spec, log, review),
                want,
                "{intent:?} {spec:?} {log} {review:?}"
            );
        }
    }

    #[test]
    fn the_plan_stands_between_the_accepted_spec_and_the_build() {
        use HoshinDocStatus::*;
        use HoshinStage as S;
        let rows = [
            (Some(Draft), None, "", S::SpecDraft),
            (Some(Accepted), None, "", S::ReadyToPlan),
            (Some(Accepted), None, DONE, S::ReadyToPlan),
            (Some(Accepted), Some(Draft), "", S::PlanDraft),
            (Some(Accepted), Some(Unknown), PLANNED, S::PlanDraft),
            (Some(Accepted), Some(Rejected), "", S::PlanRejected),
            (Some(Accepted), Some(Accepted), "", S::ReadyToBuild),
            (Some(Accepted), Some(Accepted), PLANNED, S::Building),
        ];
        for (spec, plan, log, want) in rows {
            assert_eq!(
                planned(Accepted, spec, plan, log, None),
                want,
                "{spec:?} {plan:?} {log}"
            );
        }
        use HoshinAction::*;
        assert_eq!(S::ReadyToPlan.actions(), [WritePlan, ReviseSpec]);
        assert_eq!(S::PlanDraft.actions(), [AcceptPlan, RevisePlan, RejectPlan]);
        assert_eq!(S::PlanRejected.actions(), [RevisePlan]);
        assert_eq!(S::ReadyToBuild.actions(), [Build]);
        assert_eq!(RevisePlan.note(), HoshinNote::Required);
        assert_eq!(WritePlan.note(), HoshinNote::Optional);
        assert!(!AcceptPlan.is_run() && !RejectPlan.is_run());
        assert!(WritePlan.is_run() && RevisePlan.is_run());
    }

    #[test]
    fn each_stage_offers_its_actions() {
        use HoshinAction::*;
        assert_eq!(
            HoshinStage::IntentDraft.actions(),
            [AcceptIntent, ReviseIntent, RejectIntent]
        );
        assert_eq!(HoshinStage::ReadyForSpec.actions()[0], WriteSpec);
        assert_eq!(HoshinStage::SpecDraft.actions()[0], AcceptSpec);
        assert_eq!(HoshinStage::Building.actions(), [Build]);
        assert_eq!(HoshinStage::Built.actions()[0], Review);
        assert_eq!(HoshinStage::Reviewed.actions(), [Build, Review, Done]);
        assert_eq!(Done.note(), HoshinNote::Optional);
        assert!(Done.is_run());
        assert_eq!(ReviseIntent.note(), HoshinNote::Required);
        assert_eq!(
            Build.offer(),
            HoshinOffer {
                action: Build,
                run: true,
                note: HoshinNote::Optional
            }
        );
        assert!(!AcceptSpec.offer().run);
    }

    #[test]
    fn a_live_run_offers_nothing() {
        assert!(HoshinAction::offered(HoshinStage::Built, true).is_empty());
        assert_eq!(
            HoshinAction::offered(HoshinStage::Built, false),
            HoshinStage::Built.actions()
        );
    }

    #[test]
    fn only_status_edits_are_not_runs() {
        assert!(!HoshinAction::AcceptSpec.is_run());
        assert!(HoshinAction::Build.is_run());
        assert!(HoshinAction::ReviseIntent.is_run());
    }

    #[test]
    fn the_pipeline_marks_the_step_the_change_is_at() {
        use HoshinStepState::*;
        let states = |stage: HoshinStage| stage.steps().iter().map(|s| s.state).collect::<Vec<_>>();
        assert_eq!(
            states(HoshinStage::IntentDraft),
            [Current, Ahead, Ahead, Ahead, Ahead]
        );
        assert_eq!(
            states(HoshinStage::ReadyToPlan),
            [Done, Done, Current, Ahead, Ahead]
        );
        assert_eq!(
            states(HoshinStage::Building),
            [Done, Done, Done, Current, Ahead]
        );
        assert_eq!(
            states(HoshinStage::Reviewed),
            [Done, Done, Done, Done, Current]
        );
        assert_eq!(
            HoshinStage::SpecRejected.steps()[1].name,
            HoshinStepName::Spec
        );
    }

    #[test]
    fn a_change_is_completed_once_reviewed_with_nothing_open() {
        assert!(HoshinStage::Reviewed.completed(0));
        assert!(!HoshinStage::Reviewed.completed(1));
        assert!(!HoshinStage::Built.completed(0));
        assert!(!HoshinStage::IntentDraft.completed(0));
    }
}
