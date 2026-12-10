//! Jira for the repository mode: read a ticket into a new change, list the moves Jira offers for a change's
//! ticket, and make the one the engineer picks. Kata calls Jira's web API itself (Cloud's v3, Data Center's v2);
//! no run is given Jira. Every decision the screens show about Jira is made here, and a host passes it through.
//!
//! What a call needs comes from two places: the repository's `intent/<system>/jira.json` ([`config`]) and the
//! engineer's machine ([`Access`]: the switch, the email and the token, see [`token`]).

pub mod adf;
pub mod client;
pub mod config;
pub mod moves;
pub mod token;

#[cfg(test)]
pub(crate) mod fake;

pub use client::{JiraTicket, JiraTicketField, JiraTransition, Variant};
pub use config::{ConfigError, JiraConfig, JiraFieldRule};

use crate::repo::{is_folder_name, INTENT_DIR};
use crate::store::JiraSettings;
use serde::Serialize;
use std::path::Path;

/// The variable a host sets to switch Jira on for `kata changes`.
pub const ENV_ENABLED: &str = "KATA_JIRA_ENABLED";
/// The variable that gives the engineer's Atlassian email for `kata changes`.
pub const ENV_EMAIL: &str = "KATA_JIRA_EMAIL";

/// Why a Jira call did not happen or did not succeed. Each message is fit to show the engineer.
#[derive(Debug, thiserror::Error)]
pub enum JiraError {
    #[error("Jira is switched off; switch it on in Settings")]
    Off,
    #[error("system {system} has no intent/{system}/jira.json")]
    NotConfigured { system: String },
    #[error(transparent)]
    Config(#[from] ConfigError),
    #[error("{0:?} is not a Jira ticket key, such as KATA-42")]
    BadKey(String),
    #[error("no Jira token is saved for {host}: add one in Settings, or set KATA_JIRA_TOKEN")]
    NoToken { host: String },
    #[error("Jira Cloud at {host} needs your Atlassian email: add it in Settings, or set KATA_JIRA_EMAIL")]
    NoEmail { host: String },
    #[error("the credential store is not available ({0}); set KATA_JIRA_TOKEN instead")]
    Store(String),
    #[error("Jira has no ticket {key}, or it is hidden from you")]
    NotFound { key: String },
    #[error("Jira refused the token for {host}")]
    Unauthorized { host: String },
    #[error("Jira does not let this token do that on {host}")]
    Forbidden { host: String },
    #[error("Jira does not offer that move for {key} now")]
    NotOffered { key: String },
    #[error("Jira answered {status}: {message}")]
    Refused { status: u16, message: String },
    #[error("could not reach {host}: {reason}")]
    Network { host: String, reason: String },
    #[error("Jira's answer could not be read: {0}")]
    Unreadable(String),
}

/// Finds the token for a host, or says why there is none.
type TokenSource = Box<dyn Fn(&str) -> Result<String, JiraError> + Send + Sync>;

/// What the engineer's machine gives a Jira call: whether Jira is on, the Atlassian email (Cloud) and where the
/// token comes from.
pub struct Access {
    pub enabled: bool,
    pub email: Option<String>,
    /// The token for a host, or why there is none.
    token: TokenSource,
}

impl Access {
    /// Jira switched off: every call refuses with [`JiraError::Off`] before it reads anything.
    pub fn off() -> Access {
        Access {
            enabled: false,
            email: None,
            token: Box::new(|_| Err(JiraError::Off)),
        }
    }

    /// The Workbench's settings, with the token from `KATA_JIRA_TOKEN` or the credential store.
    pub fn from_settings(settings: &JiraSettings) -> Access {
        Access {
            enabled: settings.enabled,
            email: settings
                .email
                .clone()
                .or_else(|| std::env::var(ENV_EMAIL).ok())
                .filter(|e| !e.trim().is_empty()),
            token: Box::new(|host| {
                token::resolve(host, std::env::var(token::ENV_TOKEN).ok(), &token::Keychain)
            }),
        }
    }

    /// `kata changes`: on when `KATA_JIRA_ENABLED` is `1` or `true`, the email from `KATA_JIRA_EMAIL`, the token
    /// from `KATA_JIRA_TOKEN` or the credential store.
    pub fn from_env() -> Access {
        let enabled = std::env::var(ENV_ENABLED)
            .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
            .unwrap_or(false);
        Access {
            enabled,
            email: std::env::var(ENV_EMAIL)
                .ok()
                .filter(|e| !e.trim().is_empty()),
            token: Box::new(|host| {
                token::resolve(host, std::env::var(token::ENV_TOKEN).ok(), &token::Keychain)
            }),
        }
    }

    /// Jira on with a fixed email and token, for tests and hosts that hold the token themselves.
    pub fn fixed(email: Option<&str>, token: Option<&str>) -> Access {
        let token = token.map(str::to_string);
        Access {
            enabled: true,
            email: email.map(str::to_string),
            token: Box::new(move |host| {
                token.clone().ok_or_else(|| JiraError::NoToken {
                    host: host.to_string(),
                })
            }),
        }
    }

    /// The token for `host`.
    pub fn token(&self, host: &str) -> Result<String, JiraError> {
        if !self.enabled {
            return Err(JiraError::Off);
        }
        (self.token)(host)
    }
}

/// Whether a system can use Jira, as the change screens need it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct JiraSystemStatus {
    pub system: String,
    /// The site from the system's `jira.json`.
    pub host: String,
    pub project: Option<String>,
    /// Whether a token is kept for the site.
    pub has_token: bool,
}

/// What the change screens show of Jira for a repository.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct JiraStatus {
    /// The engineer's switch. Off: the screens show nothing of Jira.
    pub enabled: bool,
    /// Every system with a readable `jira.json`. With Jira off no token is looked up, so `has_token` is false.
    pub systems: Vec<JiraSystemStatus>,
    /// The systems with no `jira.json` yet, which the settings can give a site.
    pub unconfigured: Vec<String>,
    /// A `jira.json` that could not be read, one message each.
    pub problems: Vec<String>,
}

/// Jira's standing in the repository at `root`: which systems have a `jira.json`, and whether a token is kept
/// for each site. Reads no ticket and makes no request.
pub fn status(root: &Path, access: &Access) -> JiraStatus {
    let mut out = JiraStatus {
        enabled: access.enabled,
        systems: Vec::new(),
        unconfigured: Vec::new(),
        problems: Vec::new(),
    };
    let mut names: Vec<String> = std::fs::read_dir(root.join(INTENT_DIR))
        .map(|dir| {
            dir.flatten()
                .filter(|e| e.path().is_dir())
                .filter_map(|e| e.file_name().into_string().ok())
                .filter(|n| is_folder_name(n))
                .collect()
        })
        .unwrap_or_default();
    names.sort();
    for system in names {
        match config::load(root, &system) {
            Ok(Some(cfg)) => out.systems.push(JiraSystemStatus {
                has_token: access.enabled && access.token(&cfg.host).is_ok(),
                system,
                host: cfg.host,
                project: cfg.project,
            }),
            Ok(None) => out.unconfigured.push(system),
            Err(e) => out.problems.push(e.to_string()),
        }
    }
    out
}

/// Sets `system`'s Jira site and project in its `jira.json` (`config::save_site`), making the file the first time,
/// and answers Jira's standing after. Writes a repository file only; nothing reaches Jira.
pub fn save_site(
    root: &Path,
    system: &str,
    host: &str,
    project: Option<&str>,
    access: &Access,
) -> Result<JiraStatus, JiraError> {
    config::save_site(root, system, host, project)?;
    Ok(status(root, access))
}

/// `system`'s Jira setup, refusing before anything is read when Jira is off.
pub fn setup(root: &Path, system: &str, access: &Access) -> Result<JiraConfig, JiraError> {
    if !access.enabled {
        return Err(JiraError::Off);
    }
    config::load(root, system)?.ok_or_else(|| JiraError::NotConfigured {
        system: system.to_string(),
    })
}

/// A ticket key as Jira writes it (`KATA-42`), or why `key` is not one.
pub fn ticket_key(key: &str) -> Result<String, JiraError> {
    let key = key.trim().to_ascii_uppercase();
    let ok = key.split_once('-').is_some_and(|(project, n)| {
        project
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic())
            && project
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_')
            && !n.is_empty()
            && n.chars().all(|c| c.is_ascii_digit())
    });
    if ok {
        Ok(key)
    } else {
        Err(JiraError::BadKey(key))
    }
}

/// Ticket `key` of `system`, with the fields its `jira.json` maps.
pub fn ticket(
    root: &Path,
    system: &str,
    key: &str,
    access: &Access,
) -> Result<JiraTicket, JiraError> {
    let cfg = setup(root, system, access)?;
    let key = ticket_key(key)?;
    client::Client::connect(&cfg, access)?.ticket(&cfg, &key)
}

/// The moves Jira offers for ticket `key` now.
pub fn transitions(
    root: &Path,
    system: &str,
    key: &str,
    access: &Access,
) -> Result<Vec<JiraTransition>, JiraError> {
    let cfg = setup(root, system, access)?;
    let key = ticket_key(key)?;
    client::Client::connect(&cfg, access)?.transitions(&key)
}

/// Moves ticket `key` with `transition`, filling the `jira.json` defaults the move accepts and the ticket leaves
/// empty, and answers the ticket as it reads after.
pub fn move_ticket(
    root: &Path,
    system: &str,
    key: &str,
    transition: &str,
    access: &Access,
) -> Result<JiraTicket, JiraError> {
    let cfg = setup(root, system, access)?;
    let key = ticket_key(key)?;
    let client = client::Client::connect(&cfg, access)?;
    client.move_ticket(&cfg, &key, transition)?;
    client.ticket(&cfg, &key)
}

/// The name of the account the token signs in as, to test a site's setup.
pub fn whoami(root: &Path, system: &str, access: &Access) -> Result<String, JiraError> {
    let cfg = setup(root, system, access)?;
    client::Client::connect(&cfg, access)?.myself()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticket_keys_are_checked_and_upper_cased() {
        assert_eq!(ticket_key(" kata-42 ").unwrap(), "KATA-42");
        assert_eq!(ticket_key("AB_1-7").unwrap(), "AB_1-7");
        for bad in [
            "",
            "KATA",
            "KATA-",
            "42-KATA",
            "KATA-4x",
            "../KATA-1",
            "KATA-1/x",
        ] {
            assert!(ticket_key(bad).is_err(), "{bad:?}");
        }
    }

    use serde_json::json;

    fn on() -> Access {
        Access::fixed(Some("dev@acme.test"), Some("t0k"))
    }

    #[test]
    fn a_ticket_is_read_with_its_mapped_fields_over_cloud() {
        let site = fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        fake::configure(dir.path(), "kata", &site);
        let t = ticket(dir.path(), "kata", "kata-42", &on()).unwrap();
        assert_eq!(t.summary, "Export to CSV");
        assert_eq!(t.description, "Admins need the table as a file.");
        assert_eq!(t.fields[0].text, "Rows keep their order");
        let seen = site.requests();
        let issue = seen
            .iter()
            .find(|r| r.path.starts_with("/rest/api/3/issue/KATA-42?"))
            .unwrap();
        assert!(issue.path.contains("customfield_10050"), "{}", issue.path);
        assert!(issue.auth.as_deref().unwrap().starts_with("Basic "));
        let st = status(dir.path(), &on());
        assert_eq!(st.systems[0].host, site.host);
        assert!(st.systems[0].has_token);
    }

    #[test]
    fn a_missing_ticket_is_named() {
        let site = fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        fake::configure(dir.path(), "kata", &site);
        let err = ticket(dir.path(), "kata", "KATA-404", &on()).unwrap_err();
        assert_eq!(
            err.to_string(),
            "Jira has no ticket KATA-404, or it is hidden from you"
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn no_token_means_no_request__2026_12_10_jira_tickets_r4_2() {
        let site = fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        fake::configure(dir.path(), "kata", &site);
        let err = ticket(
            dir.path(),
            "kata",
            "KATA-42",
            &Access::fixed(Some("dev@acme.test"), None),
        )
        .unwrap_err();
        assert!(matches!(err, JiraError::NoToken { .. }), "{err}");
        assert!(err.to_string().starts_with("no Jira token is saved for"));
        assert!(site.requests().is_empty());
    }

    #[test]
    fn a_move_posts_the_transition_with_the_defaults_it_accepts() {
        let site = fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        fake::configure(dir.path(), "kata", &site);
        let moves = transitions(dir.path(), "kata", "KATA-42", &on()).unwrap();
        assert_eq!(
            moves.iter().map(JiraTransition::label).collect::<Vec<_>>(),
            ["Start review → In Review", "Done → Done"]
        );
        move_ticket(dir.path(), "kata", "KATA-42", "31", &on()).unwrap();
        move_ticket(dir.path(), "kata", "KATA-42", "21", &on()).unwrap();
        let posts: Vec<serde_json::Value> = site
            .requests()
            .into_iter()
            .filter(|r| r.method == "POST")
            .map(|r| serde_json::from_str(&r.body).unwrap())
            .collect();
        assert_eq!(
            posts,
            vec![
                json!({"transition": {"id": "31"}, "fields": {"resolution": {"name": "Done"}}}),
                json!({"transition": {"id": "21"}}),
            ]
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_transition_jira_no_longer_offers_is_refused__2026_12_10_jira_tickets_r6_4() {
        let site = fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        fake::configure(dir.path(), "kata", &site);
        let err = move_ticket(dir.path(), "kata", "KATA-42", "99", &on()).unwrap_err();
        assert_eq!(
            err.to_string(),
            "Jira does not offer that move for KATA-42 now"
        );
        assert!(site.requests().iter().all(|r| r.method != "POST"));
    }

    #[test]
    #[allow(non_snake_case)]
    fn with_jira_off_nothing_reaches_jira__2026_12_10_jira_tickets_r7_2() {
        let dir = tempfile::tempdir().unwrap();
        let sys = dir.path().join("intent/kata");
        std::fs::create_dir_all(&sys).unwrap();
        // A host nothing listens on: a request would fail with a network error, not Off.
        std::fs::write(sys.join("jira.json"), r#"{"host":"http://127.0.0.1:9"}"#).unwrap();
        let err = ticket(dir.path(), "kata", "KATA-42", &Access::off()).unwrap_err();
        assert!(matches!(err, JiraError::Off), "{err}");
        assert_eq!(
            err.to_string(),
            "Jira is switched off; switch it on in Settings"
        );
        let off = status(dir.path(), &Access::off());
        assert!(!off.enabled);
        assert!(off.systems.iter().all(|s| !s.has_token));
    }
}
