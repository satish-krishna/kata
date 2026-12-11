//! A GitHub on the loopback address for tests, answering GraphQL by the words in each request.

pub use crate::tracker::fake::*;
use serde_json::json;

/// Project acme/3 with a Status field (Todo, In Progress, In Review, Done), a Size single select and a Points
/// number. Issue acme/app#42 is on it at In Progress with labels ["ui"], Size empty and Points 2 (and on another
/// project too); acme/app#7 is on no project; acme/app#404 is missing. The token is a classic one without the
/// `project` scope.
pub fn board() -> Site {
    let field = |name: &str| json!({ "name": name });
    Site::start(vec![
        route("POST", "/api/graphql", 200, json!({"data": {"viewer": {"login": "octo"}}}))
            .when("viewer")
            .header("X-OAuth-Scopes", "repo, read:org"),
        route(
            "POST",
            "/api/graphql",
            200,
            json!({"data": {"repositoryOwner": {"projectV2": {"id": "P3", "fields": {"nodes": [
                {"id": "F-title", "name": "Title", "dataType": "TITLE"},
                {"id": "F-status", "name": "Status", "dataType": "SINGLE_SELECT", "options": [
                    {"id": "opt-todo", "name": "Todo"},
                    {"id": "opt-progress", "name": "In Progress"},
                    {"id": "opt-review", "name": "In Review"},
                    {"id": "opt-done", "name": "Done"}
                ]},
                {"id": "F-size", "name": "Size", "dataType": "SINGLE_SELECT", "options": [
                    {"id": "size-s", "name": "S"}, {"id": "size-m", "name": "M"}
                ]},
                {"id": "F-points", "name": "Points", "dataType": "NUMBER"}
            ]}}}}}),
        )
        .when("repositoryOwner"),
        route(
            "POST",
            "/api/graphql",
            200,
            json!({"data": {"repository": {"issue": {
                "id": "I42", "title": "Export to CSV", "body": "Admins need the table as a file.\n",
                "url": "https://github.com/acme/app/issues/42",
                "labels": {"nodes": [{"name": "ui"}]},
                "assignees": {"nodes": []},
                "milestone": null,
                "projectItems": {"nodes": [
                    {"id": "item-other", "project": {"number": 9, "owner": {"login": "other"}},
                     "fieldValues": {"nodes": [
                        {"name": "Done", "optionId": "x", "field": field("Status")}
                     ]}},
                    {"id": "item-42", "project": {"number": 3, "owner": {"login": "acme"}},
                     "fieldValues": {"nodes": [
                        {"text": "Export to CSV", "field": field("Title")},
                        {"name": "In Progress", "optionId": "opt-progress", "field": field("Status")},
                        {"number": 2.0, "field": field("Points")},
                        {}
                     ]}}
                ]}
            }}}}),
        )
        .when("projectItems")
        .when("\"number\":42"),
        route(
            "POST",
            "/api/graphql",
            200,
            json!({"data": {"repository": {"issue": {
                "id": "I7", "title": "Dark mode", "body": "", "url": "https://github.com/acme/app/issues/7",
                "labels": {"nodes": []}, "assignees": {"nodes": [{"login": "octo"}]},
                "milestone": {"title": "v5"}, "projectItems": {"nodes": []}
            }}}}),
        )
        .when("projectItems")
        .when("\"number\":7"),
        route(
            "POST",
            "/api/graphql",
            200,
            json!({"data": {"repository": {"issue": null}},
                   "errors": [{"type": "NOT_FOUND", "message": "Could not resolve to an Issue with the number of 404."}]}),
        )
        .when("projectItems")
        .when("\"number\":404"),
        route(
            "POST",
            "/api/graphql",
            200,
            json!({"data": {"addProjectV2ItemById": {"item": {"id": "item-7"}}}}),
        )
        .when("addProjectV2ItemById"),
        route(
            "POST",
            "/api/graphql",
            200,
            json!({"data": {"updateProjectV2ItemFieldValue": {"projectV2Item": {"id": "item"}}}}),
        )
        .when("updateProjectV2ItemFieldValue"),
    ])
}

/// Writes `intent/<system>/tracker.json` naming project acme/3 at `site` under `root`, repository acme/app, with
/// Size shown and filled with M on moves to In Review, Labels shown, and Points filled with 1 on every move.
pub fn configure(root: &std::path::Path, system: &str, site: &Site) {
    let dir = root.join("intent").join(system);
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("tracker.json"),
        json!({
            "tracker": "github",
            "host": site.host,
            "project": {"owner": "acme", "number": 3},
            "repository": "acme/app",
            "fields": [
                {"field": "Size", "as": "Size", "default": "M", "on": ["In Review"]},
                {"field": "Labels", "as": "Labels"},
                {"field": "Points", "default": 1}
            ]
        })
        .to_string(),
    )
    .unwrap();
}

/// The GraphQL requests the site saw, as JSON: `query` and `variables`.
pub fn graphql(site: &Site) -> Vec<serde_json::Value> {
    site.requests()
        .into_iter()
        .map(|r| serde_json::from_str(&r.body).unwrap())
        .collect()
}
