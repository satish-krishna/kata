//! A tracker site on the loopback address for tests: canned answers by method, path and words in the body, every
//! request recorded.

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

/// An answer: status, headers and JSON body, for requests whose method matches, whose path starts with `prefix`
/// and whose body holds every one of `needles`.
pub struct Route {
    pub method: &'static str,
    pub prefix: String,
    pub needles: Vec<String>,
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: String,
}

impl Route {
    /// Answers only requests whose body holds `needle` too.
    pub fn when(mut self, needle: &str) -> Route {
        self.needles.push(needle.to_string());
        self
    }

    /// Adds a header to the answer.
    pub fn header(mut self, name: &str, value: &str) -> Route {
        self.headers.push((name.to_string(), value.to_string()));
        self
    }
}

pub fn route(method: &'static str, prefix: &str, status: u16, body: serde_json::Value) -> Route {
    Route {
        method,
        prefix: prefix.to_string(),
        needles: Vec::new(),
        status,
        headers: Vec::new(),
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
    /// Starts the site; the longest matching prefix answers, then the route with the most needles, anything else is
    /// a 404.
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
                let body = String::from_utf8_lossy(&body).into_owned();
                log.lock().unwrap().push(Seen {
                    method: method.clone(),
                    path: path.clone(),
                    auth,
                    body: body.clone(),
                });
                // Needles match a JSON body in its compact form, however the client spaced it.
                let compact = serde_json::from_str::<serde_json::Value>(&body)
                    .map(|v| v.to_string())
                    .unwrap_or_else(|_| body.clone());
                let answer = routes
                    .iter()
                    .filter(|r| r.method == method && path.starts_with(&r.prefix))
                    .filter(|r| r.needles.iter().all(|n| compact.contains(n.as_str())))
                    .max_by_key(|r| (r.prefix.len(), r.needles.len()));
                let (status, text, headers) = answer
                    .map(|r| (r.status, r.body.clone(), r.headers.clone()))
                    .unwrap_or((404, String::new(), Vec::new()));
                let extra: String = headers
                    .iter()
                    .map(|(k, v)| format!("{k}: {v}\r\n"))
                    .collect();
                let reply = format!(
                    "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\n{extra}Content-Length: {}\r\nConnection: close\r\n\r\n{text}",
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
