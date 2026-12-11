//! `kata changes` end to end: the JSON a host such as Dojo reads.
#![allow(clippy::disallowed_methods)]
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

fn kata(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_kata"))
        .arg("changes")
        .args(args)
        .output()
        .unwrap()
}

fn json(out: &Output) -> Value {
    assert!(
        out.status.success(),
        "exit {:?}, stderr: {}",
        out.status.code(),
        String::from_utf8_lossy(&out.stderr)
    );
    serde_json::from_slice(&out.stdout).unwrap()
}

fn git(dir: &Path, args: &[&str]) {
    let ok = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .status()
        .unwrap();
    assert!(ok.success(), "git {args:?}");
}

fn write(root: &Path, rel: &str, text: &str) {
    let path = root.join(rel);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

fn plugin() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/hoshin")
}

const INTENT: &str = "---
title: Greet visitors by name
system: demo
author: Pat Owner, Product Owner
date: 2026-12-01
status: draft
scope: greeter
---

# Intent: Greet visitors by name

## Problem

Every visitor sees the same greeting.

## Proposed outcome

1. A visitor who gave a name sees it.

## Affected users and systems

- Visitors.

## Constraints

- None beyond the name.

## Decisions

| # | Situation | Decision | What should happen |
|---|---|---|---|
| D1 | Spaces around the name | handle it | Trim them. |

## Open questions

None.
";

fn repo() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("greeter");
    std::fs::create_dir_all(&root).unwrap();
    git(&root, &["init", "-q", "-b", "main"]);
    git(&root, &["config", "user.name", "Test"]);
    git(&root, &["config", "user.email", "test@example.com"]);
    git(&root, &["config", "commit.gpgsign", "false"]);
    write(&root, "README.md", "greeter\n");
    write(&root, "intent/demo/greet-by-name/intent.md", INTENT);
    git(&root, &["add", "-A"]);
    git(&root, &["commit", "-q", "-m", "init"]);
    (dir, root)
}

#[test]
fn repo_lists_systems_and_changes() {
    let (_dir, root) = repo();
    let out = json(&kata(&["repo", root.join("intent").to_str().unwrap()]));
    assert_eq!(out["branch"], "main");
    let change = &out["systems"][0]["changes"][0];
    assert_eq!(out["systems"][0]["name"], "demo");
    assert_eq!(change["change"], "greet-by-name");
    assert_eq!(change["stage"], "intentDraft");
    assert_eq!(change["title"], "Greet visitors by name");
}

#[test]
fn show_and_set_walk_a_change_forward() {
    let (_dir, root) = repo();
    let root_s = root.to_str().unwrap();
    let shown = json(&kata(&["show", root_s, "demo", "greet-by-name"]));
    assert_eq!(shown["actions"][0], "acceptIntent");
    assert_eq!(
        shown["intentDocument"]["path"],
        "intent/demo/greet-by-name/intent.md"
    );

    let after = json(&kata(&[
        "set",
        root_s,
        "demo",
        "greet-by-name",
        "accept-intent",
    ]));
    assert_eq!(after["row"]["stage"], "readyForSpec");
    assert_eq!(after["intent"]["status"], "accepted");

    let refused = kata(&["set", root_s, "demo", "greet-by-name", "accept-intent"]);
    assert_eq!(refused.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&refused.stderr).contains("does not offer"));

    // The plan edits are words `set` takes too; this change stands before its spec, so neither is offered.
    for word in ["accept-plan", "reject-plan"] {
        let out = kata(&["set", root_s, "demo", "greet-by-name", word]);
        assert_eq!(out.status.code(), Some(1), "{word}");
        assert!(String::from_utf8_lossy(&out.stderr).contains("does not offer"));
    }
}

#[test]
fn runspec_composes_an_offered_run_and_refuses_another() {
    let (_dir, root) = repo();
    let root_s = root.to_str().unwrap();
    let request = r#"{"kind":"change","system":"demo","change":"greet-by-name","action":"reviseIntent","note":"Name the users."}"#;
    let spec = json(&kata(&["runspec", root_s, request]));
    assert_eq!(spec["name"], "hoshin/demo/greet-by-name/intent");
    assert!(spec["task"].as_str().unwrap().contains("/hoshin:intent"));
    assert_eq!(spec["permissions"]["mode"], "auto");

    let build = r#"{"kind":"change","system":"demo","change":"greet-by-name","action":"build"}"#;
    assert_eq!(kata(&["runspec", root_s, build]).status.code(), Some(1));
    assert_eq!(
        kata(&["runspec", root_s, "not json"]).status.code(),
        Some(2)
    );
}

#[test]
fn delete_removes_an_unbuilt_change_and_refuses_a_built_one() {
    let (_dir, root) = repo();
    let root_s = root.to_str().unwrap();
    write(&root, "intent/demo/started/intent.md", INTENT);
    write(
        &root,
        "intent/demo/started/build-log.jsonl",
        r#"{"at":"2026-12-03T10:00:00Z","task":"T1","title":"t","status":"planned","scenarios":[]}"#,
    );
    let listed = json(&kata(&["repo", root_s]));
    let rows = listed["systems"][0]["changes"].as_array().unwrap();
    let row = |name: &str| rows.iter().find(|r| r["change"] == name).unwrap().clone();
    assert_eq!(row("greet-by-name")["deletable"], true);
    assert_eq!(row("started")["deletable"], false);
    assert_eq!(row("started")["completed"], false);

    let refused = kata(&["delete", root_s, "demo", "started"]);
    assert_eq!(refused.status.code(), Some(1));
    assert!(root.join("intent/demo/started").exists());

    let after = json(&kata(&["delete", root_s, "demo", "greet-by-name"]));
    assert!(!root.join("intent/demo/greet-by-name").exists());
    let left: Vec<_> = after["systems"][0]["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["change"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(left, ["started"]);

    assert_eq!(
        kata(&["delete", root_s, "demo", "../demo"]).status.code(),
        Some(2)
    );
}

#[test]
fn a_bad_name_or_folder_exits_two() {
    let (_dir, root) = repo();
    let out = kata(&["show", root.to_str().unwrap(), "demo", "../demo"]);
    assert_eq!(out.status.code(), Some(2));
    let outside = tempfile::tempdir().unwrap();
    assert_eq!(
        kata(&["repo", outside.path().to_str().unwrap()])
            .status
            .code(),
        Some(2)
    );
}

#[test]
fn check_runs_the_plugin_checks() {
    let (_dir, root) = repo();
    let plugin = plugin();
    let out = json(&kata(&[
        "check",
        root.to_str().unwrap(),
        "demo",
        "greet-by-name",
        "--plugin",
        plugin.to_str().unwrap(),
    ]));
    assert_eq!(out[0]["check"], "intent");
    assert_eq!(out[0]["outcome"]["kind"], "passed", "{out}");
}

#[test]
fn ready_reads_the_plugin_version() {
    let plugin = plugin();
    let out = json(&kata(&["ready", "--plugin", plugin.to_str().unwrap()]));
    assert_eq!(out["kind"], "ready", "{out}");
    assert_eq!(out["version"], "3.0.2");
}

#[test]
fn context_reads_a_systems_knowledge_and_diff_reads_the_branch() {
    let (_dir, root) = repo();
    write(
        &root,
        "intent/demo/context/greeter/overview.md",
        "---\nsystem: demo\nrepository: greeter\n---\n# Context: greeter\n",
    );
    write(&root, "intent/demo/context/greeter/rules.md", "# Rules\n");
    write(&root, "intent/demo/policies.md", "# Policies\n");
    let root_s = root.to_str().unwrap();
    let all = json(&kata(&["context", root_s]));
    assert_eq!(all[0]["system"], "demo");
    let k = &all[0];
    assert_eq!(k["policies"]["path"], "intent/demo/policies.md");
    assert_eq!(k["repositories"][0]["context"]["repository"], "greeter");
    assert_eq!(k["repositories"][0]["files"][1]["name"], "rules.md");
    assert_eq!(k["repositories"][0]["files"][1]["kind"], "markdown");

    git(&root, &["switch", "-q", "-c", "greet"]);
    write(&root, "src/greet.txt", "hello\n");
    let d = json(&kata(&["diff", root_s, "demo", "greet-by-name"]));
    assert_eq!(d["branch"], "greet");
    assert_eq!(d["baseBranch"], "main");
    let greet = d["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["path"] == "src/greet.txt")
        .unwrap();
    assert_eq!(greet["status"], "added");
    assert_eq!(greet["uncommitted"], true);
    assert_eq!(greet["hunks"][0]["lines"][0]["text"], "hello");

    let missing = kata(&["diff", root_s, "demo", "missing"]);
    assert_eq!(missing.status.code(), Some(2));
}

/// A Data Center site on the loopback address that answers serverInfo and ticket KATA-42.
fn jira_site() -> String {
    use std::io::{BufRead, BufReader, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let host = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut stream = stream;
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap_or_default();
            let mut auth = String::new();
            loop {
                let mut h = String::new();
                if reader.read_line(&mut h).unwrap_or(0) == 0 || h.trim().is_empty() {
                    break;
                }
                if h.to_ascii_lowercase().starts_with("authorization:") {
                    auth = h[14..].trim().to_string();
                }
            }
            let path = line.split_whitespace().nth(1).unwrap_or_default();
            let (status, body) = if path.starts_with("/rest/api/2/serverInfo") {
                (200, r#"{"deploymentType":"DataCenter"}"#.to_string())
            } else if path.starts_with("/rest/api/2/issue/KATA-42?") && auth == "Bearer t0k" {
                (
                    200,
                    r#"{"key":"KATA-42","fields":{"summary":"Export to CSV","description":"h2. Why","status":{"name":"In Progress"},"issuetype":{"name":"Story"}}}"#
                        .to_string(),
                )
            } else {
                (401, String::new())
            };
            let reply = format!(
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(reply.as_bytes());
        }
    });
    host
}

#[test]
#[allow(non_snake_case)]
fn kata_changes_ticket_show_prints_the_ticket_as_json__2026_12_10_jira_tickets_r8_1() {
    let (_dir, root) = repo();
    let host = jira_site();
    write(
        &root,
        "intent/demo/jira.json",
        &format!(r#"{{"host":"{host}","project":"KATA"}}"#),
    );
    let run = |enabled: &str| {
        Command::new(env!("CARGO_BIN_EXE_kata"))
            .args([
                "changes",
                "ticket",
                "show",
                root.to_str().unwrap(),
                "demo",
                "KATA-42",
            ])
            .env("KATA_TICKETS_ENABLED", enabled)
            .env("KATA_JIRA_TOKEN", "t0k")
            .output()
            .unwrap()
    };
    let shown = json(&run("1"));
    assert_eq!(shown["key"], "KATA-42");
    assert_eq!(shown["summary"], "Export to CSV");
    assert_eq!(shown["status"], "In Progress");
    assert_eq!(shown["url"], format!("{host}/browse/KATA-42"));
    assert!(!String::from_utf8_lossy(&run("1").stdout).contains("t0k"));

    let off = run("0");
    assert_eq!(off.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&off.stderr).contains("tickets are switched off"));
}

/// A GitHub on the loopback address whose project acme/3 has Status options Todo and Done, and whose issue
/// acme/app#42 sits at Todo. Answers 401 to any token but `t0k`.
fn github_site() -> String {
    use std::io::{BufRead, BufReader, Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let host = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut stream = stream;
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap_or_default();
            let (mut auth, mut length) = (String::new(), 0usize);
            loop {
                let mut h = String::new();
                if reader.read_line(&mut h).unwrap_or(0) == 0 || h.trim().is_empty() {
                    break;
                }
                let lower = h.to_ascii_lowercase();
                if lower.starts_with("authorization:") {
                    auth = h[14..].trim().to_string();
                } else if lower.starts_with("content-length:") {
                    length = h[15..].trim().parse().unwrap_or(0);
                }
            }
            let mut body = vec![0; length];
            let _ = reader.read_exact(&mut body);
            let body = String::from_utf8_lossy(&body);
            let (status, answer) = if auth != "Bearer t0k" {
                (401, String::new())
            } else if body.contains("repositoryOwner") {
                (
                    200,
                    r#"{"data":{"repositoryOwner":{"projectV2":{"id":"P3","fields":{"nodes":[
                        {"id":"F-status","name":"Status","dataType":"SINGLE_SELECT",
                         "options":[{"id":"opt-todo","name":"Todo"},{"id":"opt-done","name":"Done"}]}]}}}}}"#
                        .to_string(),
                )
            } else if body.contains("projectItems") {
                (
                    200,
                    r#"{"data":{"repository":{"issue":{"id":"I42","title":"Export to CSV","body":"","url":"https://github.com/acme/app/issues/42",
                        "labels":{"nodes":[]},"assignees":{"nodes":[]},"milestone":null,
                        "projectItems":{"nodes":[{"id":"item-42","project":{"number":3,"owner":{"login":"acme"}},
                        "fieldValues":{"nodes":[{"name":"Todo","optionId":"opt-todo","field":{"name":"Status"}}]}}]}}}}}"#
                        .to_string(),
                )
            } else {
                (400, r#"{"message":"unexpected"}"#.to_string())
            };
            let reply = format!(
                "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                answer.len()
            );
            let _ = stream.write_all(reply.as_bytes());
        }
    });
    host
}

#[test]
#[allow(non_snake_case)]
fn kata_changes_ticket_moves_prints_the_github_moves_as_json__2026_12_11_github_project_tickets_r6_2(
) {
    let (_dir, root) = repo();
    let host = github_site();
    let root_s = root.to_str().unwrap();
    let ticket = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_kata"))
            .args(["changes", "ticket"])
            .args(args)
            .env("KATA_TICKETS_ENABLED", "1")
            .env("KATA_GITHUB_TOKEN", "t0k")
            .env_remove("GITHUB_TOKEN")
            .output()
            .unwrap()
    };
    let setup = format!(
        r#"{{"tracker":"github","host":"{host}","owner":"acme","number":3,"repository":"acme/app","statusField":null}}"#
    );
    let status = json(&ticket(&["setup", root_s, "demo", &setup]));
    assert_eq!(status["systems"][0]["setup"]["tracker"], "github");
    assert_eq!(status["systems"][0]["setup"]["owner"], "acme");
    assert_eq!(status["systems"][0]["hasToken"], true);
    let tracker_json = std::fs::read_to_string(root.join("intent/demo/tracker.json")).unwrap();
    assert!(tracker_json.contains("\"github\""), "{tracker_json}");

    let moves = json(&ticket(&["moves", root_s, "demo", "#42"]));
    assert_eq!(
        moves,
        serde_json::json!([{"id": "opt-done", "name": "Done", "to": "Done", "label": "→ Done"}])
    );
    let shown = json(&ticket(&["show", root_s, "demo", "42"]));
    assert_eq!(shown["key"], "acme/app#42");
    assert_eq!(shown["tracker"], "github");
    assert_eq!(shown["status"], "Todo");
    assert_eq!(shown["inProject"], true);

    let bad = ticket(&[
        "setup",
        root_s,
        "demo",
        r#"{"tracker":"github","host":"","owner":"-x","number":3,"repository":null,"statusField":null}"#,
    ]);
    assert_eq!(bad.status.code(), Some(2));
}
