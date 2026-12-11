//! Ticket trackers for the repository mode: read a ticket into a new change, list the moves a change's ticket can
//! make, and make the one the engineer picks. A system uses exactly one tracker, Jira or GitHub Projects, named in
//! its `intent/<system>/tracker.json` ([`config`]). Kata calls the tracker's web API itself; no run is given a
//! tracker. Every decision the screens show about tickets is made here, and a host passes it through.
//!
//! What a call needs comes from two places: the repository's `tracker.json` and the engineer's machine
//! ([`Access`]: the switch, the Jira email and the tokens, see [`token`]).

pub mod config;
#[cfg(test)]
pub(crate) mod fake;
pub mod github;
pub mod jira;
pub mod token;

pub use config::{
    ConfigError, FieldRule, GitHubConfig, JiraConfig, TrackerConfig, TrackerSetup, DEFAULT_GITHUB,
    DEFAULT_STATUS_FIELD,
};

use crate::repo::{is_folder_name, INTENT_DIR};
use crate::store::TicketSettings;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// The variable a host sets to switch tickets on for `kata changes`.
pub const ENV_ENABLED: &str = "KATA_TICKETS_ENABLED";
/// The variable that gives the engineer's Atlassian email for `kata changes`.
pub const ENV_EMAIL: &str = "KATA_JIRA_EMAIL";

/// Which tracker a system uses.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum TrackerKind {
    #[serde(rename = "jira")]
    Jira,
    #[serde(rename = "github")]
    GitHub,
}

impl TrackerKind {
    /// The variable that supplies this tracker's token instead of the credential store.
    pub fn token_env(self) -> &'static str {
        match self {
            TrackerKind::Jira => token::ENV_JIRA_TOKEN,
            TrackerKind::GitHub => token::ENV_GITHUB_TOKEN,
        }
    }

    /// A ticket as the engineer writes one for this tracker.
    pub fn example(self) -> &'static str {
        match self {
            TrackerKind::Jira => "KATA-42",
            TrackerKind::GitHub => "owner/repo#42",
        }
    }

    /// The name `tracker.json` gives it.
    pub fn id(self) -> &'static str {
        match self {
            TrackerKind::Jira => "jira",
            TrackerKind::GitHub => "github",
        }
    }
}

impl std::fmt::Display for TrackerKind {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            TrackerKind::Jira => "Jira",
            TrackerKind::GitHub => "GitHub",
        })
    }
}

/// Why a ticket call did not happen or did not succeed. Each message is fit to show the engineer.
#[derive(Debug, thiserror::Error)]
pub enum TicketError {
    #[error("tickets are switched off; switch them on in Settings")]
    Off,
    #[error("system {system} has no intent/{system}/tracker.json")]
    NotConfigured { system: String },
    #[error(transparent)]
    Config(#[from] ConfigError),
    #[error("{key:?} is not a {tracker} ticket, such as {}", tracker.example())]
    BadKey { tracker: TrackerKind, key: String },
    #[error("no {tracker} token is saved for {host}: add one in Settings, or set {}", tracker.token_env())]
    NoToken { tracker: TrackerKind, host: String },
    #[error("Jira Cloud at {host} needs your Atlassian email: add it in Settings, or set KATA_JIRA_EMAIL")]
    NoEmail { host: String },
    #[error("the credential store is not available ({reason}); set {} instead", tracker.token_env())]
    Store {
        tracker: TrackerKind,
        reason: String,
    },
    #[error("{tracker} has no ticket {key}, or it is hidden from you")]
    NotFound { tracker: TrackerKind, key: String },
    #[error("{tracker} refused the token for {host}")]
    Unauthorized { tracker: TrackerKind, host: String },
    #[error("{tracker} does not let this token do that on {host}")]
    Forbidden { tracker: TrackerKind, host: String },
    #[error("{tracker} does not offer that move for {key} now")]
    NotOffered { tracker: TrackerKind, key: String },
    #[error("{tracker} answered {status}: {message}")]
    Refused {
        tracker: TrackerKind,
        status: u16,
        message: String,
    },
    #[error("could not reach {host}: {reason}")]
    Network { host: String, reason: String },
    #[error("{tracker}'s answer could not be read: {reason}")]
    Unreadable {
        tracker: TrackerKind,
        reason: String,
    },
    /// The board does not hold what `tracker.json` names: its status field, or a field a default fills.
    #[error("{0}")]
    Board(String),
}

/// Finds the token for a tracker's site, or says why there is none.
type TokenSource = Box<dyn Fn(TrackerKind, &str) -> Result<String, TicketError> + Send + Sync>;

/// What the engineer's machine gives a ticket call: whether tickets are on, the Atlassian email (Jira Cloud) and
/// where the tokens come from.
pub struct Access {
    pub enabled: bool,
    pub jira_email: Option<String>,
    /// The token for a tracker's site, or why there is none.
    token: TokenSource,
}

fn stored_token(kind: TrackerKind, host: &str) -> Result<String, TicketError> {
    token::resolve(
        kind,
        host,
        std::env::var(kind.token_env()).ok(),
        &token::Keychain,
    )
}

impl Access {
    /// Tickets switched off: every call refuses with [`TicketError::Off`] before it reads anything.
    pub fn off() -> Access {
        Access {
            enabled: false,
            jira_email: None,
            token: Box::new(|_, _| Err(TicketError::Off)),
        }
    }

    /// The Workbench's settings, with each token from its variable or the credential store.
    pub fn from_settings(settings: &TicketSettings) -> Access {
        Access {
            enabled: settings.enabled,
            jira_email: settings
                .jira_email
                .clone()
                .or_else(|| std::env::var(ENV_EMAIL).ok())
                .filter(|e| !e.trim().is_empty()),
            token: Box::new(stored_token),
        }
    }

    /// `kata changes`: on when `KATA_TICKETS_ENABLED` is `1` or `true`, the Jira email from `KATA_JIRA_EMAIL`, each
    /// token from its variable or the credential store.
    pub fn from_env() -> Access {
        let enabled = std::env::var(ENV_ENABLED)
            .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
            .unwrap_or(false);
        Access {
            enabled,
            jira_email: std::env::var(ENV_EMAIL)
                .ok()
                .filter(|e| !e.trim().is_empty()),
            token: Box::new(stored_token),
        }
    }

    /// Tickets on with a fixed email and one token for every site, for tests and hosts that hold the token.
    pub fn fixed(jira_email: Option<&str>, token: Option<&str>) -> Access {
        let token = token.map(str::to_string);
        Access {
            enabled: true,
            jira_email: jira_email.map(str::to_string),
            token: Box::new(move |tracker, host| {
                token.clone().ok_or_else(|| TicketError::NoToken {
                    tracker,
                    host: host.to_string(),
                })
            }),
        }
    }

    /// The token for `kind`'s site at `host`.
    pub fn token(&self, kind: TrackerKind, host: &str) -> Result<String, TicketError> {
        if !self.enabled {
            return Err(TicketError::Off);
        }
        (self.token)(kind, host)
    }
}

/// A ticket field the system's `tracker.json` maps, under its heading.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct TicketField {
    pub heading: String,
    pub text: String,
}

/// A ticket as Kata reads it, from either tracker.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct Ticket {
    pub tracker: TrackerKind,
    /// `KATA-42` for Jira, `owner/repo#42` for GitHub: what the intent's `ticket` line records.
    pub key: String,
    pub summary: String,
    /// Markdown, except Jira Data Center's own wiki text.
    pub description: String,
    pub issue_type: Option<String>,
    /// Jira's status, or the Status option on the system's GitHub project.
    pub status: Option<String>,
    /// False for a GitHub issue that is not on the system's project yet; a move adds it. Always true for Jira.
    pub in_project: bool,
    /// The ticket's page.
    pub url: String,
    pub fields: Vec<TicketField>,
}

/// A move a ticket can make now: a Jira transition, or another Status option of the GitHub project.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct TicketMove {
    pub id: String,
    pub name: String,
    /// The status the ticket lands in.
    pub to: String,
    /// How a picker shows it: `Start review → In Review` for Jira, `→ In Review` for GitHub.
    pub label: String,
}

impl TicketMove {
    /// A Jira transition: `Start review → In Review`.
    pub fn transition(id: String, name: String, to: String) -> TicketMove {
        let label = format!("{name} → {to}");
        TicketMove {
            id,
            name,
            to,
            label,
        }
    }

    /// A GitHub Status option: `→ In Review`.
    pub fn status(id: String, name: String) -> TicketMove {
        TicketMove {
            label: format!("→ {name}"),
            id,
            to: name.clone(),
            name,
        }
    }
}

/// Whether a system can use its tracker, as the change screens need it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct TicketSystemStatus {
    pub system: String,
    /// The tracker and its site, from the system's `tracker.json`.
    pub setup: TrackerSetup,
    /// Whether a token is kept for the site.
    pub has_token: bool,
}

/// What the change screens show of tickets for a repository.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct TicketStatus {
    /// The engineer's switch. Off: the screens show nothing of tickets.
    pub enabled: bool,
    /// Every system with a readable `tracker.json`. With tickets off no token is looked up, so `has_token` is false.
    pub systems: Vec<TicketSystemStatus>,
    /// The systems with no tracker yet, which the settings can give one.
    pub unconfigured: Vec<String>,
    /// A `tracker.json` that could not be read, one message each.
    pub problems: Vec<String>,
}

/// The tickets' standing in the repository at `root`: which systems have a tracker, and whether a token is kept
/// for each site. Reads no ticket and makes no request.
pub fn status(root: &Path, access: &Access) -> TicketStatus {
    let mut out = TicketStatus {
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
            Ok(Some(cfg)) => out.systems.push(TicketSystemStatus {
                has_token: access.enabled && access.token(cfg.kind(), cfg.host()).is_ok(),
                system,
                setup: cfg.setup(),
            }),
            Ok(None) => out.unconfigured.push(system),
            Err(e) => out.problems.push(e.to_string()),
        }
    }
    out
}

/// Sets `system`'s tracker and site in its `tracker.json` ([`config::save_setup`]), making the file the first
/// time, and answers the tickets' standing after. Writes a repository file only; nothing reaches a tracker.
pub fn save_setup(
    root: &Path,
    system: &str,
    setup: &TrackerSetup,
    access: &Access,
) -> Result<TicketStatus, TicketError> {
    config::save_setup(root, system, setup)?;
    Ok(status(root, access))
}

/// `system`'s tracker setup, refusing before anything is read when tickets are off.
pub fn setup(root: &Path, system: &str, access: &Access) -> Result<TrackerConfig, TicketError> {
    if !access.enabled {
        return Err(TicketError::Off);
    }
    config::load(root, system)?.ok_or_else(|| TicketError::NotConfigured {
        system: system.to_string(),
    })
}

/// Ticket `key` as `cfg`'s tracker writes it (`KATA-42`, `owner/repo#42`), or why `key` is not one.
pub fn ticket_key(cfg: &TrackerConfig, key: &str) -> Result<String, TicketError> {
    match cfg {
        TrackerConfig::Jira(_) => jira::ticket_key(key),
        TrackerConfig::GitHub(g) => github::issue_ref(g, key).map(|r| r.to_string()),
    }
}

/// Ticket `key` of `system`, with the fields its `tracker.json` maps.
pub fn ticket(
    root: &Path,
    system: &str,
    key: &str,
    access: &Access,
) -> Result<Ticket, TicketError> {
    match setup(root, system, access)? {
        TrackerConfig::Jira(cfg) => {
            let key = jira::ticket_key(key)?;
            jira::Client::connect(&cfg, access)?.ticket(&cfg, &key)
        }
        TrackerConfig::GitHub(cfg) => {
            let issue = github::issue_ref(&cfg, key)?;
            github::Client::connect(&cfg, access)?.ticket(&cfg, &issue)
        }
    }
}

/// The moves ticket `key` can make now.
pub fn moves(
    root: &Path,
    system: &str,
    key: &str,
    access: &Access,
) -> Result<Vec<TicketMove>, TicketError> {
    match setup(root, system, access)? {
        TrackerConfig::Jira(cfg) => {
            let key = jira::ticket_key(key)?;
            jira::Client::connect(&cfg, access)?.transitions(&key)
        }
        TrackerConfig::GitHub(cfg) => {
            let issue = github::issue_ref(&cfg, key)?;
            github::Client::connect(&cfg, access)?.moves(&cfg, &issue)
        }
    }
}

/// Moves ticket `key` with `id` (one of [`moves`]), filling the `tracker.json` defaults the move takes and the
/// ticket leaves empty, and answers the ticket as it reads after.
pub fn move_ticket(
    root: &Path,
    system: &str,
    key: &str,
    id: &str,
    access: &Access,
) -> Result<Ticket, TicketError> {
    match setup(root, system, access)? {
        TrackerConfig::Jira(cfg) => {
            let key = jira::ticket_key(key)?;
            let client = jira::Client::connect(&cfg, access)?;
            client.move_ticket(&cfg, &key, id)?;
            client.ticket(&cfg, &key)
        }
        TrackerConfig::GitHub(cfg) => {
            let issue = github::issue_ref(&cfg, key)?;
            let client = github::Client::connect(&cfg, access)?;
            client.move_ticket(&cfg, &issue, id)?;
            client.ticket(&cfg, &issue)
        }
    }
}

/// The account the token signs in as, to test a site's setup, with a warning when the token cannot make moves.
pub fn whoami(root: &Path, system: &str, access: &Access) -> Result<String, TicketError> {
    match setup(root, system, access)? {
        TrackerConfig::Jira(cfg) => jira::Client::connect(&cfg, access)?.myself(),
        TrackerConfig::GitHub(cfg) => github::Client::connect(&cfg, access)?.viewer(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn on() -> Access {
        Access::fixed(Some("dev@acme.test"), Some("t0k"))
    }

    #[test]
    fn a_ticket_is_read_with_its_mapped_fields_over_cloud() {
        let site = jira::fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        jira::fake::configure(dir.path(), "kata", &site);
        let t = ticket(dir.path(), "kata", "kata-42", &on()).unwrap();
        assert_eq!(t.summary, "Export to CSV");
        assert_eq!(t.description, "Admins need the table as a file.");
        assert_eq!(t.fields[0].text, "Rows keep their order");
        assert_eq!(t.tracker, TrackerKind::Jira);
        let seen = site.requests();
        let issue = seen
            .iter()
            .find(|r| r.path.starts_with("/rest/api/3/issue/KATA-42?"))
            .unwrap();
        assert!(issue.path.contains("customfield_10050"), "{}", issue.path);
        assert!(issue.auth.as_deref().unwrap().starts_with("Basic "));
        let st = status(dir.path(), &on());
        assert_eq!(
            st.systems[0].setup,
            TrackerSetup::Jira {
                host: site.host.clone(),
                project: Some("KATA".into())
            }
        );
        assert!(st.systems[0].has_token);
    }

    #[test]
    fn a_missing_ticket_is_named() {
        let site = jira::fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        jira::fake::configure(dir.path(), "kata", &site);
        let err = ticket(dir.path(), "kata", "KATA-404", &on()).unwrap_err();
        assert_eq!(
            err.to_string(),
            "Jira has no ticket KATA-404, or it is hidden from you"
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn no_token_means_no_request__2026_12_10_jira_tickets_r4_2() {
        let site = jira::fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        jira::fake::configure(dir.path(), "kata", &site);
        let err = ticket(
            dir.path(),
            "kata",
            "KATA-42",
            &Access::fixed(Some("dev@acme.test"), None),
        )
        .unwrap_err();
        assert!(matches!(err, TicketError::NoToken { .. }), "{err}");
        assert!(err.to_string().starts_with("no Jira token is saved for"));
        assert!(site.requests().is_empty());
    }

    #[test]
    fn a_move_posts_the_transition_with_the_defaults_it_accepts() {
        let site = jira::fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        jira::fake::configure(dir.path(), "kata", &site);
        let listed = moves(dir.path(), "kata", "KATA-42", &on()).unwrap();
        assert_eq!(
            listed.iter().map(|m| m.label.as_str()).collect::<Vec<_>>(),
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
        let site = jira::fake::cloud();
        let dir = tempfile::tempdir().unwrap();
        jira::fake::configure(dir.path(), "kata", &site);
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
        std::fs::write(
            sys.join("tracker.json"),
            r#"{"tracker":"jira","host":"http://127.0.0.1:9"}"#,
        )
        .unwrap();
        let err = ticket(dir.path(), "kata", "KATA-42", &Access::off()).unwrap_err();
        assert!(matches!(err, TicketError::Off), "{err}");
        assert_eq!(
            err.to_string(),
            "tickets are switched off; switch them on in Settings"
        );
        let off = status(dir.path(), &Access::off());
        assert!(!off.enabled);
        assert!(off.systems.iter().all(|s| !s.has_token));
    }

    #[test]
    #[allow(non_snake_case)]
    fn with_tickets_off_nothing_reaches_github__2026_12_11_github_project_tickets_r6_1() {
        let site = github::fake::board();
        let dir = tempfile::tempdir().unwrap();
        github::fake::configure(dir.path(), "kata", &site);
        for err in [
            ticket(dir.path(), "kata", "#42", &Access::off()).unwrap_err(),
            moves(dir.path(), "kata", "#42", &Access::off()).unwrap_err(),
            move_ticket(dir.path(), "kata", "#42", "opt-review", &Access::off()).unwrap_err(),
            whoami(dir.path(), "kata", &Access::off()).unwrap_err(),
        ] {
            assert!(matches!(err, TicketError::Off), "{err}");
        }
        assert!(site.requests().is_empty());
    }

    #[test]
    #[allow(non_snake_case)]
    fn no_github_token_means_no_request__2026_12_11_github_project_tickets_r4_2() {
        let site = github::fake::board();
        let dir = tempfile::tempdir().unwrap();
        github::fake::configure(dir.path(), "kata", &site);
        let err = ticket(dir.path(), "kata", "#42", &Access::fixed(None, None)).unwrap_err();
        assert_eq!(
            err.to_string(),
            format!(
                "no GitHub token is saved for {}: add one in Settings, or set KATA_GITHUB_TOKEN",
                site.host
            )
        );
        assert!(site.requests().is_empty());
    }

    #[test]
    fn a_github_system_shows_its_setup_in_the_status() {
        let site = github::fake::board();
        let dir = tempfile::tempdir().unwrap();
        github::fake::configure(dir.path(), "kata", &site);
        std::fs::create_dir_all(dir.path().join("intent/shop")).unwrap();
        let st = status(dir.path(), &Access::fixed(None, Some("t")));
        assert_eq!(st.unconfigured, ["shop"]);
        assert_eq!(
            st.systems[0].setup,
            TrackerSetup::GitHub {
                host: site.host.clone(),
                owner: "acme".into(),
                number: 3,
                repository: Some("acme/app".into()),
                status_field: None,
            }
        );
        assert!(st.systems[0].has_token);
    }

    fn github_on() -> (github::fake::Site, tempfile::TempDir) {
        let site = github::fake::board();
        let dir = tempfile::tempdir().unwrap();
        github::fake::configure(dir.path(), "kata", &site);
        (site, dir)
    }

    fn mutations(site: &github::fake::Site) -> Vec<serde_json::Value> {
        github::fake::graphql(site)
            .into_iter()
            .filter(|r| r["query"].as_str().unwrap().starts_with("mutation"))
            .map(|r| r["variables"].clone())
            .collect()
    }

    #[test]
    #[allow(non_snake_case)]
    fn an_issue_reads_with_its_status_on_the_project__2026_12_11_github_project_tickets_r2_2() {
        let (site, dir) = github_on();
        let t = ticket(dir.path(), "kata", "#42", &on()).unwrap();
        assert_eq!(t.tracker, TrackerKind::GitHub);
        assert_eq!(t.key, "acme/app#42");
        assert_eq!(t.summary, "Export to CSV");
        assert_eq!(t.description, "Admins need the table as a file.");
        assert_eq!(
            t.status.as_deref(),
            Some("In Progress"),
            "not the other project's"
        );
        assert!(t.in_project);
        assert_eq!(t.url, "https://github.com/acme/app/issues/42");
        assert_eq!(
            t.fields,
            vec![TicketField {
                heading: "Labels".into(),
                text: "ui".into()
            }]
        );
        let seen = site.requests();
        assert_eq!(seen[0].path, "/api/graphql");
        assert_eq!(seen[0].auth.as_deref(), Some("Bearer t0k"));
        assert_eq!(
            ticket_key(&config::load(dir.path(), "kata").unwrap().unwrap(), "42").unwrap(),
            "acme/app#42"
        );
        let err = ticket(dir.path(), "kata", "#404", &on()).unwrap_err();
        assert_eq!(
            err.to_string(),
            "GitHub has no ticket acme/app#404, or it is hidden from you"
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn an_issue_not_on_the_project_has_no_status__2026_12_11_github_project_tickets_r2_3() {
        let (_site, dir) = github_on();
        let t = ticket(dir.path(), "kata", "acme/app#7", &on()).unwrap();
        assert!(!t.in_project);
        assert_eq!(t.status, None);
    }

    #[test]
    #[allow(non_snake_case)]
    fn the_moves_are_the_other_status_options__2026_12_11_github_project_tickets_r3_1() {
        let (site, dir) = github_on();
        let listed = moves(dir.path(), "kata", "#42", &on()).unwrap();
        assert_eq!(
            listed.iter().map(|m| m.label.as_str()).collect::<Vec<_>>(),
            ["→ Todo", "→ In Review", "→ Done"]
        );
        assert_eq!(listed[1].id, "opt-review");
        assert_eq!(listed[1].to, "In Review");
        assert!(mutations(&site).is_empty());
        let off_board = moves(dir.path(), "kata", "#7", &on()).unwrap();
        assert_eq!(
            off_board.len(),
            4,
            "every status for an issue not on the project"
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_move_sets_the_status_and_fills_empty_defaults__2026_12_11_github_project_tickets_r3_2() {
        let (site, dir) = github_on();
        let after = move_ticket(dir.path(), "kata", "#42", "opt-review", &on()).unwrap();
        assert_eq!(after.key, "acme/app#42");
        // Status, then Size (empty, and its `on` names In Review); Points already holds 2.
        assert_eq!(
            mutations(&site),
            vec![
                json!({"project": "P3", "item": "item-42", "field": "F-status",
                       "value": {"singleSelectOptionId": "opt-review"}}),
                json!({"project": "P3", "item": "item-42", "field": "F-size",
                       "value": {"singleSelectOptionId": "size-m"}}),
            ]
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn an_issue_off_the_project_is_added_before_its_move__2026_12_11_github_project_tickets_r3_3() {
        let (site, dir) = github_on();
        move_ticket(dir.path(), "kata", "#7", "opt-done", &on()).unwrap();
        assert_eq!(
            mutations(&site),
            vec![
                json!({"project": "P3", "content": "I7"}),
                json!({"project": "P3", "item": "item-7", "field": "F-status",
                       "value": {"singleSelectOptionId": "opt-done"}}),
                json!({"project": "P3", "item": "item-7", "field": "F-points",
                       "value": {"number": 1.0}}),
            ]
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_status_no_longer_on_the_board_is_refused__2026_12_11_github_project_tickets_r3_4() {
        let (site, dir) = github_on();
        let err = move_ticket(dir.path(), "kata", "#42", "opt-gone", &on()).unwrap_err();
        assert_eq!(
            err.to_string(),
            "GitHub does not offer that move for acme/app#42 now"
        );
        assert!(mutations(&site).is_empty());
    }

    #[test]
    #[allow(non_snake_case)]
    fn who_am_i_warns_when_the_token_lacks_the_project_scope__2026_12_11_github_project_tickets_r4_3(
    ) {
        let (_site, dir) = github_on();
        let me = whoami(dir.path(), "kata", &on()).unwrap();
        assert_eq!(
            me,
            "octo (this token lacks the project scope, so moves will fail; add it to the token)"
        );
    }
}
