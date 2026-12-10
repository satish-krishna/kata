//! A Jira site on the loopback address for tests: canned answers by method and path, every request recorded.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

/// One request the fake site received.
#[derive(Clone, Debug)]
pub struct Seen {
    pub method: String,
    /// The path with its query.
    pub path: String,
    pub auth: Option<String>,
    pub body: String,
}

/// An answer: status and JSON body, for requests whose method matches and whose path starts with `prefix`.
pub struct Route {
    pub method: &'static str,
    pub prefix: String,
    pub status: u16,
    pub body: String,
}

pub fn route(method: &'static str, prefix: &str, status: u16, body: serde_json::Value) -> Route {
    Route {
        method,
        prefix: prefix.to_string(),
        status,
        body: if body.is_null() {
            String::new()
        } else {
            body.to_string()
        },
    }
}

pub struct Site {
    pub host: String,
    pub seen: Arc<Mutex<Vec<Seen>>>,
}

impl Site {
    /// Starts the site; the longest matching prefix answers, anything else is a 404.
    pub fn start(routes: Vec<Route>) -> Site {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let host = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                if reader.read_line(&mut line).is_err() || line.is_empty() {
                    continue;
                }
                let mut parts = line.split_whitespace();
                let method = parts.next().unwrap_or_default().to_string();
                let path = parts.next().unwrap_or_default().to_string();
                let (mut length, mut auth) = (0usize, None);
                loop {
                    let mut h = String::new();
                    if reader.read_line(&mut h).is_err() || h.trim().is_empty() {
                        break;
                    }
                    if let Some((k, v)) = h.split_once(':') {
                        match k.trim().to_ascii_lowercase().as_str() {
                            "content-length" => length = v.trim().parse().unwrap_or(0),
                            "authorization" => auth = Some(v.trim().to_string()),
                            _ => {}
                        }
                    }
                }
                let mut body = vec![0; length];
                let _ = reader.read_exact(&mut body);
                log.lock().unwrap().push(Seen {
                    method: method.clone(),
                    path: path.clone(),
                    auth,
                    body: String::from_utf8_lossy(&body).into_owned(),
                });
                let answer = routes
                    .iter()
                    .filter(|r| r.method == method && path.starts_with(&r.prefix))
                    .max_by_key(|r| r.prefix.len());
                let (status, text) = answer
                    .map(|r| (r.status, r.body.clone()))
                    .unwrap_or((404, String::new()));
                let reply = format!(
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}",
                    text.len()
                );
                let _ = stream.write_all(reply.as_bytes());
            }
        });
        Site { host, seen }
    }

    pub fn requests(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }
}

/// A Cloud site holding ticket KATA-42 (an Atlassian document description, acceptance criteria in a custom
/// field, no resolution, labels ["ui"]) with transitions "Start review" (21, accepts labels) and "Done" (31,
/// accepts resolution). KATA-404 is missing.
pub fn cloud() -> Site {
    use serde_json::json;
    Site::start(vec![
        route(
            "GET",
            "/rest/api/2/serverInfo",
            200,
            json!({"deploymentType": "Cloud"}),
        ),
        route(
            "GET",
            "/rest/api/3/field",
            200,
            json!([
                {"id": "customfield_10050", "name": "Acceptance criteria"},
                {"id": "labels", "name": "Labels"},
                {"id": "resolution", "name": "Resolution"}
            ]),
        ),
        route(
            "GET",
            "/rest/api/3/issue/KATA-42?",
            200,
            json!({"key": "KATA-42", "fields": {
                "summary": "Export to CSV",
                "description": {"type": "doc", "version": 1, "content": [
                    {"type": "paragraph", "content": [{"type": "text", "text": "Admins need the table as a file."}]}
                ]},
                "status": {"name": "In Progress"},
                "issuetype": {"name": "Story"},
                "customfield_10050": "Rows keep their order",
                "labels": ["ui"],
                "resolution": null
            }}),
        ),
        route(
            "GET",
            "/rest/api/3/issue/KATA-42/transitions",
            200,
            json!({"transitions": [
                {"id": "21", "name": "Start review", "to": {"name": "In Review"},
                 "fields": {"labels": {"schema": {"type": "array", "items": "string"}}}},
                {"id": "31", "name": "Done", "to": {"name": "Done"},
                 "fields": {"resolution": {"required": true, "schema": {"type": "resolution"}}}}
            ]}),
        ),
        route(
            "POST",
            "/rest/api/3/issue/KATA-42/transitions",
            204,
            serde_json::Value::Null,
        ),
        route(
            "GET",
            "/rest/api/3/issue/KATA-404",
            404,
            json!({"errorMessages": ["Issue does not exist or you do not have permission to see it."]}),
        ),
    ])
}

/// Writes `intent/<system>/jira.json` for `site` under `root`.
pub fn configure(root: &std::path::Path, system: &str, site: &Site) {
    let dir = root.join("intent").join(system);
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("jira.json"),
        serde_json::json!({
            "host": site.host,
            "project": "KATA",
            "fields": [
                {"field": "Acceptance criteria", "as": "Acceptance criteria"},
                {"field": "labels", "default": ["kata"]},
                {"field": "resolution", "default": "Done"}
            ]
        })
        .to_string(),
    )
    .unwrap();
}
