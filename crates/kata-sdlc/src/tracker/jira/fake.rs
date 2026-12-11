//! A Jira site on the loopback address for tests.

pub use crate::tracker::fake::*;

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

/// Writes `intent/<system>/tracker.json` naming Jira at `site` under `root`.
pub fn configure(root: &std::path::Path, system: &str, site: &Site) {
    let dir = root.join("intent").join(system);
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("tracker.json"),
        serde_json::json!({
            "tracker": "jira",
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
