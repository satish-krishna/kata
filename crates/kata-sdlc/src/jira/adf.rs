//! Jira Cloud's rich text, the Atlassian document format, as Markdown: enough of it for a change's description
//! (headings, paragraphs, lists, code, quotes, rules, links and mentions). An unknown node keeps its text.

use serde_json::Value;

/// `doc` (an ADF document) as Markdown.
pub fn to_markdown(doc: &Value) -> String {
    let mut out = Vec::new();
    blocks(doc, &mut out, "");
    out.join("\n\n").trim().to_string()
}

fn children(node: &Value) -> &[Value] {
    node.get("content")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
}

fn kind(node: &Value) -> &str {
    node.get("type").and_then(Value::as_str).unwrap_or_default()
}

fn attr<'a>(node: &'a Value, key: &str) -> Option<&'a Value> {
    node.get("attrs").and_then(|a| a.get(key))
}

/// Each block child of `node` as Markdown, one entry per block, every line after `indent`.
fn blocks(node: &Value, out: &mut Vec<String>, indent: &str) {
    for child in children(node) {
        if let Some(block) = block(child, indent) {
            out.push(block);
        }
    }
}

fn block(node: &Value, indent: &str) -> Option<String> {
    let text = match kind(node) {
        "paragraph" => inline(node),
        "heading" => {
            let level = attr(node, "level").and_then(Value::as_u64).unwrap_or(2);
            format!(
                "{} {}",
                "#".repeat(level.clamp(1, 6) as usize),
                inline(node)
            )
        }
        "bulletList" => list(node, indent, None),
        "orderedList" => list(node, indent, Some(1)),
        "codeBlock" => {
            let lang = attr(node, "language")
                .and_then(Value::as_str)
                .unwrap_or_default();
            format!("```{lang}\n{}\n```", inline(node))
        }
        "blockquote" => {
            let mut inner = Vec::new();
            blocks(node, &mut inner, "");
            inner
                .join("\n\n")
                .lines()
                .map(|l| format!("> {l}"))
                .collect::<Vec<_>>()
                .join("\n")
        }
        "rule" => "---".to_string(),
        "panel" | "expand" | "nestedExpand" | "layoutSection" | "layoutColumn" => {
            let mut inner = Vec::new();
            blocks(node, &mut inner, "");
            inner.join("\n\n")
        }
        _ => {
            let mut inner = Vec::new();
            blocks(node, &mut inner, "");
            if inner.is_empty() {
                inline(node)
            } else {
                inner.join("\n\n")
            }
        }
    };
    let text = text.trim_end().to_string();
    (!text.is_empty()).then_some(text)
}

fn list(node: &Value, indent: &str, start: Option<u64>) -> String {
    let mut lines = Vec::new();
    let mut n = attr(node, "order").and_then(Value::as_u64).or(start);
    for item in children(node) {
        let marker = match n {
            Some(i) => {
                n = Some(i + 1);
                format!("{i}. ")
            }
            None => "- ".to_string(),
        };
        let nested = format!("{indent}{}", " ".repeat(marker.len()));
        let mut parts = Vec::new();
        for child in children(item) {
            if let Some(b) = block(child, &nested) {
                parts.push(b);
            }
        }
        let body = parts.join("\n");
        let mut item_lines = body.lines();
        let first = item_lines.next().unwrap_or_default();
        lines.push(format!("{indent}{marker}{first}"));
        for line in item_lines {
            if line.starts_with(&nested) || line.is_empty() {
                lines.push(line.to_string());
            } else {
                lines.push(format!("{nested}{line}"));
            }
        }
    }
    lines.join("\n")
}

fn inline(node: &Value) -> String {
    let mut s = String::new();
    for child in children(node) {
        match kind(child) {
            "text" => {
                let text = child
                    .get("text")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                s.push_str(&marked(text, child));
            }
            "hardBreak" => s.push('\n'),
            "mention" => {
                let name = attr(child, "text")
                    .and_then(Value::as_str)
                    .unwrap_or("@someone");
                s.push_str(name);
            }
            "emoji" => {
                let name = attr(child, "text")
                    .or_else(|| attr(child, "shortName"))
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                s.push_str(name);
            }
            "inlineCard" | "blockCard" => {
                if let Some(url) = attr(child, "url").and_then(Value::as_str) {
                    s.push_str(url);
                }
            }
            _ => s.push_str(&inline(child)),
        }
    }
    s
}

fn marked(text: &str, node: &Value) -> String {
    let mut out = text.to_string();
    let marks = node
        .get("marks")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default();
    for mark in marks {
        out = match kind(mark) {
            "strong" => format!("**{out}**"),
            "em" => format!("*{out}*"),
            "code" => format!("`{out}`"),
            "strike" => format!("~~{out}~~"),
            "link" => match attr(mark, "href").and_then(Value::as_str) {
                Some(href) => format!("[{out}]({href})"),
                None => out,
            },
            _ => out,
        };
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn text(t: &str) -> Value {
        json!({"type": "text", "text": t})
    }

    #[test]
    #[allow(non_snake_case)]
    fn a_cloud_description_reads_as_markdown__2026_12_10_jira_tickets_r3_3() {
        let doc = json!({"type": "doc", "version": 1, "content": [
            {"type": "heading", "attrs": {"level": 2}, "content": [text("Why")]},
            {"type": "paragraph", "content": [text("Admins export "), {"type": "text", "text": "rows", "marks": [{"type": "strong"}]}, text(".")]},
            {"type": "bulletList", "content": [
                {"type": "listItem", "content": [{"type": "paragraph", "content": [text("CSV")]}]},
                {"type": "listItem", "content": [{"type": "paragraph", "content": [text("in order")]}]}
            ]}
        ]});
        assert_eq!(
            to_markdown(&doc),
            "## Why\n\nAdmins export **rows**.\n\n- CSV\n- in order"
        );
    }

    #[test]
    fn nested_lists_code_and_links() {
        let doc = json!({"type": "doc", "content": [
            {"type": "orderedList", "content": [
                {"type": "listItem", "content": [
                    {"type": "paragraph", "content": [text("One")]},
                    {"type": "bulletList", "content": [
                        {"type": "listItem", "content": [{"type": "paragraph", "content": [text("inner")]}]}
                    ]}
                ]}
            ]},
            {"type": "codeBlock", "attrs": {"language": "rust"}, "content": [text("fn x() {}")]},
            {"type": "paragraph", "content": [{"type": "text", "text": "docs", "marks": [{"type": "link", "attrs": {"href": "https://x.test"}}]}]}
        ]});
        assert_eq!(
            to_markdown(&doc),
            "1. One\n   - inner\n\n```rust\nfn x() {}\n```\n\n[docs](https://x.test)"
        );
    }
}
