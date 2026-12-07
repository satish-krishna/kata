//! Accepting and rejecting an intent, a spec or a plan: Kata edits the one `status` line of the document's front matter
//! and commits nothing. The next skill run commits the change with the rest of its work.

use super::stage::HoshinAction;
use super::view::{self, OpenError, INTENT_FILE, PLAN_FILE, SPEC_FILE};
use crate::frontmatter;
use std::path::Path;

/// Why a status edit was refused.
#[derive(Debug, thiserror::Error)]
pub enum AcceptError {
    #[error(transparent)]
    Open(#[from] OpenError),
    #[error("{action:?} is not a status edit")]
    NotAnEdit { action: HoshinAction },
    #[error("the change does not offer {action:?} where it stands now")]
    NotOffered { action: HoshinAction },
    #[error("could not write {path}: {reason}")]
    Write { path: String, reason: String },
}

/// Applies `action` (accept or reject the intent, the spec or the plan) to the change, when the change offers it now, and
/// returns the change as it reads afterwards.
pub fn apply(
    root: &Path,
    system: &str,
    change: &str,
    action: HoshinAction,
) -> Result<view::HoshinChangeView, AcceptError> {
    let (file, word) = match action {
        HoshinAction::AcceptIntent => (INTENT_FILE, "accepted"),
        HoshinAction::RejectIntent => (INTENT_FILE, "rejected"),
        HoshinAction::AcceptSpec => (SPEC_FILE, "accepted"),
        HoshinAction::RejectSpec => (SPEC_FILE, "rejected"),
        HoshinAction::AcceptPlan => (PLAN_FILE, "accepted"),
        HoshinAction::RejectPlan => (PLAN_FILE, "rejected"),
        _ => return Err(AcceptError::NotAnEdit { action }),
    };
    let before = view::change(root, system, change)?;
    if !before.actions.contains(&action) {
        return Err(AcceptError::NotOffered { action });
    }
    let rel = format!("{}/{file}", before.folder);
    let path = root.join(&rel);
    let fail = |e: std::io::Error| AcceptError::Write {
        path: rel.clone(),
        reason: e.to_string(),
    };
    let text = std::fs::read_to_string(&path).map_err(fail)?;
    std::fs::write(&path, frontmatter::set_status(&text, word)).map_err(fail)?;
    Ok(view::change(root, system, change)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repo::docs::HoshinDocStatus;
    use crate::repo::stage::HoshinStage;
    use crate::repo::view::tests::fixture;

    #[test]
    fn accepting_a_draft_intent_edits_its_status_line_only() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let path = root.join("intent/demo/older/intent.md");
        std::fs::write(
            &path,
            "---\r\ntitle: Older\r\nstatus: draft\r\n---\r\nbody\r\n",
        )
        .unwrap();
        let after = apply(&root, "demo", "older", HoshinAction::AcceptIntent).unwrap();
        assert_eq!(after.intent.status, HoshinDocStatus::Accepted);
        assert_eq!(after.row.stage, HoshinStage::ReadyForSpec);
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            "---\r\ntitle: Older\r\nstatus: accepted\r\n---\r\nbody\r\n"
        );
    }

    #[test]
    fn an_action_the_change_does_not_offer_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        assert!(matches!(
            apply(&root, "demo", "older", HoshinAction::AcceptSpec),
            Err(AcceptError::NotOffered { .. })
        ));
        assert!(matches!(
            apply(&root, "demo", "greet-by-name", HoshinAction::RejectIntent),
            Err(AcceptError::NotOffered { .. })
        ));
        assert!(matches!(
            apply(&root, "demo", "older", HoshinAction::Build),
            Err(AcceptError::NotAnEdit { .. })
        ));
    }

    #[test]
    fn a_draft_plan_is_accepted_or_rejected_by_its_status_line() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let plan = root.join("intent/demo/greet-by-name/plan.md");
        let draft = std::fs::read_to_string(&plan)
            .unwrap()
            .replace("status: accepted", "status: draft");
        std::fs::write(&plan, &draft).unwrap();
        let before = view::change(&root, "demo", "greet-by-name").unwrap();
        assert_eq!(before.row.stage, HoshinStage::PlanDraft);
        let after = apply(&root, "demo", "greet-by-name", HoshinAction::AcceptPlan).unwrap();
        assert_eq!(after.plan.unwrap().status, HoshinDocStatus::Accepted);
        assert_eq!(after.row.stage, HoshinStage::Building);
        assert_eq!(
            std::fs::read_to_string(&plan).unwrap(),
            draft.replace("status: draft", "status: accepted")
        );
        std::fs::write(&plan, &draft).unwrap();
        let rejected = apply(&root, "demo", "greet-by-name", HoshinAction::RejectPlan).unwrap();
        assert_eq!(rejected.row.stage, HoshinStage::PlanRejected);
    }

    #[test]
    fn rejecting_a_draft_spec_stops_at_spec_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let root = fixture(dir.path());
        let spec = root.join("intent/demo/greet-by-name/spec.md");
        let text = std::fs::read_to_string(&spec)
            .unwrap()
            .replace("status: accepted", "status: draft");
        std::fs::write(&spec, text).unwrap();
        let after = apply(&root, "demo", "greet-by-name", HoshinAction::RejectSpec).unwrap();
        assert_eq!(after.row.stage, HoshinStage::SpecRejected);
    }
}
