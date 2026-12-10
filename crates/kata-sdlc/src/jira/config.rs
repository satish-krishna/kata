//! A system's Jira setup, `intent/<system>/jira.json`: the site, an optional project and the ticket fields the team
//! cares about. The repository holds it so the whole team shares it; the switch, the email and the token stay on
//! the engineer's machine.

use crate::repo::{is_folder_name, INTENT_DIR};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};

/// The file's name under `intent/<system>/`.
pub const FILE: &str = "jira.json";

/// Why a `jira.json` could not be used.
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
    #[error("{}: host must be an https address, such as https://acme.atlassian.net, not {host:?}", path.display())]
    BadHost { path: PathBuf, host: String },
    #[error("{}: field {field:?} needs \"as\" (the heading its value gets) or \"default\" (the value a move fills in)", path.display())]
    FieldNeedsUse { path: PathBuf, field: String },
    #[error("{0:?} is not a system name")]
    BadSystem(String),
    #[error("{host:?} is not an https address, such as https://acme.atlassian.net")]
    BadSiteHost { host: String },
    #[error("{0:?} is not a Jira project key: use letters, digits and _, starting with a letter, such as KATA")]
    BadProject(String),
    #[error("{} could not be written: {source}", path.display())]
    Write {
        path: PathBuf,
        source: std::io::Error,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Raw {
    host: String,
    #[serde(default)]
    project: Option<String>,
    #[serde(default)]
    fields: Vec<RawField>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawField {
    field: String,
    #[serde(default, rename = "as")]
    heading: Option<String>,
    #[serde(default)]
    default: Option<Value>,
}

/// One ticket field the team names: brought into a change's text under `heading`, filled with `default` when a
/// move accepts it and the ticket has no value, or both.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JiraFieldRule {
    /// The field's id (`labels`, `customfield_10050`) or its display name (`Story points`).
    pub field: String,
    pub heading: Option<String>,
    pub default: Option<Value>,
}

/// A system's Jira setup.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JiraConfig {
    /// The site's address without a trailing slash: `https://acme.atlassian.net`.
    pub host: String,
    pub project: Option<String>,
    pub fields: Vec<JiraFieldRule>,
}

/// The path of `system`'s `jira.json` under `root`.
pub fn path(root: &Path, system: &str) -> PathBuf {
    root.join(INTENT_DIR).join(system).join(FILE)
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

/// `system`'s Jira setup, or `None` when it has no `jira.json`.
pub fn load(root: &Path, system: &str) -> Result<Option<JiraConfig>, ConfigError> {
    if !is_folder_name(system) {
        return Err(ConfigError::BadSystem(system.to_string()));
    }
    let path = path(root, system);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(source) => return Err(ConfigError::Read { path, source }),
    };
    parse(&text, &path).map(Some)
}

/// Reads a `jira.json` text; `path` names it in errors.
pub fn parse(text: &str, path: &Path) -> Result<JiraConfig, ConfigError> {
    let raw: Raw = serde_json::from_str(text).map_err(|source| ConfigError::Parse {
        path: path.to_path_buf(),
        source,
    })?;
    let host = normalize_host(&raw.host).ok_or_else(|| ConfigError::BadHost {
        path: path.to_path_buf(),
        host: raw.host.clone(),
    })?;
    let mut fields = Vec::new();
    for f in raw.fields {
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
        fields.push(JiraFieldRule {
            field: f.field.trim().to_string(),
            heading,
            default: f.default,
        });
    }
    Ok(JiraConfig {
        host,
        project: raw
            .project
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty()),
        fields,
    })
}

/// Sets `system`'s Jira site and project in its `jira.json`, making the file when the system has none yet. Every
/// other key the file holds, its `fields` included, is kept. An empty `project` takes the project out. Answers the
/// setup as it reads after; writes nothing when the result would not read.
pub fn save_site(
    root: &Path,
    system: &str,
    host: &str,
    project: Option<&str>,
) -> Result<JiraConfig, ConfigError> {
    if !is_folder_name(system) || !root.join(INTENT_DIR).join(system).is_dir() {
        return Err(ConfigError::BadSystem(system.to_string()));
    }
    let site = normalize_host(host).ok_or_else(|| ConfigError::BadSiteHost {
        host: host.trim().to_string(),
    })?;
    let project = project
        .map(|p| p.trim().to_ascii_uppercase())
        .filter(|p| !p.is_empty());
    if let Some(p) = &project {
        let mut chars = p.chars();
        let first_ok = chars.next().is_some_and(|c| c.is_ascii_uppercase());
        if !first_ok || !chars.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_') {
            return Err(ConfigError::BadProject(p.clone()));
        }
    }
    let path = path(root, system);
    let mut doc = match std::fs::read_to_string(&path) {
        Ok(text) => {
            serde_json::from_str::<serde_json::Map<String, Value>>(&text).map_err(|source| {
                ConfigError::Parse {
                    path: path.clone(),
                    source,
                }
            })?
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => serde_json::Map::new(),
        Err(source) => return Err(ConfigError::Read { path, source }),
    };
    doc.insert("host".into(), Value::String(site));
    match project {
        Some(p) => doc.insert("project".into(), Value::String(p)),
        None => doc.remove("project"),
    };
    let mut text =
        serde_json::to_string_pretty(&Value::Object(doc)).expect("a JSON object serializes");
    text.push('\n');
    let cfg = parse(&text, &path)?;
    std::fs::write(&path, text).map_err(|source| ConfigError::Write { path, source })?;
    Ok(cfg)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, text: &str) {
        let dir = root.join("intent/kata");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(FILE), text).unwrap();
    }

    #[test]
    #[allow(non_snake_case)]
    fn the_engineer_sets_a_systems_site_for_the_first_time__2026_12_10_jira_tickets_r1_4() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("intent/kata")).unwrap();
        assert_eq!(load(dir.path(), "kata").unwrap(), None);
        let cfg = save_site(
            dir.path(),
            "kata",
            " https://acme.atlassian.net/ ",
            Some("kata"),
        )
        .unwrap();
        assert_eq!(cfg.host, "https://acme.atlassian.net");
        assert_eq!(cfg.project.as_deref(), Some("KATA"));
        assert_eq!(load(dir.path(), "kata").unwrap(), Some(cfg));
        assert!(matches!(
            save_site(dir.path(), "kata", "acme.atlassian.net", None),
            Err(ConfigError::BadSiteHost { .. })
        ));
        assert!(matches!(
            save_site(
                dir.path(),
                "kata",
                "https://acme.atlassian.net",
                Some("1st")
            ),
            Err(ConfigError::BadProject(_))
        ));
        assert!(matches!(
            save_site(dir.path(), "shop", "https://acme.atlassian.net", None),
            Err(ConfigError::BadSystem(_))
        ));
    }

    #[test]
    #[allow(non_snake_case)]
    fn changing_the_site_keeps_the_fields__2026_12_10_jira_tickets_r1_5() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            r#"{"host":"https://old.atlassian.net","project":"OLD",
                "fields":[{"field":"labels","default":["kata"]}]}"#,
        );
        let cfg = save_site(dir.path(), "kata", "https://jira.acme.test", Some("")).unwrap();
        assert_eq!(cfg.host, "https://jira.acme.test");
        assert_eq!(cfg.project, None);
        assert_eq!(cfg.fields.len(), 1);
        assert_eq!(cfg.fields[0].field, "labels");
        assert_eq!(load(dir.path(), "kata").unwrap(), Some(cfg));
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_system_with_a_jira_json_has_jira__2026_12_10_jira_tickets_r1_1() {
        let dir = tempfile::tempdir().unwrap();
        write(
            dir.path(),
            r#"{"host":"https://acme.atlassian.net/","project":"KATA",
                "fields":[{"field":"customfield_10050","as":"Acceptance criteria"},
                          {"field":"labels","default":["kata"]}]}"#,
        );
        let cfg = load(dir.path(), "kata").unwrap().unwrap();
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
            r#"{"host":"https://acme.atlassian.net","fields":[{"field":"labels"}]}"#,
        );
        let err = load(dir.path(), "kata").unwrap_err().to_string();
        assert!(err.contains("\"labels\""), "{err}");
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
