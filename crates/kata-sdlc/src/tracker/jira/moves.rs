//! Which fields a move fills: a `tracker.json` default goes in only when the chosen transition's screen accepts the
//! field and the ticket has no value for it. A default never overwrites.

use serde_json::{Map, Value};

/// A default by the field's id, once its name is resolved.
#[derive(Clone, Debug, PartialEq)]
pub struct Default {
    pub id: String,
    pub value: Value,
}

/// Whether a ticket's field value counts as empty.
pub fn is_empty(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => s.trim().is_empty(),
        Some(Value::Array(a)) => a.is_empty(),
        Some(Value::Object(o)) => o.is_empty(),
        Some(_) => false,
    }
}

/// The `fields` of a transition request: each default whose field `accepted` (the transition's `fields`, by id,
/// each with its `schema`) holds and `current` (the ticket's values, by id) leaves empty, shaped for its schema.
pub fn fields_for_move(
    defaults: &[Default],
    accepted: &Map<String, Value>,
    current: &Map<String, Value>,
) -> Map<String, Value> {
    let mut out = Map::new();
    for d in defaults {
        let Some(meta) = accepted.get(&d.id) else {
            continue;
        };
        if !is_empty(current.get(&d.id)) {
            continue;
        }
        out.insert(d.id.clone(), shape(&d.value, meta.get("schema")));
    }
    out
}

/// A default as Jira expects it for a field of `schema`: a bare name becomes `{"name": ..}` for named things
/// (resolution, priority, components, versions) and `{"value": ..}` for options; anything else is sent as written.
pub fn shape(value: &Value, schema: Option<&Value>) -> Value {
    let kind = schema
        .and_then(|s| s.get("type"))
        .and_then(Value::as_str)
        .unwrap_or_default();
    let items = schema
        .and_then(|s| s.get("items"))
        .and_then(Value::as_str)
        .unwrap_or_default();
    let named = |k: &str| {
        matches!(
            k,
            "resolution" | "priority" | "component" | "version" | "issuetype" | "user"
        )
    };
    let wrap = |k: &str, v: &Value| match v {
        Value::String(s) if named(k) => serde_json::json!({ "name": s }),
        Value::String(s) if k == "option" => serde_json::json!({ "value": s }),
        other => other.clone(),
    };
    match (kind, value) {
        ("array", Value::Array(list)) => {
            Value::Array(list.iter().map(|v| wrap(items, v)).collect())
        }
        ("array", single) => Value::Array(vec![wrap(items, single)]),
        (k, v) => wrap(k, v),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn obj(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    fn defaults() -> Vec<Default> {
        vec![
            Default {
                id: "labels".into(),
                value: json!(["kata"]),
            },
            Default {
                id: "resolution".into(),
                value: json!("Done"),
            },
        ]
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_move_fills_an_empty_field_the_transition_accepts__2026_12_10_jira_tickets_r6_2() {
        let accepted = obj(json!({"resolution": {"schema": {"type": "resolution"}}}));
        let current = obj(json!({"resolution": null, "labels": []}));
        assert_eq!(
            Value::Object(fields_for_move(&defaults(), &accepted, &current)),
            json!({"resolution": {"name": "Done"}})
        );
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_default_never_overwrites_a_value_the_ticket_has__2026_12_10_jira_tickets_r6_3() {
        let accepted = obj(json!({"labels": {"schema": {"type": "array", "items": "string"}}}));
        let current = obj(json!({"labels": ["ui"]}));
        assert!(fields_for_move(&defaults(), &accepted, &current).is_empty());
    }

    #[test]
    fn options_and_arrays_take_their_shape() {
        assert_eq!(
            shape(&json!("Red"), Some(&json!({"type": "option"}))),
            json!({"value": "Red"})
        );
        assert_eq!(
            shape(
                &json!("kata"),
                Some(&json!({"type": "array", "items": "string"}))
            ),
            json!(["kata"])
        );
        assert_eq!(
            shape(
                &json!(["UI"]),
                Some(&json!({"type": "array", "items": "component"}))
            ),
            json!([{"name": "UI"}])
        );
        assert_eq!(shape(&json!(3), None), json!(3));
    }
}
