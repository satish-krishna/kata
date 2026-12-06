//! A change's `review.md`: review rounds appended one after another, each with numbered findings that run on
//! across rounds. A finding is open until a round lists it under `Fixed:`.

use serde::Serialize;

/// How bad a finding is.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinSeverity {
    High,
    Medium,
    Low,
    Unknown,
}

/// What a finding is about.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinConcern {
    Spec,
    Bug,
    Convention,
    Unknown,
}

/// One finding.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinFinding {
    /// `F<n>`.
    pub id: String,
    pub title: String,
    pub severity: HoshinSeverity,
    pub concern: HoshinConcern,
    #[serde(rename = "where")]
    #[cfg_attr(feature = "ts", ts(rename = "where"))]
    pub location: Option<String>,
    /// The guideline a `convention` finding breaks.
    pub rule: Option<String>,
    /// The finding's text, as markdown.
    pub detail: String,
    /// Whether no round has listed it under `Fixed:`.
    pub open: bool,
}

/// One round of review.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinRound {
    pub number: u32,
    pub guidelines: Option<String>,
    /// The earlier findings this round says are fixed.
    pub fixed: Vec<String>,
    pub findings: Vec<HoshinFinding>,
}

/// A change's review.
#[derive(Serialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinReview {
    pub rounds: Vec<HoshinRound>,
    /// How many findings are still open, over every round.
    pub open: u32,
}

/// `F<n>` IDs on a `Fixed:` or `Still open:` line; `None.` names none.
fn ids(value: &str) -> Vec<String> {
    value
        .split([',', ' '])
        .map(|w| w.trim().trim_end_matches('.'))
        .filter(|w| {
            w.strip_prefix('F')
                .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        })
        .map(String::from)
        .collect()
}

/// The value of a `<key>:` line, the line optionally a list item.
fn field<'a>(line: &'a str, key: &str) -> Option<&'a str> {
    let t = line.trim();
    let t = t
        .strip_prefix("- ")
        .or_else(|| t.strip_prefix("* "))
        .unwrap_or(t);
    t.strip_prefix(key)?.strip_prefix(':').map(str::trim)
}

impl HoshinReview {
    pub fn read(text: &str) -> HoshinReview {
        let mut rounds: Vec<HoshinRound> = Vec::new();
        let mut fence: Option<char> = None;
        for line in text.lines() {
            let t = line.trim_start();
            if let Some(c) = t.chars().next().filter(|c| *c == '`' || *c == '~') {
                if t.starts_with(&c.to_string().repeat(3)) {
                    fence = match fence {
                        Some(open) if open == c => None,
                        Some(open) => Some(open),
                        None => Some(c),
                    };
                    if let Some(f) = rounds.last_mut().and_then(|r| r.findings.last_mut()) {
                        push_detail(f, line);
                    }
                    continue;
                }
            }
            if fence.is_some() {
                if let Some(f) = rounds.last_mut().and_then(|r| r.findings.last_mut()) {
                    push_detail(f, line);
                }
                continue;
            }
            if let Some(rest) = t.strip_prefix("## Review ") {
                rounds.push(HoshinRound {
                    number: rest.trim().parse().unwrap_or(rounds.len() as u32 + 1),
                    guidelines: None,
                    fixed: Vec::new(),
                    findings: Vec::new(),
                });
                continue;
            }
            let Some(round) = rounds.last_mut() else {
                continue;
            };
            if let Some(rest) = t.strip_prefix("### ") {
                let (id, title) = rest.split_once(':').unwrap_or((rest, ""));
                round.findings.push(HoshinFinding {
                    id: id.trim().to_string(),
                    title: title.trim().to_string(),
                    severity: HoshinSeverity::Unknown,
                    concern: HoshinConcern::Unknown,
                    location: None,
                    rule: None,
                    detail: String::new(),
                    open: true,
                });
                continue;
            }
            if round.findings.is_empty() {
                if let Some(v) = field(t, "Guidelines read") {
                    round.guidelines = Some(v.to_string());
                } else if let Some(v) = field(t, "Fixed") {
                    round.fixed.extend(ids(v));
                }
                continue;
            }
            let finding = round.findings.last_mut().expect("not empty");
            if let Some(v) = field(t, "Severity") {
                finding.severity = match v {
                    "high" => HoshinSeverity::High,
                    "medium" => HoshinSeverity::Medium,
                    "low" => HoshinSeverity::Low,
                    _ => HoshinSeverity::Unknown,
                };
            } else if let Some(v) = field(t, "Concern") {
                finding.concern = match v {
                    "spec" => HoshinConcern::Spec,
                    "bug" => HoshinConcern::Bug,
                    "convention" => HoshinConcern::Convention,
                    _ => HoshinConcern::Unknown,
                };
            } else if let Some(v) = field(t, "Where") {
                finding.location = Some(v.to_string()).filter(|v| !v.is_empty());
            } else if let Some(v) = field(t, "Rule") {
                finding.rule = Some(v.to_string()).filter(|v| !v.is_empty());
            } else {
                push_detail(finding, line);
            }
        }
        let fixed: Vec<String> = rounds.iter().flat_map(|r| r.fixed.clone()).collect();
        let mut open = 0;
        for f in rounds.iter_mut().flat_map(|r| r.findings.iter_mut()) {
            f.detail = f.detail.trim().to_string();
            f.open = !fixed.contains(&f.id);
            open += u32::from(f.open);
        }
        HoshinReview { rounds, open }
    }
}

fn push_detail(finding: &mut HoshinFinding, line: &str) {
    finding.detail.push_str(line);
    finding.detail.push('\n');
}

#[cfg(test)]
mod tests {
    use super::*;

    const REVIEW: &str = "# Review: greet-by-name

## Review 1

Guidelines read: `CONTRIBUTING.md`, `.editorconfig`

### F1: greet() never trims the name

- Severity: high
- Concern: spec
- Where: `src/greet.mjs:3`

What fails, and what decides it.

```js
greet('  Ada  ')
### not a finding
```

### F2: greet() lost its JSDoc

Severity: low
Concern: convention
Rule: CONTRIBUTING.md, JSDoc on exports
Where: `src/greet.mjs:1`

## Review 2

Guidelines read: `CONTRIBUTING.md`
Fixed: F1
Still open: F2

No findings.
";

    #[test]
    fn rounds_and_findings_are_read() {
        let review = HoshinReview::read(REVIEW);
        assert_eq!(review.rounds.len(), 2);
        let r1 = &review.rounds[0];
        assert_eq!(r1.number, 1);
        assert_eq!(
            r1.guidelines.as_deref(),
            Some("`CONTRIBUTING.md`, `.editorconfig`")
        );
        assert_eq!(r1.findings.len(), 2);
        let f1 = &r1.findings[0];
        assert_eq!(f1.id, "F1");
        assert_eq!(f1.title, "greet() never trims the name");
        assert_eq!(f1.severity, HoshinSeverity::High);
        assert_eq!(f1.concern, HoshinConcern::Spec);
        assert_eq!(f1.location.as_deref(), Some("`src/greet.mjs:3`"));
        assert!(f1.detail.starts_with("What fails"));
        assert!(f1.detail.contains("### not a finding"));
        assert!(!f1.open);
        let f2 = &r1.findings[1];
        assert_eq!(f2.concern, HoshinConcern::Convention);
        assert_eq!(
            f2.rule.as_deref(),
            Some("CONTRIBUTING.md, JSDoc on exports")
        );
        assert!(f2.open);
        assert_eq!(review.rounds[1].fixed, ["F1"]);
        assert!(review.rounds[1].findings.is_empty());
        assert_eq!(review.open, 1);
    }

    #[test]
    fn none_names_no_finding() {
        assert!(ids("None.").is_empty());
        assert_eq!(ids("F1, F3."), ["F1", "F3"]);
    }

    #[test]
    fn an_empty_file_has_no_rounds() {
        assert_eq!(HoshinReview::read(""), HoshinReview::default());
    }
}
