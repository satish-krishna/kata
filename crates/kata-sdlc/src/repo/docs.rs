//! The intent, the spec and the plan of a change: their front matter, the spec's rules and scenarios, and the
//! plan's tasks.
//!
//! The plugin's own reader (`tools/documents/`) is the judge of whether a document is well formed; its checks
//! say so. These readers are lenient on purpose: they take what the screens need and never refuse a document,
//! so a half-written spec still shows.

use crate::frontmatter;
use serde::Serialize;

/// The `status` field of an intent's, a spec's or a plan's front matter.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinDocStatus {
    Draft,
    Accepted,
    Rejected,
    /// No `status` field, or a value the plugin does not know; the checks report it.
    Unknown,
}

impl HoshinDocStatus {
    pub fn of(text: &str) -> HoshinDocStatus {
        match frontmatter::field(text, "status").as_deref() {
            Some("draft") => HoshinDocStatus::Draft,
            Some("accepted") => HoshinDocStatus::Accepted,
            Some("rejected") => HoshinDocStatus::Rejected,
            _ => HoshinDocStatus::Unknown,
        }
    }

    /// The word the front matter uses.
    pub fn word(self) -> Option<&'static str> {
        match self {
            HoshinDocStatus::Draft => Some("draft"),
            HoshinDocStatus::Accepted => Some("accepted"),
            HoshinDocStatus::Rejected => Some("rejected"),
            HoshinDocStatus::Unknown => None,
        }
    }
}

/// An intent's front matter.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinIntent {
    pub title: Option<String>,
    pub author: Option<String>,
    pub date: Option<String>,
    pub scope: Option<String>,
    pub status: HoshinDocStatus,
    /// The ticket the change came from (`KATA-42`, `owner/repo#42`): the front matter's `ticket` line.
    pub ticket: Option<String>,
}

impl HoshinIntent {
    pub fn read(text: &str) -> HoshinIntent {
        let f = |k| frontmatter::field(text, k).filter(|v| !v.is_empty());
        HoshinIntent {
            title: f("title").or_else(|| heading(text, "# Intent:")),
            author: f("author"),
            date: f("date"),
            scope: f("scope"),
            status: HoshinDocStatus::of(text),
            ticket: f("ticket"),
        }
    }
}

/// One scenario of a spec, by its ID (`R1.2`) and title.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinScenario {
    pub id: String,
    pub title: String,
}

/// One rule of a spec (`R1`), with its scenarios in order.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinRule {
    pub id: String,
    pub title: String,
    pub scenarios: Vec<HoshinScenario>,
}

/// A spec's front matter and its requirements.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinSpec {
    pub title: Option<String>,
    pub status: HoshinDocStatus,
    pub layout: Option<u32>,
    pub rules: Vec<HoshinRule>,
}

impl HoshinSpec {
    pub fn read(text: &str) -> HoshinSpec {
        HoshinSpec {
            title: frontmatter::field(text, "title")
                .filter(|v| !v.is_empty())
                .or_else(|| heading(text, "# Spec:")),
            status: HoshinDocStatus::of(text),
            layout: frontmatter::field(text, "layout").and_then(|v| v.parse().ok()),
            rules: rules(text),
        }
    }

    /// Every scenario ID, in the spec's order.
    pub fn scenario_ids(&self) -> Vec<String> {
        self.rules
            .iter()
            .flat_map(|r| r.scenarios.iter().map(|s| s.id.clone()))
            .collect()
    }
}

/// One task of a plan (`T1`), with the scenarios its `Scenarios:` line lists.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinPlanTask {
    pub id: String,
    pub title: String,
    pub scenarios: Vec<String>,
}

/// A plan's front matter and its tasks, `## T<n>: <title>` in order.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct HoshinPlan {
    pub title: Option<String>,
    pub status: HoshinDocStatus,
    pub tasks: Vec<HoshinPlanTask>,
}

impl HoshinPlan {
    pub fn read(text: &str) -> HoshinPlan {
        let mut tasks: Vec<HoshinPlanTask> = Vec::new();
        let mut fence: Option<char> = None;
        // Whether the lines read belong to the last task, up to the next `#` or `##` heading.
        let mut in_task = false;
        for line in text.lines() {
            let t = line.trim_start();
            if let Some(c) = t.chars().next().filter(|c| *c == '`' || *c == '~') {
                if t.chars().take_while(|x| *x == c).count() >= 3 {
                    fence = match fence {
                        Some(open) if open == c => None,
                        None => Some(c),
                        other => other,
                    };
                    continue;
                }
            }
            if fence.is_some() {
                continue;
            }
            if let Some(rest) = t.strip_prefix("## ") {
                if let Some((id, title)) = rest.split_once(':') {
                    let id = id.trim();
                    if id.len() > 1
                        && id.starts_with('T')
                        && id[1..].chars().all(|c| c.is_ascii_digit())
                    {
                        tasks.push(HoshinPlanTask {
                            id: id.to_string(),
                            title: title.trim().to_string(),
                            scenarios: Vec::new(),
                        });
                        in_task = true;
                        continue;
                    }
                }
            }
            if t.starts_with("## ") || t.starts_with("# ") {
                in_task = false;
                continue;
            }
            if let (true, Some(task), Some(list)) =
                (in_task, tasks.last_mut(), t.strip_prefix("Scenarios:"))
            {
                if task.scenarios.is_empty() {
                    task.scenarios = list
                        .split(|c: char| c == ',' || c.is_whitespace())
                        .filter(|x| !x.is_empty())
                        .map(String::from)
                        .collect();
                }
            }
        }
        HoshinPlan {
            title: frontmatter::field(text, "title")
                .filter(|v| !v.is_empty())
                .or_else(|| heading(text, "# Plan:")),
            status: HoshinDocStatus::of(text),
            tasks,
        }
    }
}

/// The text after `prefix` on the first line that starts with it.
fn heading(text: &str, prefix: &str) -> Option<String> {
    text.lines()
        .find_map(|l| l.strip_prefix(prefix))
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
}

/// The fence that opens the requirements block: the first fenced block whose info string is `gherkin` in any case.
fn opens_gherkin(line: &str) -> Option<&str> {
    let trimmed = line.trim_start();
    let fence_char = trimmed.chars().next().filter(|c| *c == '`' || *c == '~')?;
    let run = trimmed.chars().take_while(|c| *c == fence_char).count();
    if run < 3 {
        return None;
    }
    let info = trimmed[run..].trim();
    info.eq_ignore_ascii_case("gherkin")
        .then(|| &trimmed[..run])
}

/// The rules and scenarios of the spec's requirements block, read from its tags: `@R<n>` above a `Rule:` and
/// `@R<n>.<m>` above a `Scenario:` or `Scenario Outline:`.
fn rules(text: &str) -> Vec<HoshinRule> {
    let mut lines = text.lines();
    let fence = loop {
        match lines.next() {
            Some(line) => {
                if let Some(fence) = opens_gherkin(line) {
                    break fence.to_string();
                }
            }
            None => return Vec::new(),
        }
    };
    let mut out: Vec<HoshinRule> = Vec::new();
    let mut tags: Vec<String> = Vec::new();
    for line in lines {
        let t = line.trim();
        if t.starts_with(fence.as_str())
            && t.chars().all(|c| c == fence.chars().next().unwrap_or('`'))
        {
            break;
        }
        if t.starts_with('@') {
            tags.extend(
                t.split_whitespace()
                    .filter_map(|w| w.strip_prefix('@'))
                    .map(String::from),
            );
            continue;
        }
        if let Some(title) = t.strip_prefix("Rule:") {
            if let Some(id) = tags.iter().find(|tag| is_rule_id(tag)) {
                out.push(HoshinRule {
                    id: id.clone(),
                    title: title.trim().to_string(),
                    scenarios: Vec::new(),
                });
            }
            tags.clear();
            continue;
        }
        let scenario = t
            .strip_prefix("Scenario Outline:")
            .or_else(|| t.strip_prefix("Scenario:"))
            .or_else(|| t.strip_prefix("Example:"));
        if let Some(title) = scenario {
            if let (Some(id), Some(rule)) =
                (tags.iter().find(|tag| is_scenario_id(tag)), out.last_mut())
            {
                rule.scenarios.push(HoshinScenario {
                    id: id.clone(),
                    title: title.trim().to_string(),
                });
            }
            tags.clear();
            continue;
        }
        if !t.is_empty() && !t.starts_with('#') {
            tags.clear();
        }
    }
    out
}

fn digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}

/// `R<n>`.
pub fn is_rule_id(s: &str) -> bool {
    s.strip_prefix('R').is_some_and(digits)
}

/// `R<n>.<m>`.
pub fn is_scenario_id(s: &str) -> bool {
    s.strip_prefix('R')
        .and_then(|r| r.split_once('.'))
        .is_some_and(|(n, m)| digits(n) && digits(m))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    #[test]
    #[allow(non_snake_case)]
    fn the_intents_front_matter_names_the_ticket__2026_12_10_jira_tickets_r5_1() {
        let text = "---\ntitle: Export\nstatus: draft\nticket: KATA-42\n---\n\n# Intent: Export\n";
        assert_eq!(HoshinIntent::read(text).ticket.as_deref(), Some("KATA-42"));
        assert_eq!(HoshinIntent::read("---\ntitle: Export\n---\n").ticket, None);
    }

    pub const INTENT: &str = r#"---
title: Greet visitors by name
system: demo
author: Pat Owner, Product Owner
date: 2026-12-01
status: accepted
scope: greeter
---

# Intent: Greet visitors by name

## Problem

Every visitor sees "Hello, world", so people who told us their name do not feel recognized.

## Proposed outcome

1. A visitor who gave a name sees "Hello," followed by the name they gave.
2. A visitor who gave no name sees "Hello, there".

## Affected users and systems

- Visitors, and the greeter.

## Constraints

- The greeting uses only the name the visitor gave.

## Decisions

| # | Situation | Decision | What should happen |
|---|---|---|---|
| D1 | The name has spaces before or after it | handle it | Greet with the name without those spaces. |

## Open questions

None.
"#;

    pub const PLAN: &str = r#"---
title: Greet visitors by name
system: demo
date: 2026-12-07
status: draft
---

# Plan: Greet visitors by name

## T1: Greet a plain name

Scenarios: R1.1, R1.2

### Tests

- `a plain name [greet-by-name/R1.1]` and `spaces [greet-by-name/R1.2]`

```text
## T9: not a task, inside a fence
Scenarios: R9.9
```

### Steps

1. Trim the name.

## T2: Greet no name

Scenarios: R2.1

### Tests

- `no name [greet-by-name/R2.1]`

### Steps

1. Fall back.

## Engineering decisions

Scenarios: R7.7 is prose here, not a task's line.
"#;

    #[test]
    fn a_plan_reads_its_tasks_and_their_scenarios_outside_fences() {
        let plan = HoshinPlan::read(PLAN);
        assert_eq!(plan.title.as_deref(), Some("Greet visitors by name"));
        assert_eq!(plan.status, HoshinDocStatus::Draft);
        let tasks: Vec<_> = plan
            .tasks
            .iter()
            .map(|t| (t.id.as_str(), t.title.as_str(), t.scenarios.join(",")))
            .collect();
        assert_eq!(
            tasks,
            [
                ("T1", "Greet a plain name", "R1.1,R1.2".to_string()),
                ("T2", "Greet no name", "R2.1".to_string())
            ]
        );
        let bare = HoshinPlan::read(
            "# Plan: Short\n\n## T1:\n### Tests\nScenarios: R1.1\n## Notes\nScenarios: R2.1\n",
        );
        assert_eq!(bare.title.as_deref(), Some("Short"));
        assert_eq!(bare.status, HoshinDocStatus::Unknown);
        assert_eq!(bare.tasks[0].scenarios, ["R1.1"]);
        assert!(HoshinPlan::read("no plan here").tasks.is_empty());
    }

    pub const SPEC: &str = r#"---
layout: 2
title: Greet visitors by name
system: demo
date: 2026-12-02
status: accepted
---

# Spec: Greet visitors by name

## Requirements

```gherkin
Feature: Greet visitors by name

  @R1 @from:outcome-1 @from:D1
  Rule: A visitor who gave a name is greeted with it

    @R1.1
    Scenario: A plain name
      Given a visitor who gave the name "Ada"
      Then the greeting is "Hello, Ada"

    @R1.2
    Scenario: A name with spaces around it
      Given a visitor who gave the name "  Ada  "
      Then the greeting is "Hello, Ada"

  @R2 @from:outcome-2
  Rule: A visitor who gave no name is greeted without one

    @R2.1
    Scenario Outline: No name
      Given a visitor who gave <given>
      Then the greeting is "Hello, there"

      Examples:
        | given          |
        | no name at all |
```

## Out of scope

- Translating the greeting; R1.1 stays as it is.
"#;

    #[test]
    fn the_intent_front_matter_is_read() {
        let intent = HoshinIntent::read(INTENT);
        assert_eq!(intent.title.as_deref(), Some("Greet visitors by name"));
        assert_eq!(intent.author.as_deref(), Some("Pat Owner, Product Owner"));
        assert_eq!(intent.scope.as_deref(), Some("greeter"));
        assert_eq!(intent.status, HoshinDocStatus::Accepted);
    }

    #[test]
    fn a_missing_title_falls_back_to_the_heading() {
        let intent = HoshinIntent::read("---\nstatus: draft\n---\n# Intent: From the heading\n");
        assert_eq!(intent.title.as_deref(), Some("From the heading"));
        assert_eq!(intent.status, HoshinDocStatus::Draft);
    }

    #[test]
    fn an_unknown_status_is_unknown() {
        assert_eq!(
            HoshinDocStatus::of("---\nstatus: maybe\n---\n"),
            HoshinDocStatus::Unknown
        );
        assert_eq!(
            HoshinDocStatus::of("no front matter"),
            HoshinDocStatus::Unknown
        );
    }

    #[test]
    fn the_spec_reads_rules_and_scenarios_from_its_tags() {
        let spec = HoshinSpec::read(SPEC);
        assert_eq!(spec.layout, Some(2));
        assert_eq!(spec.status, HoshinDocStatus::Accepted);
        let ids: Vec<_> = spec.rules.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["R1", "R2"]);
        assert_eq!(
            spec.rules[0].title,
            "A visitor who gave a name is greeted with it"
        );
        assert_eq!(spec.scenario_ids(), ["R1.1", "R1.2", "R2.1"]);
        assert_eq!(spec.rules[1].scenarios[0].title, "No name");
    }

    #[test]
    fn a_tilde_fence_and_an_upper_case_info_string_open_the_block() {
        let spec = HoshinSpec::read("~~~Gherkin\n@R1 @from:x\nRule: r\n@R1.1\nScenario: s\n~~~\n");
        assert_eq!(spec.scenario_ids(), ["R1.1"]);
    }

    #[test]
    fn a_spec_without_a_block_has_no_rules() {
        assert!(HoshinSpec::read("---\nstatus: draft\n---\n# Spec: x\n")
            .rules
            .is_empty());
    }

    #[test]
    fn ids_have_their_shape() {
        assert!(is_rule_id("R12"));
        assert!(!is_rule_id("R1.2"));
        assert!(is_scenario_id("R1.2"));
        assert!(!is_scenario_id("R1."));
        assert!(!is_scenario_id("T1.2"));
    }
}
