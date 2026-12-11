//! GitHub Projects: an issue is the ticket, and where it stands is its Status option on the system's project
//! (Projects v2). Kata calls GitHub's GraphQL API with a Bearer token: `https://api.github.com/graphql` for
//! GitHub.com, `<host>/api/graphql` for GitHub Enterprise Server. A move sets the project's Status field to another
//! of its options, adding the issue to the project first when it is not there; the issue's open or closed state is
//! left alone.

#[cfg(test)]
pub(crate) mod fake;

use super::config::{github_repository, GitHubConfig, DEFAULT_GITHUB};
use super::{Access, Ticket, TicketError, TicketField, TicketMove, TrackerKind};
use serde_json::{json, Value};
use std::time::Duration;

const GITHUB: TrackerKind = TrackerKind::GitHub;

/// An issue, written `owner/repo#42`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IssueRef {
    pub owner: String,
    pub repo: String,
    pub number: u64,
}

impl std::fmt::Display for IssueRef {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}/{}#{}", self.owner, self.repo, self.number)
    }
}

/// `key` as an issue of `cfg`'s GitHub: `owner/repo#42`, the issue's address, or `#42` and `42` in `cfg`'s
/// `repository`.
pub fn issue_ref(cfg: &GitHubConfig, key: &str) -> Result<IssueRef, TicketError> {
    let text = key.trim();
    let bad = || TicketError::BadKey {
        tracker: GITHUB,
        key: text.to_string(),
    };
    let number = |n: &str| n.parse::<u64>().ok().filter(|n| *n > 0).ok_or_else(bad);
    let in_repo = |repo: &str, n: &str| -> Result<IssueRef, TicketError> {
        let (owner, repo) = github_repository(repo).ok_or_else(bad)?;
        Ok(IssueRef {
            owner,
            repo,
            number: number(n)?,
        })
    };
    let default_repo = || cfg.repository.as_deref().ok_or_else(bad);
    let prefix = format!("{}/", cfg.host);
    if let Some(path) = text.strip_prefix(&prefix) {
        // https://github.com/owner/repo/issues/42
        let parts: Vec<&str> = path.trim_end_matches('/').split('/').collect();
        return match parts.as_slice() {
            [owner, repo, "issues", n] => in_repo(&format!("{owner}/{repo}"), n),
            _ => Err(bad()),
        };
    }
    if let Some((repo, n)) = text.split_once('#') {
        if repo.is_empty() {
            return in_repo(default_repo()?, n);
        }
        return in_repo(repo, n);
    }
    if !text.is_empty() && text.chars().all(|c| c.is_ascii_digit()) {
        return in_repo(default_repo()?, text);
    }
    Err(bad())
}

/// The GraphQL address for a GitHub at `host`.
pub fn api_url(host: &str) -> String {
    if host == DEFAULT_GITHUB || host == "https://www.github.com" {
        "https://api.github.com/graphql".to_string()
    } else {
        format!("{host}/api/graphql")
    }
}

/// A field of the project and what it can hold.
#[derive(Clone, Debug, PartialEq)]
pub enum FieldKind {
    SingleSelect(Vec<(String, String)>),
    /// Iterations by id, title, start date (`YYYY-MM-DD`) and length in days.
    Iteration(Vec<Iteration>),
    Text,
    Number,
    Date,
    /// Title, assignees, labels and the other fields a move cannot set.
    Other,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Iteration {
    pub id: String,
    pub title: String,
    pub start: String,
    pub days: i64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ProjectField {
    pub id: String,
    pub name: String,
    pub kind: FieldKind,
}

/// A single select's options, by id and name.
pub type Options = [(String, String)];

/// The project as a move needs it.
#[derive(Clone, Debug, PartialEq)]
pub struct Project {
    pub id: String,
    pub fields: Vec<ProjectField>,
}

impl Project {
    fn field(&self, name: &str) -> Option<&ProjectField> {
        self.fields
            .iter()
            .find(|f| f.name.eq_ignore_ascii_case(name.trim()))
    }

    /// The status field's options, or why the project has none by `cfg`'s name.
    fn status_options<'a>(
        &'a self,
        cfg: &GitHubConfig,
    ) -> Result<(&'a ProjectField, &'a Options), TicketError> {
        match self.field(&cfg.status_field) {
            Some(
                f @ ProjectField {
                    kind: FieldKind::SingleSelect(options),
                    ..
                },
            ) => Ok((f, options)),
            _ => Err(TicketError::Board(format!(
                "GitHub project {}/{} has no single-select field {:?}; name its status field in tracker.json as \"statusField\"",
                cfg.owner, cfg.number, cfg.status_field
            ))),
        }
    }
}

/// One field value of the issue's project item: its field's name, its text and, for a single select, the option.
#[derive(Clone, Debug, PartialEq)]
pub struct ItemValue {
    pub field: String,
    pub text: String,
    pub option: Option<String>,
}

/// The issue as Kata reads it.
#[derive(Clone, Debug, PartialEq)]
pub struct Issue {
    pub id: String,
    pub title: String,
    pub body: String,
    pub url: String,
    pub labels: Vec<String>,
    pub assignees: Vec<String>,
    pub milestone: Option<String>,
    /// The issue's item on the system's project, with its values; `None` when it is not on the project.
    pub item: Option<(String, Vec<ItemValue>)>,
}

impl Issue {
    fn value(&self, field: &str) -> Option<&ItemValue> {
        self.item.as_ref().and_then(|(_, values)| {
            values
                .iter()
                .find(|v| v.field.eq_ignore_ascii_case(field.trim()))
        })
    }

    /// The text of a field a `tracker.json` rule names: the project field's, else the issue's labels, assignees or
    /// milestone.
    fn text(&self, field: &str) -> String {
        if let Some(v) = self.value(field) {
            return v.text.clone();
        }
        match field.trim().to_ascii_lowercase().as_str() {
            "labels" => self.labels.join(", "),
            "assignees" => self.assignees.join(", "),
            "milestone" => self.milestone.clone().unwrap_or_default(),
            _ => String::new(),
        }
    }
}

const ISSUE_QUERY: &str = "query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    issue(number: $number) {
      id title body url
      labels(first: 50) { nodes { name } }
      assignees(first: 20) { nodes { login } }
      milestone { title }
      projectItems(first: 50, includeArchived: false) { nodes {
        id
        project { number owner { ... on User { login } ... on Organization { login } } }
        fieldValues(first: 50) { nodes {
          ... on ProjectV2ItemFieldSingleSelectValue { name optionId field { ... on ProjectV2FieldCommon { name } } }
          ... on ProjectV2ItemFieldTextValue { text field { ... on ProjectV2FieldCommon { name } } }
          ... on ProjectV2ItemFieldNumberValue { number field { ... on ProjectV2FieldCommon { name } } }
          ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { name } } }
          ... on ProjectV2ItemFieldIterationValue { title field { ... on ProjectV2FieldCommon { name } } }
        } }
      } }
    }
  }
}";

const PROJECT_QUERY: &str = "query($owner: String!, $number: Int!) {
  repositoryOwner(login: $owner) {
    ... on User { projectV2(number: $number) { ...board } }
    ... on Organization { projectV2(number: $number) { ...board } }
  }
}
fragment board on ProjectV2 {
  id
  fields(first: 50) { nodes {
    ... on ProjectV2FieldCommon { id name dataType }
    ... on ProjectV2SingleSelectField { options { id name } }
    ... on ProjectV2IterationField { configuration { iterations { id title startDate duration } } }
  } }
}";

const ADD_ITEM: &str = "mutation($project: ID!, $content: ID!) {
  addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } }
}";

const SET_FIELD: &str = "mutation($project: ID!, $item: ID!, $field: ID!, $value: ProjectV2FieldValue!) {
  updateProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field, value: $value }) {
    projectV2Item { id }
  }
}";

const VIEWER: &str = "query { viewer { login } }";

fn str_at<'a>(v: &'a Value, path: &[&str]) -> Option<&'a str> {
    path.iter().try_fold(v, |v, k| v.get(k))?.as_str()
}

fn nodes<'a>(v: &'a Value, path: &[&str]) -> &'a [Value] {
    path.iter()
        .try_fold(v, |v, k| v.get(k))
        .and_then(|n| n.get("nodes"))
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
}

/// The issue in a `repository.issue` answer, with its item on `cfg`'s project.
pub fn read_issue(cfg: &GitHubConfig, issue: &Value) -> Issue {
    let item = nodes(issue, &["projectItems"]).iter().find(|item| {
        let project = item.get("project");
        let number = project
            .and_then(|p| p.get("number"))
            .and_then(Value::as_u64);
        let owner = project.and_then(|p| str_at(p, &["owner", "login"]));
        number == Some(u64::from(cfg.number))
            && owner.is_some_and(|o| o.eq_ignore_ascii_case(&cfg.owner))
    });
    let item = item.map(|item| {
        let values = nodes(item, &["fieldValues"])
            .iter()
            .filter_map(|v| {
                let field = str_at(v, &["field", "name"])?.to_string();
                let text = ["name", "text", "date", "title"]
                    .iter()
                    .find_map(|k| v.get(*k).and_then(Value::as_str).map(str::to_string))
                    .or_else(|| v.get("number").map(number_text))?;
                Some(ItemValue {
                    field,
                    text,
                    option: v
                        .get("optionId")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                })
            })
            .collect();
        (
            str_at(item, &["id"]).unwrap_or_default().to_string(),
            values,
        )
    });
    let names = |path: &str, key: &str| -> Vec<String> {
        nodes(issue, &[path])
            .iter()
            .filter_map(|n| n.get(key).and_then(Value::as_str).map(str::to_string))
            .collect()
    };
    Issue {
        id: str_at(issue, &["id"]).unwrap_or_default().to_string(),
        title: str_at(issue, &["title"]).unwrap_or_default().to_string(),
        body: str_at(issue, &["body"])
            .unwrap_or_default()
            .trim()
            .to_string(),
        url: str_at(issue, &["url"]).unwrap_or_default().to_string(),
        labels: names("labels", "name"),
        assignees: names("assignees", "login"),
        milestone: str_at(issue, &["milestone", "title"]).map(str::to_string),
        item,
    }
}

fn number_text(v: &Value) -> String {
    match v.as_f64() {
        Some(n) if n.fract() == 0.0 && n.abs() < 1e15 => format!("{}", n as i64),
        Some(n) => n.to_string(),
        None => String::new(),
    }
}

/// The project in a `projectV2` answer.
pub fn read_project(project: &Value) -> Project {
    let fields = nodes(project, &["fields"])
        .iter()
        .filter_map(|f| {
            let id = str_at(f, &["id"])?.to_string();
            let name = str_at(f, &["name"])?.to_string();
            let kind = match str_at(f, &["dataType"]).unwrap_or_default() {
                "SINGLE_SELECT" => FieldKind::SingleSelect(
                    f.get("options")
                        .and_then(Value::as_array)
                        .map(Vec::as_slice)
                        .unwrap_or_default()
                        .iter()
                        .filter_map(|o| {
                            Some((
                                str_at(o, &["id"])?.to_string(),
                                str_at(o, &["name"])?.to_string(),
                            ))
                        })
                        .collect(),
                ),
                "ITERATION" => FieldKind::Iteration(
                    f.get("configuration")
                        .and_then(|c| c.get("iterations"))
                        .and_then(Value::as_array)
                        .map(Vec::as_slice)
                        .unwrap_or_default()
                        .iter()
                        .filter_map(|i| {
                            Some(Iteration {
                                id: str_at(i, &["id"])?.to_string(),
                                title: str_at(i, &["title"])?.to_string(),
                                start: str_at(i, &["startDate"])?.to_string(),
                                days: i.get("duration").and_then(Value::as_i64)?,
                            })
                        })
                        .collect(),
                ),
                "TEXT" => FieldKind::Text,
                "NUMBER" => FieldKind::Number,
                "DATE" => FieldKind::Date,
                _ => FieldKind::Other,
            };
            Some(ProjectField { id, name, kind })
        })
        .collect();
    Project {
        id: str_at(project, &["id"]).unwrap_or_default().to_string(),
        fields,
    }
}

/// Days since 1970-01-01 of a `YYYY-MM-DD` date.
pub fn days_from_date(date: &str) -> Option<i64> {
    let mut parts = date.trim().splitn(3, '-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: i64 = parts.next()?.parse().ok()?;
    let d: i64 = parts.next()?.parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    // Howard Hinnant's days_from_civil.
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + doe - 719_468)
}

fn today() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| (d.as_secs() / 86_400) as i64)
        .unwrap_or_default()
}

/// The iteration `today` (days since 1970) falls in.
pub fn current_iteration(iterations: &[Iteration], today: i64) -> Option<&Iteration> {
    iterations.iter().find(|i| {
        days_from_date(&i.start).is_some_and(|start| start <= today && today < start + i.days)
    })
}

/// A default's value as `updateProjectV2ItemFieldValue` takes it for `field`, or why it cannot be.
pub fn field_value(field: &ProjectField, value: &Value, today: i64) -> Result<Value, String> {
    let text = match value {
        Value::String(s) => s.trim().to_string(),
        Value::Number(n) => n.to_string(),
        other => other.to_string(),
    };
    match &field.kind {
        FieldKind::SingleSelect(options) => options
            .iter()
            .find(|(_, name)| name.eq_ignore_ascii_case(&text))
            .map(|(id, _)| json!({ "singleSelectOptionId": id }))
            .ok_or_else(|| format!("has no option {text:?}")),
        FieldKind::Iteration(iterations) => {
            let found = if text.eq_ignore_ascii_case("@current") {
                current_iteration(iterations, today)
            } else {
                iterations
                    .iter()
                    .find(|i| i.title.eq_ignore_ascii_case(&text))
            };
            found
                .map(|i| json!({ "iterationId": i.id }))
                .ok_or_else(|| format!("has no iteration {text:?}"))
        }
        FieldKind::Text => Ok(json!({ "text": text })),
        FieldKind::Number => text
            .parse::<f64>()
            .map(|n| json!({ "number": n }))
            .map_err(|_| format!("takes a number, not {text:?}")),
        FieldKind::Date => days_from_date(&text)
            .map(|_| json!({ "date": text }))
            .ok_or_else(|| format!("takes a date written YYYY-MM-DD, not {text:?}")),
        FieldKind::Other => Err("cannot be set by a move".to_string()),
    }
}

/// The fields a move to `to` fills, as (field id, value): each `tracker.json` default whose `on` is empty or names
/// `to`, for a project field the issue leaves empty. The status field is the move's own and never a default's.
pub fn defaults_for_move(
    cfg: &GitHubConfig,
    project: &Project,
    issue: &Issue,
    to: &str,
    today: i64,
) -> Result<Vec<(String, Value)>, TicketError> {
    let mut out = Vec::new();
    for rule in &cfg.fields {
        let Some(default) = &rule.default else {
            continue;
        };
        if !rule.on.is_empty() && !rule.on.iter().any(|s| s.eq_ignore_ascii_case(to)) {
            continue;
        }
        if rule.field.eq_ignore_ascii_case(&cfg.status_field) {
            continue;
        }
        let Some(field) = project.field(&rule.field) else {
            return Err(TicketError::Board(format!(
                "GitHub project {}/{} has no field {:?} for the default in tracker.json",
                cfg.owner, cfg.number, rule.field
            )));
        };
        if issue
            .value(&field.name)
            .is_some_and(|v| !v.text.trim().is_empty())
        {
            continue;
        }
        let value = field_value(field, default, today).map_err(|why| {
            TicketError::Board(format!(
                "the default for {:?} in tracker.json does not fit GitHub project {}/{}: the field {why}",
                field.name, cfg.owner, cfg.number
            ))
        })?;
        out.push((field.id.clone(), value));
    }
    Ok(out)
}

/// A signed-in client for one GitHub.
pub struct Client {
    agent: ureq::Agent,
    host: String,
    api: String,
    auth: String,
}

fn agent() -> ureq::Agent {
    use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(30)))
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .into()
}

/// The error for a non-success answer, or for GraphQL `errors` in a success.
pub fn refusal(status: u16, host: &str, key: Option<&str>, body: &str) -> TicketError {
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    match status {
        401 => {
            return TicketError::Unauthorized {
                tracker: GITHUB,
                host: host.to_string(),
            }
        }
        403 => {
            return TicketError::Forbidden {
                tracker: GITHUB,
                host: host.to_string(),
            }
        }
        _ => {}
    }
    let errors = parsed
        .get("errors")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let kinds: Vec<&str> = errors
        .iter()
        .filter_map(|e| e.get("type").and_then(Value::as_str))
        .collect();
    if let Some(key) = key.filter(|_| kinds.contains(&"NOT_FOUND")) {
        return TicketError::NotFound {
            tracker: GITHUB,
            key: key.to_string(),
        };
    }
    if kinds
        .iter()
        .any(|k| matches!(*k, "FORBIDDEN" | "INSUFFICIENT_SCOPES"))
    {
        return TicketError::Forbidden {
            tracker: GITHUB,
            host: host.to_string(),
        };
    }
    let mut message: Vec<String> = errors
        .iter()
        .filter_map(|e| e.get("message").and_then(Value::as_str).map(str::to_string))
        .collect();
    if message.is_empty() {
        if let Some(m) = parsed.get("message").and_then(Value::as_str) {
            message.push(m.to_string());
        }
    }
    let message = if message.is_empty() {
        let short: String = body.trim().chars().take(200).collect();
        if short.is_empty() {
            "no reason given".to_string()
        } else {
            short
        }
    } else {
        message.join("; ")
    };
    TicketError::Refused {
        tracker: GITHUB,
        status,
        message,
    }
}

impl Client {
    /// Signs in to `cfg`'s GitHub with `access`'s token. Makes no request.
    pub fn connect(cfg: &GitHubConfig, access: &Access) -> Result<Client, TicketError> {
        let token = access.token(GITHUB, &cfg.host)?;
        Ok(Client {
            agent: agent(),
            host: cfg.host.clone(),
            api: api_url(&cfg.host),
            auth: format!("Bearer {token}"),
        })
    }

    /// Runs a GraphQL request; answers its `data` and the token's classic scopes, when GitHub names them.
    fn graphql(
        &self,
        query: &str,
        variables: Value,
        key: Option<&str>,
    ) -> Result<(Value, Option<String>), TicketError> {
        let mut resp = self
            .agent
            .post(&self.api)
            .header("Authorization", &self.auth)
            .header("Accept", "application/json")
            .header("User-Agent", "kata")
            .send_json(json!({ "query": query, "variables": variables }))
            .map_err(|e| TicketError::Network {
                host: self.host.clone(),
                reason: e.to_string(),
            })?;
        let status = resp.status().as_u16();
        let scopes = resp
            .headers()
            .get("x-oauth-scopes")
            .and_then(|v| v.to_str().ok())
            .map(str::to_string);
        let body = resp.body_mut().read_to_string().unwrap_or_default();
        if !(200..300).contains(&status) {
            return Err(refusal(status, &self.host, key, &body));
        }
        let parsed: Value = serde_json::from_str(&body).map_err(|e| TicketError::Unreadable {
            tracker: GITHUB,
            reason: e.to_string(),
        })?;
        if parsed
            .get("errors")
            .and_then(Value::as_array)
            .is_some_and(|e| !e.is_empty())
        {
            return Err(refusal(status, &self.host, key, &body));
        }
        Ok((parsed.get("data").cloned().unwrap_or(Value::Null), scopes))
    }

    fn issue(&self, cfg: &GitHubConfig, issue: &IssueRef) -> Result<Issue, TicketError> {
        let key = issue.to_string();
        let (data, _) = self.graphql(
            ISSUE_QUERY,
            json!({ "owner": issue.owner, "repo": issue.repo, "number": issue.number }),
            Some(&key),
        )?;
        let found = data
            .get("repository")
            .and_then(|r| r.get("issue"))
            .filter(|i| !i.is_null())
            .ok_or_else(|| TicketError::NotFound {
                tracker: GITHUB,
                key: key.clone(),
            })?;
        Ok(read_issue(cfg, found))
    }

    fn project(&self, cfg: &GitHubConfig) -> Result<Project, TicketError> {
        let (data, _) = self.graphql(
            PROJECT_QUERY,
            json!({ "owner": cfg.owner, "number": cfg.number }),
            None,
        )?;
        let project = data
            .get("repositoryOwner")
            .and_then(|o| o.get("projectV2"))
            .filter(|p| !p.is_null())
            .ok_or_else(|| {
                TicketError::Board(format!(
                    "GitHub has no project {}/{}, or it is hidden from this token",
                    cfg.owner, cfg.number
                ))
            })?;
        Ok(read_project(project))
    }

    /// Issue `issue` with the fields `cfg` maps and its Status on `cfg`'s project.
    pub fn ticket(&self, cfg: &GitHubConfig, issue: &IssueRef) -> Result<Ticket, TicketError> {
        let read = self.issue(cfg, issue)?;
        let fields = cfg
            .fields
            .iter()
            .filter_map(|r| {
                let heading = r.heading.clone()?;
                let text = read.text(&r.field);
                (!text.trim().is_empty()).then_some(TicketField { heading, text })
            })
            .collect();
        Ok(Ticket {
            tracker: GITHUB,
            key: issue.to_string(),
            summary: read.title.clone(),
            description: read.body.clone(),
            issue_type: None,
            status: read.value(&cfg.status_field).map(|v| v.text.clone()),
            in_project: read.item.is_some(),
            url: read.url.clone(),
            fields,
        })
    }

    /// Every Status option of the project but the one the issue has, in the board's order.
    pub fn moves(
        &self,
        cfg: &GitHubConfig,
        issue: &IssueRef,
    ) -> Result<Vec<TicketMove>, TicketError> {
        let project = self.project(cfg)?;
        let (_, options) = project.status_options(cfg)?;
        let read = self.issue(cfg, issue)?;
        let current = read.value(&cfg.status_field).and_then(|v| v.option.clone());
        Ok(options
            .iter()
            .filter(|(id, _)| Some(id) != current.as_ref())
            .map(|(id, name)| TicketMove::status(id.clone(), name.clone()))
            .collect())
    }

    /// Sets the issue's Status to option `option`, adding the issue to the project first when it is not there,
    /// then fills the defaults the move takes. Everything is checked before anything is written.
    pub fn move_ticket(
        &self,
        cfg: &GitHubConfig,
        issue: &IssueRef,
        option: &str,
    ) -> Result<(), TicketError> {
        let key = issue.to_string();
        let project = self.project(cfg)?;
        let (status, options) = project.status_options(cfg)?;
        let Some((_, to)) = options.iter().find(|(id, _)| id == option) else {
            return Err(TicketError::NotOffered {
                tracker: GITHUB,
                key,
            });
        };
        let read = self.issue(cfg, issue)?;
        let defaults = defaults_for_move(cfg, &project, &read, to, today())?;
        let item = match &read.item {
            Some((id, _)) => id.clone(),
            None => {
                let (data, _) = self.graphql(
                    ADD_ITEM,
                    json!({ "project": project.id, "content": read.id }),
                    Some(&key),
                )?;
                str_at(&data, &["addProjectV2ItemById", "item", "id"])
                    .ok_or_else(|| TicketError::Unreadable {
                        tracker: GITHUB,
                        reason: "the added item has no id".into(),
                    })?
                    .to_string()
            }
        };
        let mut sets = vec![(status.id.clone(), json!({ "singleSelectOptionId": option }))];
        sets.extend(defaults);
        for (field, value) in sets {
            self.graphql(
                SET_FIELD,
                json!({ "project": project.id, "item": item, "field": field, "value": value }),
                Some(&key),
            )?;
        }
        Ok(())
    }

    /// The login the token signs in as, with a warning when a classic token lacks the `project` scope.
    pub fn viewer(&self) -> Result<String, TicketError> {
        let (data, scopes) = self.graphql(VIEWER, json!({}), None)?;
        let login = str_at(&data, &["viewer", "login"])
            .unwrap_or("(no login)")
            .to_string();
        Ok(match scopes {
            Some(s) if !s.split(',').any(|x| x.trim() == "project") => format!(
                "{login} (this token lacks the project scope, so moves will fail; add it to the token)"
            ),
            _ => login,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tracker::config::FieldRule;

    fn cfg(repository: Option<&str>) -> GitHubConfig {
        GitHubConfig {
            host: DEFAULT_GITHUB.into(),
            owner: "acme".into(),
            number: 3,
            repository: repository.map(str::to_string),
            status_field: "Status".into(),
            fields: Vec::new(),
        }
    }

    #[test]
    #[allow(non_snake_case)]
    fn an_issue_is_named_in_full_or_in_the_systems_repository__2026_12_11_github_project_tickets_r2_1(
    ) {
        let with = cfg(Some("acme/app"));
        for key in [
            "#42",
            " 42 ",
            "acme/app#42",
            "https://github.com/acme/app/issues/42",
        ] {
            assert_eq!(
                issue_ref(&with, key).unwrap().to_string(),
                "acme/app#42",
                "{key}"
            );
        }
        assert_eq!(
            issue_ref(&with, "acme/web#7").unwrap().to_string(),
            "acme/web#7"
        );
        let without = cfg(None);
        let err = issue_ref(&without, "#42").unwrap_err();
        assert_eq!(
            err.to_string(),
            "\"#42\" is not a GitHub ticket, such as owner/repo#42"
        );
        for bad in [
            "",
            "acme/app#",
            "acme/app#0",
            "acme#4",
            "KATA-42",
            "acme/app#4x",
        ] {
            assert!(issue_ref(&with, bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    #[allow(non_snake_case)]
    fn github_com_and_enterprise_server_have_their_own_api__2026_12_11_github_project_tickets_r4_4()
    {
        assert_eq!(
            api_url("https://github.com"),
            "https://api.github.com/graphql"
        );
        assert_eq!(
            api_url("https://ghe.acme.test"),
            "https://ghe.acme.test/api/graphql"
        );
    }

    fn project() -> Project {
        Project {
            id: "P".into(),
            fields: vec![
                ProjectField {
                    id: "F-status".into(),
                    name: "Status".into(),
                    kind: FieldKind::SingleSelect(vec![("o1".into(), "Todo".into())]),
                },
                ProjectField {
                    id: "F-size".into(),
                    name: "Size".into(),
                    kind: FieldKind::SingleSelect(vec![
                        ("s".into(), "S".into()),
                        ("m".into(), "M".into()),
                    ]),
                },
                ProjectField {
                    id: "F-iter".into(),
                    name: "Iteration".into(),
                    kind: FieldKind::Iteration(vec![
                        Iteration {
                            id: "i1".into(),
                            title: "Sprint 1".into(),
                            start: "2026-12-01".into(),
                            days: 14,
                        },
                        Iteration {
                            id: "i2".into(),
                            title: "Sprint 2".into(),
                            start: "2026-12-15".into(),
                            days: 14,
                        },
                    ]),
                },
                ProjectField {
                    id: "F-pts".into(),
                    name: "Points".into(),
                    kind: FieldKind::Number,
                },
                ProjectField {
                    id: "F-note".into(),
                    name: "Note".into(),
                    kind: FieldKind::Text,
                },
            ],
        }
    }

    fn rule(field: &str, default: Value, on: &[&str]) -> FieldRule {
        FieldRule {
            field: field.into(),
            heading: None,
            default: Some(default),
            on: on.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn a_default_is_shaped_for_its_field() {
        let p = project();
        let today = days_from_date("2026-12-11").unwrap();
        let f = |name: &str| p.field(name).unwrap();
        assert_eq!(
            field_value(f("size"), &json!("m"), today).unwrap(),
            json!({"singleSelectOptionId": "m"})
        );
        assert_eq!(
            field_value(f("Iteration"), &json!("@current"), today).unwrap(),
            json!({"iterationId": "i1"})
        );
        assert_eq!(
            field_value(f("Iteration"), &json!("Sprint 2"), today).unwrap(),
            json!({"iterationId": "i2"})
        );
        assert_eq!(
            field_value(f("Points"), &json!(3), today).unwrap(),
            json!({"number": 3.0})
        );
        assert_eq!(
            field_value(f("Note"), &json!("from kata"), today).unwrap(),
            json!({"text": "from kata"})
        );
        assert!(field_value(f("Size"), &json!("XL"), today).is_err());
        assert!(field_value(f("Points"), &json!("lots"), today).is_err());
        assert_eq!(days_from_date("1970-01-01"), Some(0));
        assert_eq!(days_from_date("2000-03-01"), Some(11_017));
    }

    #[test]
    fn defaults_fill_only_empty_fields_on_the_moves_they_name() {
        let mut c = cfg(None);
        c.fields = vec![
            rule("Size", json!("M"), &["In Progress"]),
            rule("Points", json!(3), &[]),
            rule("Note", json!("x"), &[]),
            rule("Status", json!("Todo"), &[]),
        ];
        let issue = Issue {
            id: "I".into(),
            title: String::new(),
            body: String::new(),
            url: String::new(),
            labels: vec![],
            assignees: vec![],
            milestone: None,
            item: Some((
                "item".into(),
                vec![ItemValue {
                    field: "Note".into(),
                    text: "kept".into(),
                    option: None,
                }],
            )),
        };
        let today = 0;
        let done = defaults_for_move(&c, &project(), &issue, "Done", today).unwrap();
        assert_eq!(done, vec![("F-pts".into(), json!({"number": 3.0}))]);
        let started = defaults_for_move(&c, &project(), &issue, "in progress", today).unwrap();
        assert_eq!(
            started.iter().map(|(f, _)| f.as_str()).collect::<Vec<_>>(),
            ["F-size", "F-pts"]
        );
        c.fields.push(rule("Missing", json!("x"), &[]));
        let err = defaults_for_move(&c, &project(), &issue, "Done", today).unwrap_err();
        assert!(err.to_string().contains("no field \"Missing\""), "{err}");
    }

    #[test]
    fn graphql_errors_read_as_plain_words() {
        let h = "https://github.com";
        assert_eq!(
            refusal(
                200,
                h,
                Some("acme/app#404"),
                r#"{"errors":[{"type":"NOT_FOUND","message":"Could not resolve"}]}"#
            )
            .to_string(),
            "GitHub has no ticket acme/app#404, or it is hidden from you"
        );
        assert_eq!(
            refusal(401, h, None, "").to_string(),
            "GitHub refused the token for https://github.com"
        );
        assert_eq!(
            refusal(
                200,
                h,
                None,
                r#"{"errors":[{"type":"INSUFFICIENT_SCOPES","message":"x"}]}"#
            )
            .to_string(),
            "GitHub does not let this token do that on https://github.com"
        );
        assert_eq!(
            refusal(502, h, None, r#"{"message":"Bad gateway"}"#).to_string(),
            "GitHub answered 502: Bad gateway"
        );
    }
}
