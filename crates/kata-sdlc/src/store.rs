//! The Workbench's own local data under `<kata-home>/workbench/`: the mode choice.
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("no home directory: set KATA_HOME, HOME, or USERPROFILE")]
    NoHome,
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum Mode {
    Workbench,
    Sdlc,
}

/// The mode the Workbench opens in and whether to remember it. A settings file an earlier version wrote
/// may hold more fields; they are ignored on read and dropped on the next save.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct Settings {
    pub mode: Option<Mode>,
    pub remember: bool,
    /// Tickets (Jira or GitHub Projects) for the AI-SDLC mode. No token is ever here: they live in the credential
    /// store.
    #[serde(alias = "jira")]
    pub tickets: TicketSettings,
}

/// The engineer's tickets switch, for whichever tracker each system uses, and the Atlassian email Jira Cloud signs
/// in with. Off by default.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(default)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct TicketSettings {
    pub enabled: bool,
    /// The email Jira Cloud signs in with; Jira Data Center and GitHub need none.
    #[serde(rename = "jiraEmail", alias = "email")]
    #[cfg_attr(feature = "ts", ts(rename = "jiraEmail"))]
    pub jira_email: Option<String>,
}

/// `<kata-home>/workbench`. Mirrors kata-core's home resolution: `KATA_HOME` if
/// set and non-empty (verbatim), else `<HOME or USERPROFILE>/.kata`.
pub fn workbench_dir() -> Option<PathBuf> {
    if let Some(h) = std::env::var_os("KATA_HOME") {
        if !h.is_empty() {
            return Some(PathBuf::from(h).join("workbench"));
        }
    }
    let base = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"))?;
    Some(PathBuf::from(base).join(".kata").join("workbench"))
}

const SETTINGS: &str = "settings.json";

pub fn load_settings() -> Settings {
    workbench_dir()
        .and_then(|d| std::fs::read_to_string(d.join(SETTINGS)).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save_settings(s: &Settings) -> Result<(), StoreError> {
    let dir = workbench_dir().ok_or(StoreError::NoHome)?;
    std::fs::create_dir_all(&dir)?;
    std::fs::write(dir.join(SETTINGS), serde_json::to_string_pretty(s)?)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serial_test::serial;

    #[test]
    #[serial]
    #[allow(non_snake_case)]
    fn settings_start_with_jira_off__2026_12_10_jira_tickets_r7_1() {
        let home = tempfile::tempdir().unwrap();
        let saved = std::env::var_os("KATA_HOME");
        std::env::set_var("KATA_HOME", home.path());
        let start = load_settings();
        assert!(!start.tickets.enabled);
        assert_eq!(start.tickets.jira_email, None);
        match saved {
            Some(v) => std::env::set_var("KATA_HOME", v),
            None => std::env::remove_var("KATA_HOME"),
        }
    }

    #[test]
    #[serial]
    #[allow(non_snake_case)]
    fn the_settings_file_never_holds_the_token__2026_12_10_jira_tickets_r7_4() {
        let home = tempfile::tempdir().unwrap();
        let saved = std::env::var_os("KATA_HOME");
        std::env::set_var("KATA_HOME", home.path());
        let mut s = load_settings();
        s.tickets = TicketSettings {
            enabled: true,
            jira_email: Some("dev@acme.test".into()),
        };
        save_settings(&s).unwrap();
        let text = std::fs::read_to_string(home.path().join("workbench").join(SETTINGS)).unwrap();
        assert!(text.contains("dev@acme.test") && text.contains("\"enabled\": true"));
        assert!(!text.to_ascii_lowercase().contains("token"), "{text}");
        assert_eq!(load_settings(), s);
        match saved {
            Some(v) => std::env::set_var("KATA_HOME", v),
            None => std::env::remove_var("KATA_HOME"),
        }
    }

    #[test]
    #[serial]
    fn settings_round_trip_and_an_older_file_still_reads() {
        let home = tempfile::tempdir().unwrap();
        let saved = std::env::var_os("KATA_HOME");
        std::env::set_var("KATA_HOME", home.path());
        assert_eq!(load_settings(), Settings::default());
        // A file an earlier version wrote, with fields this one no longer has.
        let dir = home.path().join("workbench");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join(SETTINGS),
            r#"{"mode":"sdlc","remember":true,"permission_mode":"auto","old_checks_shown":["kata"]}"#,
        )
        .unwrap();
        let read = load_settings();
        assert_eq!(
            read,
            Settings {
                mode: Some(Mode::Sdlc),
                remember: true,
                ..Settings::default()
            }
        );
        let next = Settings {
            mode: Some(Mode::Workbench),
            remember: false,
            ..Settings::default()
        };
        save_settings(&next).unwrap();
        assert_eq!(load_settings(), next);
        match saved {
            Some(v) => std::env::set_var("KATA_HOME", v),
            None => std::env::remove_var("KATA_HOME"),
        }
    }

    #[test]
    fn settings_saved_before_github_keep_the_jira_switch_and_email() {
        let s: Settings =
            serde_json::from_str(r#"{"jira":{"enabled":true,"email":"dev@acme.test"}}"#).unwrap();
        assert!(s.tickets.enabled);
        assert_eq!(s.tickets.jira_email.as_deref(), Some("dev@acme.test"));
        let text = serde_json::to_string(&s).unwrap();
        assert!(
            text.contains(r#""tickets":{"enabled":true,"jiraEmail":"dev@acme.test"}"#),
            "{text}"
        );
    }
}
