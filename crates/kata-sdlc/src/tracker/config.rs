//! A system's tracker, `intent/<system>/tracker.json`: Jira or GitHub Projects, never both, with the site, the
//! project and the ticket fields the team cares about. The repository holds it so the whole team shares it; the
//! switch, the Jira email and the tokens stay on the engineer's machine.
//!
//! A system set up before `tracker.json` existed has a `jira.json` (the Jira shape without the `tracker` line); it
//! reads as Jira until the next save, which writes `tracker.json` and removes it.

use super::TrackerKind;
use crate::repo::{is_folder_name, INTENT_DIR};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

/// The file's name under `intent/<system>/`.
pub const FILE: &str = "tracker.json";
/// The Jira-only file `tracker.json` replaces, still read when `tracker.json` is missing.
pub const LEGACY_JIRA_FILE: &str = "jira.json";
/// The GitHub a `tracker.json` with no `host` means.
pub const DEFAULT_GITHUB: &str = "https://github.com";
/// The single-select field a GitHub project keeps a ticket's status in, unless `statusField` names another.
pub const DEFAULT_STATUS_FIELD: &str = "Status";

/// Why a `tracker.json` could not be used.
#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("{} could not be read: {source}", path.display())]
    Read {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("{} is not valid: {source}", path.display())]
    Parse {
        path: PathBuf,
        source: serde_json::Error,
    },
    #[error("{}: \"tracker\" must be \"jira\" or \"github\", not {found:?}", path.display())]
    BadTracker { path: PathBuf, found: String },
    #[error("{}: host must be an https address, such as https://acme.atlassian.net, not {host:?}", path.display())]
    BadHost { path: PathBuf, host: String },
    #[error("{}: field {field:?} needs \"as\" (the heading its value gets) or \"default\" (the value a move fills in)", path.display())]
    FieldNeedsUse { path: PathBuf, field: String },
    #[error("{}: field {field:?} has \"on\", which only a GitHub tracker reads", path.display())]
    OnIsGitHubOnly { path: PathBuf, field: String },
    #[error("{}: {problem}", path.display())]
    BadGitHub { path: PathBuf, problem: String },
    #[error("{0:?} is not a system name")]
    BadSystem(String),
    #[error("{host:?} is not an https address, such as https://acme.atlassian.net")]
    BadSiteHost { host: String },
    #[error("{0:?} is not a Jira project key: use letters, digits and _, starting with a letter, such as KATA")]
    BadProject(String),
    #[error("{0}")]
    BadGitHubSetup(String),
    #[error("{} could not be written: {source}", path.display())]
    Write {
        path: PathBuf,
        source: std::io::Error,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawJira {
    #[serde(default)]
    #[allow(dead_code)]
    tracker: Option<String>,
    host: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    fields: Vec<RawField>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawGitHub {
    #[allow(dead_code)]
    tracker: String,
    #[serde(default)]
    host: Option<String>,
    project: RawProject,
    #[serde(default)]
    repository: Option<String>,
    #[serde(default, rename = "statusField")]
    status_field: Option<String>,
    #[serde(default)]
    fields: Vec<RawField>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawProject {
    owner: String,
    number: u32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawField {
    field: String,
    #[serde(default, rename = "as")]
    heading: Option<String>,
    #[serde(default)]
    default: Option<Value>,
    #[serde(default)]
    on: Vec<String>,
}

/// One ticket field the team names: brought into a change's text under `heading`, filled with `default` when a
/// move takes it and the ticket has no value, or both.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FieldRule {
    /// Jira: the field's id (`labels`, `customfield_10050`) or display name. GitHub: the project field's name, or
    /// `Labels`, `Assignees` or `Milestone` of the issue.
    pub field: String,
    pub heading: Option<String>,
    pub default: Option<Value>,
    /// GitHub only: the statuses whose moves fill the default. Empty means every move.
    pub on: Vec<String>,
}

/// A system's Jira.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JiraConfig {
    /// The site's address without a trailing slash: `https://acme.atlassian.net`.
    pub host: String,
    pub project: Option<String>,
    pub fields: Vec<FieldRule>,
}

/// A system's GitHub project.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitHubConfig {
    /// `https://github.com`, or a GitHub Enterprise Server's address.
    pub host: String,
    /// The user or organization that owns the project.
    pub owner: String,
    /// The project's number, as in its address.
    pub number: u32,
    /// `owner/name`: the repository of a short ref such as `#42`.
    pub repository: Option<String>,
    /// The single-select field a ticket's status lives in.
    pub status_field: String,
    pub fields: Vec<FieldRule>,
}

/// A system's tracker.
#[derive(Clone, Debug, PartialEq)]
pub enum TrackerConfig {
    Jira(JiraConfig),
    GitHub(GitHubConfig),
}

impl TrackerConfig {
    pub fn kind(&self) -> TrackerKind {
        match self {
            TrackerConfig::Jira(_) => TrackerKind::Jira,
            TrackerConfig::GitHub(_) => TrackerKind::GitHub,
        }
    }

    /// The site the token belongs to.
    pub fn host(&self) -> &str {
        match self {
            TrackerConfig::Jira(c) => &c.host,
            TrackerConfig::GitHub(c) => &c.host,
        }
    }

    /// The part the settings edit.
    pub fn setup(&self) -> TrackerSetup {
        match self {
            TrackerConfig::Jira(c) => TrackerSetup::Jira {
                host: c.host.clone(),
                project: c.project.clone(),
            },
            TrackerConfig::GitHub(c) => TrackerSetup::GitHub {
                host: c.host.clone(),
                owner: c.owner.clone(),
                number: c.number,
                repository: c.repository.clone(),
                status_field: (c.status_field != DEFAULT_STATUS_FIELD)
                    .then(|| c.status_field.clone()),
            },
        }
    }
}

/// A system's tracker and site, as the settings show and save them; the field rules are kept apart in the file.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "tracker")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum TrackerSetup {
    #[serde(rename = "jira")]
    Jira {
        host: String,
        project: Option<String>,
    },
    #[serde(rename = "github")]
    GitHub {
        host: String,
        owner: String,
        number: u32,
        repository: Option<String>,
        /// `None` means `Status`.
        #[serde(rename = "statusField")]
        status_field: Option<String>,
    },
}

/// The path of `system`'s `tracker.json` under `root`.
pub fn path(root: &Path, system: &str) -> PathBuf {
    root.join(INTENT_DIR).join(system).join(FILE)
}

fn legacy_path(root: &Path, system: &str) -> PathBuf {
    root.join(INTENT_DIR).join(system).join(LEGACY_JIRA_FILE)
}

/// `host` as Kata uses it: no trailing slash, https only. Plain http is allowed for the loopback address alone,
/// so the tests can run a local server.
pub fn normalize_host(host: &str) -> Option<String> {
    let host = host.trim().trim_end_matches('/');
    let rest = host
        .strip_prefix("https://")
        .or_else(|| host.strip_prefix("http://").filter(|r| is_loopback(r)))?;
    let authority = rest.split('/').next().unwrap_or_default();
    if authority.is_empty() || authority.contains(['@', ' ', '?', '#']) {
        return None;
    }
    Some(host.to_string())
}

fn is_loopback(rest: &str) -> bool {
    let authority = rest.split('/').next().unwrap_or_default();
    let name = authority.rsplit_once(':').map_or(authority, |(n, _)| n);
    name == "127.0.0.1" || name == "localhost"
}

/// Whether `name` can be a GitHub user or organization: letters, digits and single hyphens, up to 39.
pub fn is_github_owner(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 39
        && !name.starts_with('-')
        && !name.ends_with('-')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Whether `name` can be a GitHub repository name.
pub fn is_github_repo_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && name != "."
        && name != ".."
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// `owner/name` checked, or `None`.
pub fn github_repository(text: &str) -> Option<(String, String)> {
    let (owner, name) = text.trim().split_once('/')?;
    (is_github_owner(owner) && is_github_repo_name(name))
        .then(|| (owner.to_string(), name.to_string()))
}

/// `system`'s tracker, or `None` when it has neither a `tracker.json` nor a `jira.json`.
pub fn load(root: &Path, system: &str) -> Result<Option<TrackerConfig>, ConfigError> {
    if !is_folder_name(system) {
        return Err(ConfigError::BadSystem(system.to_string()));
    }
    let path = path(root, system);
    match std::fs::read_to_string(&path) {
        Ok(text) => return parse(&text, &path).map(Some),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(source) => return Err(ConfigError::Read { path, source }),
    }
    let legacy = legacy_path(root, system);
    match std::fs::read_to_string(&legacy) {
        Ok(text) => parse_jira(&text, &legacy).map(|c| Some(TrackerConfig::Jira(c))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(source) => Err(ConfigError::Read {
            path: legacy,
            source,
        }),
    }
}

/// Reads a `tracker.json` text; `path` names it in errors.
pub fn parse(text: &str, path: &Path) -> Result<TrackerConfig, ConfigError> {
    let value: Value = serde_json::from_str(text).map_err(|source| ConfigError::Parse {
        path: path.to_path_buf(),
        source,
    })?;
    match value.get("tracker").and_then(Value::as_str) {
        Some("jira") => parse_jira(text, path).map(TrackerConfig::Jira),
        Some("github") => parse_github(text, path).map(TrackerConfig::GitHub),
        other => Err(ConfigError::BadTracker {
            path: path.to_path_buf(),
            found: other.map_or_else(
                || {
                    value
                        .get("tracker")
                        .map_or("nothing".into(), Value::to_string)
                },
                str::to_string,
            ),
        }),
    }
}

fn rules(raw: Vec<RawField>, path: &Path, on_allowed: bool) -> Result<Vec<FieldRule>, ConfigError> {
    let mut fields = Vec::new();
    for f in raw {
        let heading = f
            .heading
            .map(|h| h.trim().to_string())
            .filter(|h| !h.is_empty());
        if heading.is_none() && f.default.is_none() {
            return Err(ConfigError::FieldNeedsUse {
                path: path.to_path_buf(),
                field: f.field,
            });
        }
        if !on_allowed && !f.on.is_empty() {
            return Err(ConfigError::OnIsGitHubOnly {
                path: path.to_path_buf(),
                field: f.field,
            });
        }
        fields.push(FieldRule {
            field: f.field.trim().to_string(),
            heading,
            default: f.default,
            on: f
                .on
                .into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
        });
    }
    Ok(fields)
}

fn parse_jira(text: &str, path: &Path) -> Result<JiraConfig, ConfigError> {
    let raw: RawJira = serde_json::from_str(text).map_err(|source| ConfigError::Parse {
        path: path.to_path_buf(),
        source,
    })?;
    let host = normalize_host(&raw.host).ok_or_else(|| ConfigError::BadHost {
        path: path.to_path_buf(),
        host: raw.host.clone(),
    })?;
    Ok(JiraConfig {
        host,
        project: raw
            .project
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty()),
        fields: rules(raw.fields, path, false)?,
    })
}

fn parse_github(text: &str, path: &Path) -> Result<GitHubConfig, ConfigError> {
    let raw: RawGitHub = serde_json::from_str(text).map_err(|source| ConfigError::Parse {
        path: path.to_path_buf(),
        source,
    })?;
    let given = raw.host.unwrap_or_else(|| DEFAULT_GITHUB.to_string());
    let host = normalize_host(&given).ok_or_else(|| ConfigError::BadHost {
        path: path.to_path_buf(),
        host: given.clone(),
    })?;
    let bad = |problem: String| ConfigError::BadGitHub {
        path: path.to_path_buf(),
        problem,
    };
    let owner = raw.project.owner.trim().to_string();
    if !is_github_owner(&owner) {
        return Err(bad(format!(
            "project owner {owner:?} is not a GitHub user or organization"
        )));
    }
    if raw.project.number == 0 {
        return Err(bad("project number must be 1 or more".into()));
    }
    let repository = raw
        .repository
        .map(|r| r.trim().to_string())
        .filter(|r| !r.is_empty());
    if let Some(r) = &repository {
        if github_repository(r).is_none() {
            return Err(bad(format!(
                "repository {r:?} is not owner/name, such as acme/app"
            )));
        }
    }
    let status_field = raw
        .status_field
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_STATUS_FIELD.to_string());
    Ok(GitHubConfig {
        host,
        owner,
        number: raw.project.number,
        repository,
        status_field,
        fields: rules(raw.fields, path, true)?,
    })
}

fn read_map(path: &Path) -> Result<Option<Map<String, Value>>, ConfigError> {
    match std::fs::read_to_string(path) {
        Ok(text) => serde_json::from_str::<Map<String, Value>>(&text)
            .map(Some)
            .map_err(|source| ConfigError::Parse {
                path: path.to_path_buf(),
                source,
            }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(source) => Err(ConfigError::Read {
            path: path.to_path_buf(),
            source,
        }),
    }
}

/// `setup` checked and tidied: hosts without their slash, a Jira project key in capitals, empty values out.
fn checked(setup: &TrackerSetup) -> Result<TrackerSetup, ConfigError> {
    let site = |host: &str| {
        normalize_host(host).ok_or_else(|| ConfigError::BadSiteHost {
            host: host.trim().to_string(),
        })
    };
    let blank = |s: &Option<String>| {
        s.as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };
    match setup {
        TrackerSetup::Jira { host, project } => {
            let project = blank(project).map(|p| p.to_ascii_uppercase());
            if let Some(p) = &project {
                let mut chars = p.chars();
                let first_ok = chars.next().is_some_and(|c| c.is_ascii_uppercase());
                if !first_ok
                    || !chars.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
                {
                    return Err(ConfigError::BadProject(p.clone()));
                }
            }
            Ok(TrackerSetup::Jira {
                host: site(host)?,
                project,
            })
        }
        TrackerSetup::GitHub {
            host,
            owner,
            number,
            repository,
            status_field,
        } => {
            let host = if host.trim().is_empty() {
                DEFAULT_GITHUB.to_string()
            } else {
                site(host)?
            };
            let owner = owner.trim().to_string();
            if !is_github_owner(&owner) {
                return Err(ConfigError::BadGitHubSetup(format!(
                    "{owner:?} is not a GitHub user or organization"
                )));
            }
            if *number == 0 {
                return Err(ConfigError::BadGitHubSetup(
                    "the project number must be 1 or more".into(),
                ));
            }
            let repository = blank(repository);
            if let Some(r) = &repository {
                if github_repository(r).is_none() {
                    return Err(ConfigError::BadGitHubSetup(format!(
                        "{r:?} is not a repository: write owner/name, such as acme/app"
                    )));
                }
            }
            Ok(TrackerSetup::GitHub {
                host,
                owner,
                number: *number,
                repository,
                status_field: blank(status_field).filter(|s| s != DEFAULT_STATUS_FIELD),
            })
        }
    }
}

/// Sets `system`'s tracker and site in its `tracker.json`, making the file when the system has none yet. Saving
/// the tracker the file already names keeps every other key, its `fields` included; saving the other tracker
/// starts the file afresh, since one tracker's fields mean nothing to the other. A `jira.json` the system still
/// has is read as the current setup and removed. Answers the tracker as it reads after; writes nothing when the
/// result would not read.
pub fn save_setup(
    root: &Path,
    system: &str,
    setup: &TrackerSetup,
) -> Result<TrackerConfig, ConfigError> {
    if !is_folder_name(system) || !root.join(INTENT_DIR).join(system).is_dir() {
        return Err(ConfigError::BadSystem(system.to_string()));
    }
    let setup = checked(setup)?;
    let path = path(root, system);
    let legacy = legacy_path(root, system);
    let current = match read_map(&path)? {
        Some(map) => Some(map),
        None => read_map(&legacy)?.map(|mut m| {
            m.insert("tracker".into(), Value::String("jira".into()));
            m
        }),
    };
    let kind = match &setup {
        TrackerSetup::Jira { .. } => "jira",
        TrackerSetup::GitHub { .. } => "github",
    };
    let mut doc = current
        .filter(|m| m.get("tracker").and_then(Value::as_str) == Some(kind))
        .unwrap_or_default();
    doc.insert("tracker".into(), Value::String(kind.into()));
    let mut put = |key: &str, value: Option<Value>| match value {
        Some(v) => doc.insert(key.into(), v),
        None => doc.remove(key),
    };
    match setup {
        TrackerSetup::Jira { host, project } => {
            put("host", Some(Value::String(host)));
            put("project", project.map(Value::String));
        }
        TrackerSetup::GitHub {
            host,
            owner,
            number,
            repository,
            status_field,
        } => {
            put("host", Some(Value::String(host)));
            put(
                "project",
                Some(serde_json::json!({ "owner": owner, "number": number })),
            );
            put("repository", repository.map(Value::String));
            put("statusField", status_field.map(Value::String));
        }
    }
    let mut text =
        serde_json::to_string_pretty(&Value::Object(doc)).expect("a JSON object serializes");
    text.push('\n');
    let cfg = parse(&text, &path)?;
    std::fs::write(&path, text).map_err(|source| ConfigError::Write {
        path: path.clone(),
        source,
    })?;
    if legacy.exists() {
        std::fs::remove_file(&legacy).map_err(|source| ConfigError::Write {
            path: legacy,
            source,
        })?;
    }
    Ok(cfg)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, file: &str, text: &str) {
        let dir = root.join("intent/kata");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(file), text).unwrap();
    }

    fn jira(host: &str, project: Option<&str>) -> TrackerSetup {
        TrackerSetup::Jira {
            host: host.into(),
            project: project.map(str::to_string),
        }
    }

    fn github(owner: &str, number: u32, repository: Option<&str>) -> TrackerSetup {
        TrackerSetup::GitHub {
            host: String::new(),
            owner: owner.into(),
            number,
            repository: repository.map(str::to_string),
            status_field: None,
        }
    }

    fn as_jira(cfg: TrackerConfig) -> JiraConfig {
        match cfg {
            TrackerConfig::Jira(c) => c,
            other => panic!("not Jira: {other:?}"),
        }
    }

    fn as_github(cfg: TrackerConfig) -> GitHubConfig {
        match cfg {
            TrackerConfig::GitHub(c) => c,
            other => panic!("not GitHub: {other:?}"),
        }
    }

    #[test]
    #[allow(non_snake_case)]
    fn the_engineer_sets_a_systems_site_for_the_first_time__2026_12_10_jira_tickets_r1_4() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("intent/kata")).unwrap();
        assert_eq!(load(dir.path(), "kata").unwrap(), None);
        let cfg = as_jira(
            save_setup(
                dir.path(),
                "kata",
                &jira(" https://acme.atlassian.net/ ", Some("kata")),
            )
            .unwrap(),
        );
        assert_eq!(cfg.host, "https://acme.atlassian.net");
        assert_eq!(cfg.project.as_deref(), Some("KATA"));
        assert_eq!(
            load(dir.path(), "kata").unwrap(),
            Some(TrackerConfig::Jira(cfg))
        );
        assert!(matches!(
            save_setup(dir.path(), "kata", &jira("acme.atlassian.net", None)),
            Err(ConfigError::BadSiteHost { .. })
        ));
        assert!(matches!(
            save_setup(
                dir.path(),
                "kata",
                &jira("https://acme.atlassian.net", Some("1st"))
            ),
            Err(ConfigError::BadProject(_))
        ));
        assert!(matches!(
            save_setup(
                dir.path(),
                "shop",
                &jira("https://acme.atlassian.net", None)
            ),
            Err(ConfigError::BadSystem(_))
        ));
    }

    #[test]
    #[allow(non_snake_case)]
    fn changing_the_site_keeps_the_fields__2026_12_10_jira_tickets_r1_5() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            FILE,
            r#"{"tracker":"jira","host":"https://old.atlassian.net","project":"OLD",
                "fields":[{"field":"labels","default":["kata"]}]}"#,
        );
        let cfg = as_jira(
            save_setup(
                dir.path(),
                "kata",
                &jira("https://jira.acme.test", Some("")),
            )
            .unwrap(),
        );
        assert_eq!(cfg.host, "https://jira.acme.test");
        assert_eq!(cfg.project, None);
        assert_eq!(cfg.fields.len(), 1);
        assert_eq!(cfg.fields[0].field, "labels");
        assert_eq!(
            load(dir.path(), "kata").unwrap(),
            Some(TrackerConfig::Jira(cfg))
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_system_with_a_jira_json_has_jira__2026_12_10_jira_tickets_r1_1() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            FILE,
            r#"{"tracker":"jira","host":"https://acme.atlassian.net/","project":"KATA",
                "fields":[{"field":"customfield_10050","as":"Acceptance criteria"},
                          {"field":"labels","default":["kata"]}]}"#,
        );
        let cfg = as_jira(load(dir.path(), "kata").unwrap().unwrap());
        assert_eq!(cfg.host, "https://acme.atlassian.net");
        assert_eq!(cfg.project.as_deref(), Some("KATA"));
        assert_eq!(cfg.fields[0].field, "customfield_10050");
        assert_eq!(
            cfg.fields[0].heading.as_deref(),
            Some("Acceptance criteria")
        );
        assert_eq!(cfg.fields[1].default, Some(serde_json::json!(["kata"])));
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_system_without_a_jira_json_has_no_jira__2026_12_10_jira_tickets_r1_2() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("intent/kata")).unwrap();
        assert_eq!(load(dir.path(), "kata").unwrap(), None);
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_field_entry_needs_a_mapping_or_a_default__2026_12_10_jira_tickets_r1_3() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            FILE,
            r#"{"tracker":"jira","host":"https://acme.atlassian.net","fields":[{"field":"labels"}]}"#,
        );
        let err = load(dir.path(), "kata").unwrap_err().to_string();
        assert!(err.contains("\"labels\""), "{err}");
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_systems_tracker_json_names_github__2026_12_11_github_project_tickets_r1_1() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            FILE,
            r#"{"tracker":"github","project":{"owner":"satish-krishna","number":3},
                "repository":"satish-krishna/kata",
                "fields":[{"field":"Priority","as":"Priority"},
                          {"field":"Size","default":"M","on":["In Progress"]}]}"#,
        );
        let cfg = as_github(load(dir.path(), "kata").unwrap().unwrap());
        assert_eq!(cfg.host, "https://github.com");
        assert_eq!(cfg.owner, "satish-krishna");
        assert_eq!(cfg.number, 3);
        assert_eq!(cfg.repository.as_deref(), Some("satish-krishna/kata"));
        assert_eq!(cfg.status_field, "Status");
        assert_eq!(cfg.fields[1].on, ["In Progress"]);
        // `on` belongs to GitHub; a tracker of an unknown kind is named.
        write(
            dir.path(),
            FILE,
            r#"{"tracker":"jira","host":"https://acme.atlassian.net","fields":[{"field":"labels","default":[],"on":["Done"]}]}"#,
        );
        assert!(matches!(
            load(dir.path(), "kata"),
            Err(ConfigError::OnIsGitHubOnly { .. })
        ));
        write(dir.path(), FILE, r#"{"tracker":"linear"}"#);
        let err = load(dir.path(), "kata").unwrap_err().to_string();
        assert!(err.contains("\"linear\""), "{err}");
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_leftover_jira_json_reads_as_jira_until_the_next_save__2026_12_11_github_project_tickets_r1_2(
    ) {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            LEGACY_JIRA_FILE,
            r#"{"host":"https://acme.atlassian.net","project":"KATA",
                "fields":[{"field":"labels","default":["kata"]}]}"#,
        );
        let cfg = as_jira(load(dir.path(), "kata").unwrap().unwrap());
        assert_eq!(cfg.project.as_deref(), Some("KATA"));
        let saved = as_jira(
            save_setup(
                dir.path(),
                "kata",
                &jira("https://acme.atlassian.net", Some("KATA")),
            )
            .unwrap(),
        );
        assert_eq!(saved.fields.len(), 1, "the fields come along");
        let sys = dir.path().join("intent/kata");
        assert!(!sys.join(LEGACY_JIRA_FILE).exists());
        let text = std::fs::read_to_string(sys.join(FILE)).unwrap();
        assert!(text.contains("\"tracker\": \"jira\""), "{text}");
    }

    #[test]
    #[allow(non_snake_case)]
    fn choosing_github_over_jira_switches_the_tracker__2026_12_11_github_project_tickets_r1_3() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            FILE,
            r#"{"tracker":"jira","host":"https://acme.atlassian.net","project":"KATA",
                "fields":[{"field":"labels","default":["kata"]}]}"#,
        );
        let cfg = as_github(
            save_setup(
                dir.path(),
                "kata",
                &github("satish-krishna", 3, Some("satish-krishna/kata")),
            )
            .unwrap(),
        );
        assert_eq!(cfg.host, DEFAULT_GITHUB);
        assert!(cfg.fields.is_empty(), "Jira's fields do not carry over");
        assert_eq!(
            load(dir.path(), "kata").unwrap(),
            Some(TrackerConfig::GitHub(cfg.clone()))
        );
        assert_eq!(
            TrackerConfig::GitHub(cfg).setup(),
            TrackerSetup::GitHub {
                host: DEFAULT_GITHUB.into(),
                owner: "satish-krishna".into(),
                number: 3,
                repository: Some("satish-krishna/kata".into()),
                status_field: None,
            }
        );
        // Saving GitHub again keeps GitHub's own fields.
        let mut doc: Value = serde_json::from_str(
            &std::fs::read_to_string(dir.path().join("intent/kata").join(FILE)).unwrap(),
        )
        .unwrap();
        doc["fields"] = serde_json::json!([{"field":"Size","default":"M"}]);
        write(dir.path(), FILE, &doc.to_string());
        let again =
            as_github(save_setup(dir.path(), "kata", &github("satish-krishna", 4, None)).unwrap());
        assert_eq!(again.number, 4);
        assert_eq!(again.repository, None);
        assert_eq!(again.fields.len(), 1);
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_bad_github_setup_is_refused_and_nothing_is_written__2026_12_11_github_project_tickets_r1_4(
    ) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("intent/kata")).unwrap();
        for bad in [
            github("-acme", 3, None),
            github("acme", 0, None),
            github("acme", 3, Some("acme")),
            github("acme", 3, Some("acme/../x")),
            TrackerSetup::GitHub {
                host: "http://ghe.acme.test".into(),
                owner: "acme".into(),
                number: 3,
                repository: None,
                status_field: None,
            },
        ] {
            assert!(save_setup(dir.path(), "kata", &bad).is_err(), "{bad:?}");
        }
        assert_eq!(load(dir.path(), "kata").unwrap(), None);
    }

    #[test]
    fn the_host_must_be_https() {
        assert_eq!(normalize_host("http://jira.acme.test"), None);
        assert_eq!(normalize_host("https://user@jira.acme.test"), None);
        assert_eq!(
            normalize_host(" https://jira.acme.test/jira/ ").as_deref(),
            Some("https://jira.acme.test/jira")
        );
        assert_eq!(
            normalize_host("http://127.0.0.1:8080").as_deref(),
            Some("http://127.0.0.1:8080")
        );
        assert!(load(Path::new("."), "../x").is_err());
    }
}
