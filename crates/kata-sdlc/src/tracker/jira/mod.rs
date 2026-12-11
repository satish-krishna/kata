//! Jira: the web API client for Cloud (REST v3, Basic `email:token`) or Data Center (REST v2, a Bearer personal
//! access token), told apart by asking the site. Only the site's own address is ever called, over https.

pub mod adf;
#[cfg(test)]
pub(crate) mod fake;
pub mod moves;

use super::config::JiraConfig;
use super::{Access, Ticket, TicketError, TicketField, TicketMove, TrackerKind};
use base64::Engine;
use moves::Default;
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

/// Which Jira a site runs.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Variant {
    Cloud,
    DataCenter,
}

impl Variant {
    /// From `serverInfo`'s `deploymentType`: `Cloud`, or `Server` / `DataCenter`.
    pub fn from_deployment(kind: &str) -> Variant {
        if kind.eq_ignore_ascii_case("cloud") {
            Variant::Cloud
        } else {
            Variant::DataCenter
        }
    }

    /// The REST API version Kata uses on it.
    pub fn api(self) -> &'static str {
        match self {
            Variant::Cloud => "3",
            Variant::DataCenter => "2",
        }
    }
}

/// The `Authorization` header for `variant`: Basic `email:token` on Cloud, Bearer on Data Center.
pub fn auth_header(
    variant: Variant,
    host: &str,
    email: Option<&str>,
    token: &str,
) -> Result<String, TicketError> {
    match variant {
        Variant::Cloud => {
            let email = email
                .map(str::trim)
                .filter(|e| !e.is_empty())
                .ok_or_else(|| TicketError::NoEmail {
                    host: host.to_string(),
                })?;
            let pair = format!("{email}:{token}");
            Ok(format!(
                "Basic {}",
                base64::engine::general_purpose::STANDARD.encode(pair)
            ))
        }
        Variant::DataCenter => Ok(format!("Bearer {token}")),
    }
}

/// The error for a non-success answer to a request about ticket `key` (if any).
pub fn refusal(status: u16, key: Option<&str>, host: &str, body: &str) -> TicketError {
    match status {
        401 => TicketError::Unauthorized {
            tracker: JIRA,
            host: host.to_string(),
        },
        403 => TicketError::Forbidden {
            tracker: JIRA,
            host: host.to_string(),
        },
        404 if key.is_some() => TicketError::NotFound {
            tracker: JIRA,
            key: key.unwrap_or_default().to_string(),
        },
        _ => TicketError::Refused {
            tracker: JIRA,
            status,
            message: jira_message(body),
        },
    }
}

/// Jira's own words from an error body: `errorMessages` and `errors`, else the start of the body.
fn jira_message(body: &str) -> String {
    let parsed: Option<Value> = serde_json::from_str(body).ok();
    let mut parts = Vec::new();
    if let Some(v) = &parsed {
        if let Some(list) = v.get("errorMessages").and_then(Value::as_array) {
            parts.extend(list.iter().filter_map(Value::as_str).map(str::to_string));
        }
        if let Some(map) = v.get("errors").and_then(Value::as_object) {
            parts.extend(
                map.iter()
                    .filter_map(|(k, m)| m.as_str().map(|m| format!("{k}: {m}"))),
            );
        }
    }
    if parts.is_empty() {
        let short: String = body.trim().chars().take(200).collect();
        if short.is_empty() {
            "no reason given".to_string()
        } else {
            short
        }
    } else {
        parts.join("; ")
    }
}

const JIRA: TrackerKind = TrackerKind::Jira;

/// A ticket key as Jira writes it (`KATA-42`), or why `key` is not one.
pub fn ticket_key(key: &str) -> Result<String, TicketError> {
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
        Err(TicketError::BadKey { tracker: JIRA, key })
    }
}

static VARIANTS: Mutex<Option<HashMap<String, Variant>>> = Mutex::new(None);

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

/// A signed-in client for one site.
pub struct Client {
    agent: ureq::Agent,
    host: String,
    variant: Variant,
    auth: String,
}

impl Client {
    /// Asks the site which Jira it runs (once per site and process) and signs in with `access`'s token.
    pub fn connect(cfg: &JiraConfig, access: &Access) -> Result<Client, TicketError> {
        let token = access.token(JIRA, &cfg.host)?;
        let agent = agent();
        let variant = detect(&agent, &cfg.host)?;
        let auth = auth_header(variant, &cfg.host, access.jira_email.as_deref(), &token)?;
        Ok(Client {
            agent,
            host: cfg.host.clone(),
            variant,
            auth,
        })
    }

    pub fn variant(&self) -> Variant {
        self.variant
    }

    fn url(&self, path: &str) -> String {
        format!("{}/rest/api/{}/{path}", self.host, self.variant.api())
    }

    fn network(&self, e: ureq::Error) -> TicketError {
        TicketError::Network {
            host: self.host.clone(),
            reason: e.to_string(),
        }
    }

    fn get(&self, path: &str, key: Option<&str>) -> Result<Value, TicketError> {
        let mut resp = self
            .agent
            .get(&self.url(path))
            .header("Authorization", &self.auth)
            .header("Accept", "application/json")
            .call()
            .map_err(|e| self.network(e))?;
        let status = resp.status().as_u16();
        let body = resp.body_mut().read_to_string().unwrap_or_default();
        if !(200..300).contains(&status) {
            return Err(refusal(status, key, &self.host, &body));
        }
        serde_json::from_str(&body).map_err(|e| TicketError::Unreadable {
            tracker: JIRA,
            reason: e.to_string(),
        })
    }

    fn post(&self, path: &str, key: Option<&str>, body: &Value) -> Result<(), TicketError> {
        let mut resp = self
            .agent
            .post(&self.url(path))
            .header("Authorization", &self.auth)
            .header("Accept", "application/json")
            .send_json(body)
            .map_err(|e| self.network(e))?;
        let status = resp.status().as_u16();
        if (200..300).contains(&status) {
            return Ok(());
        }
        let text = resp.body_mut().read_to_string().unwrap_or_default();
        Err(refusal(status, key, &self.host, &text))
    }

    /// The display name of the account the token signs in as.
    pub fn myself(&self) -> Result<String, TicketError> {
        let me = self.get("myself", None)?;
        Ok(me
            .get("displayName")
            .or_else(|| me.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("(no name)")
            .to_string())
    }

    /// Field ids by id and by display name (lower case), for the `tracker.json` rules.
    fn field_ids(&self, cfg: &JiraConfig) -> Result<HashMap<String, String>, TicketError> {
        let mut ids = HashMap::new();
        if cfg.fields.is_empty() {
            return Ok(ids);
        }
        let list = self.get("field", None)?;
        for f in list.as_array().map(Vec::as_slice).unwrap_or_default() {
            if let Some(id) = f.get("id").and_then(Value::as_str) {
                ids.insert(id.to_ascii_lowercase(), id.to_string());
                if let Some(name) = f.get("name").and_then(Value::as_str) {
                    ids.entry(name.to_ascii_lowercase())
                        .or_insert_with(|| id.to_string());
                }
            }
        }
        Ok(ids)
    }

    fn resolve(ids: &HashMap<String, String>, field: &str) -> String {
        ids.get(&field.to_ascii_lowercase())
            .cloned()
            .unwrap_or_else(|| field.to_string())
    }

    /// Ticket `key` with the fields `cfg` maps.
    pub fn ticket(&self, cfg: &JiraConfig, key: &str) -> Result<Ticket, TicketError> {
        let ids = self.field_ids(cfg)?;
        let mapped: Vec<(String, String)> = cfg
            .fields
            .iter()
            .filter_map(|r| {
                r.heading
                    .as_ref()
                    .map(|h| (Self::resolve(&ids, &r.field), h.clone()))
            })
            .collect();
        let mut wanted = vec!["summary", "description", "status", "issuetype"]
            .into_iter()
            .map(str::to_string)
            .collect::<Vec<_>>();
        wanted.extend(mapped.iter().map(|(id, _)| id.clone()));
        let issue = self.get(
            &format!("issue/{key}?fields={}", wanted.join(",")),
            Some(key),
        )?;
        Ok(read_ticket(&self.host, key, &issue, &mapped))
    }

    /// The moves Jira offers ticket `key` now.
    pub fn transitions(&self, key: &str) -> Result<Vec<TicketMove>, TicketError> {
        let answer = self.get(&format!("issue/{key}/transitions"), Some(key))?;
        Ok(read_transitions(&answer)
            .into_iter()
            .map(|(t, _)| t)
            .collect())
    }

    /// Moves ticket `key` with `transition`, filling the defaults it accepts and the ticket leaves empty.
    pub fn move_ticket(
        &self,
        cfg: &JiraConfig,
        key: &str,
        transition: &str,
    ) -> Result<(), TicketError> {
        let answer = self.get(
            &format!("issue/{key}/transitions?expand=transitions.fields"),
            Some(key),
        )?;
        let offered = read_transitions(&answer);
        let Some((_, accepted)) = offered.into_iter().find(|(t, _)| t.id == transition) else {
            return Err(TicketError::NotOffered {
                tracker: JIRA,
                key: key.to_string(),
            });
        };
        let ids = self.field_ids(cfg)?;
        let defaults: Vec<Default> = cfg
            .fields
            .iter()
            .filter_map(|r| {
                r.default.as_ref().map(|v| Default {
                    id: Self::resolve(&ids, &r.field),
                    value: v.clone(),
                })
            })
            .filter(|d| accepted.contains_key(&d.id))
            .collect();
        let fields = if defaults.is_empty() {
            Map::new()
        } else {
            let wanted: Vec<&str> = defaults.iter().map(|d| d.id.as_str()).collect();
            let issue = self.get(
                &format!("issue/{key}?fields={}", wanted.join(",")),
                Some(key),
            )?;
            let current = issue
                .get("fields")
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();
            moves::fields_for_move(&defaults, &accepted, &current)
        };
        self.post(
            &format!("issue/{key}/transitions"),
            Some(key),
            &transition_body(transition, fields),
        )
    }
}

/// The body of a transition request.
pub fn transition_body(transition: &str, fields: Map<String, Value>) -> Value {
    let mut body = serde_json::json!({ "transition": { "id": transition } });
    if !fields.is_empty() {
        body["fields"] = Value::Object(fields);
    }
    body
}

/// The transitions of a `/transitions` answer, each with the fields its screen accepts (by id).
pub fn read_transitions(answer: &Value) -> Vec<(TicketMove, Map<String, Value>)> {
    answer
        .get("transitions")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(|t| {
            let id = match t.get("id")? {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            let name = t.get("name").and_then(Value::as_str)?.to_string();
            let to = t
                .get("to")
                .and_then(|to| to.get("name"))
                .and_then(Value::as_str)
                .unwrap_or(&name)
                .to_string();
            let fields = t
                .get("fields")
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();
            Some((TicketMove::transition(id, name, to), fields))
        })
        .collect()
}

/// A ticket from an `/issue/<key>` answer; `mapped` pairs a field id with its heading.
pub fn read_ticket(host: &str, key: &str, issue: &Value, mapped: &[(String, String)]) -> Ticket {
    let fields = issue.get("fields").cloned().unwrap_or(Value::Null);
    let name = |f: &str| {
        fields
            .get(f)
            .and_then(|v| v.get("name"))
            .and_then(Value::as_str)
            .map(str::to_string)
    };
    let key = issue
        .get("key")
        .and_then(Value::as_str)
        .unwrap_or(key)
        .to_string();
    Ticket {
        tracker: JIRA,
        in_project: true,
        url: format!("{host}/browse/{key}"),
        summary: fields
            .get("summary")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        description: fields
            .get("description")
            .map(field_text)
            .unwrap_or_default(),
        issue_type: name("issuetype"),
        status: name("status"),
        fields: mapped
            .iter()
            .filter_map(|(id, heading)| {
                let text = fields.get(id).map(field_text).unwrap_or_default();
                (!text.trim().is_empty()).then(|| TicketField {
                    heading: heading.clone(),
                    text,
                })
            })
            .collect(),
        key,
    }
}

/// A field's value as text: rich text as Markdown, a list joined with commas, a named thing by its name.
pub fn field_text(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(s) => s.trim().to_string(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Array(list) => list
            .iter()
            .map(field_text)
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        Value::Object(o) => {
            if o.get("type").and_then(Value::as_str) == Some("doc") {
                return adf::to_markdown(value);
            }
            ["value", "name", "displayName", "key"]
                .iter()
                .find_map(|k| o.get(*k).and_then(Value::as_str))
                .unwrap_or_default()
                .to_string()
        }
    }
}

fn detect(agent: &ureq::Agent, host: &str) -> Result<Variant, TicketError> {
    if let Some(v) = VARIANTS
        .lock()
        .ok()
        .and_then(|m| m.as_ref().and_then(|m| m.get(host).copied()))
    {
        return Ok(v);
    }
    let mut resp = agent
        .get(&format!("{host}/rest/api/2/serverInfo"))
        .header("Accept", "application/json")
        .call()
        .map_err(|e| TicketError::Network {
            host: host.to_string(),
            reason: e.to_string(),
        })?;
    let body = resp.body_mut().read_to_string().unwrap_or_default();
    let variant = serde_json::from_str::<Value>(&body)
        .ok()
        .and_then(|v| {
            v.get("deploymentType")
                .and_then(Value::as_str)
                .map(Variant::from_deployment)
        })
        // A site that hides serverInfo from anonymous calls: Atlassian's own domain is Cloud.
        .unwrap_or_else(|| {
            if host.contains(".atlassian.net") || host.contains(".jira.com") {
                Variant::Cloud
            } else {
                Variant::DataCenter
            }
        });
    if let Ok(mut m) = VARIANTS.lock() {
        m.get_or_insert_with(HashMap::new)
            .insert(host.to_string(), variant);
    }
    Ok(variant)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;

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

    #[test]
    #[allow(non_snake_case)]
    fn the_sites_deployment_type_picks_the_api_and_the_sign_in__2026_12_10_jira_tickets_r2_1() {
        for (kind, api, auth) in [
            ("Cloud", "3", "Basic "),
            ("Server", "2", "Bearer "),
            ("DataCenter", "2", "Bearer "),
        ] {
            let v = Variant::from_deployment(kind);
            assert_eq!(v.api(), api, "{kind}");
            let header = auth_header(v, "https://h.test", Some("dev@acme.test"), "t0k").unwrap();
            assert!(header.starts_with(auth), "{kind}: {header}");
        }
        assert_eq!(
            auth_header(
                Variant::Cloud,
                "https://h.test",
                Some("dev@acme.test"),
                "t0k"
            )
            .unwrap(),
            format!(
                "Basic {}",
                base64::engine::general_purpose::STANDARD.encode("dev@acme.test:t0k")
            )
        );
        assert!(matches!(
            auth_header(Variant::Cloud, "https://h.test", None, "t0k"),
            Err(TicketError::NoEmail { .. })
        ));
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_refused_read_stops_with_jiras_reason__2026_12_10_jira_tickets_r4_1() {
        let host = "https://acme.atlassian.net";
        assert_eq!(
            refusal(404, Some("KATA-404"), host, "").to_string(),
            "Jira has no ticket KATA-404, or it is hidden from you"
        );
        assert_eq!(
            refusal(401, Some("KATA-404"), host, "").to_string(),
            "Jira refused the token for https://acme.atlassian.net"
        );
        assert_eq!(
            refusal(
                400,
                None,
                host,
                r#"{"errorMessages":["Bad"],"errors":{"resolution":"required"}}"#
            )
            .to_string(),
            "Jira answered 400: Bad; resolution: required"
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn the_moves_jira_offers_are_listed__2026_12_10_jira_tickets_r6_1() {
        let answer = json!({"transitions": [
            {"id": "21", "name": "Start review", "to": {"name": "In Review"}},
            {"id": "31", "name": "Done", "to": {"name": "Done"}, "fields": {"resolution": {"required": true}}}
        ]});
        let listed = read_transitions(&answer);
        let labels: Vec<String> = listed.iter().map(|(t, _)| t.label.clone()).collect();
        assert_eq!(labels, ["Start review → In Review", "Done → Done"]);
        assert!(listed[1].1.contains_key("resolution"));
    }

    #[test]
    fn a_ticket_reads_its_mapped_fields() {
        let issue = json!({"key": "KATA-42", "fields": {
            "summary": "Export to CSV",
            "description": "Plain wiki text",
            "status": {"name": "In Progress"},
            "issuetype": {"name": "Story"},
            "customfield_10050": "Rows keep their order",
            "customfield_10016": 3,
            "labels": []
        }});
        let t = read_ticket(
            "https://acme.atlassian.net",
            "KATA-42",
            &issue,
            &[
                ("customfield_10050".into(), "Acceptance criteria".into()),
                ("customfield_10016".into(), "Size".into()),
                ("labels".into(), "Labels".into()),
            ],
        );
        assert_eq!(t.url, "https://acme.atlassian.net/browse/KATA-42");
        assert_eq!(t.status.as_deref(), Some("In Progress"));
        assert_eq!(
            t.fields,
            vec![
                TicketField {
                    heading: "Acceptance criteria".into(),
                    text: "Rows keep their order".into()
                },
                TicketField {
                    heading: "Size".into(),
                    text: "3".into()
                },
            ]
        );
    }
}
