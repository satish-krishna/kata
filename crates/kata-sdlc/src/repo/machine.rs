//! What the repository mode needs on this machine: the hoshin plugin at 3.0.0 or later (the copy Kata ships, see
//! `kata_core::builtin`), whose checks run on Node.js 22.18 or later, or on Bun. `git` and `gh` are the skills' business, not Kata's: the build skill starts
//! them for the branch and the pull request, so their absence is shown but blocks nothing.

use serde::Serialize;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

/// The first plugin release whose documents and checks this mode reads.
pub const MIN_PLUGIN: &str = "3.0.0";

/// The oldest Node.js that runs the plugin's TypeScript checks as they are.
pub const MIN_NODE: &str = "22.18";

/// The program that runs the plugin's checks.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinRuntime {
    /// Node.js; `version` as `node --version` printed it.
    Node {
        version: String,
    },
    Bun,
}

/// Why the mode cannot run.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinBlock {
    PluginMissing,
    PluginTooOld,
    NoRuntime,
}

/// Whether the mode can run here.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum HoshinReadiness {
    Ready {
        plugin_dir: PathBuf,
        version: String,
        runtime: HoshinRuntime,
        /// Whether `git` and `gh` are on `PATH`; the build skill needs both for the branch and the pull request.
        git: bool,
        gh: bool,
    },
    Blocked {
        reason: HoshinBlock,
        message: String,
    },
}

/// What the machine has, found once.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Machine {
    /// The installed plugin's folder and its manifest's version.
    pub plugin: Option<(PathBuf, Option<String>)>,
    /// A plugin named `hoshin` that is not hoshin 2.x or later (see [`plugin_in`]), with its version, when no such
    /// one was found: it names what the engineer has instead.
    pub other: Option<(PathBuf, Option<String>)>,
    /// What `node --version` printed, when `node` ran.
    pub node: Option<String>,
    pub bun: bool,
    pub git: bool,
    pub gh: bool,
}

impl Machine {
    /// Looks at this machine. Only `node --version` is started; `bun`, `git` and `gh` are looked for on `PATH`.
    pub fn detect(plugin_dir: Option<&Path>) -> Machine {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let pathext = std::env::var_os("PATHEXT");
        let found = |p: &str| on_path(p, &path, pathext.as_deref());
        Machine {
            plugin: plugin_dir.map(|d| (d.to_path_buf(), version(d))),
            other: None,
            node: node_version(),
            bun: found("bun"),
            git: found("git"),
            gh: found("gh"),
        }
    }

    /// Looks at this machine for a run in `workdir`: the plugin is the one [`find_plugin`] gives, and when there is
    /// none, a plugin named `hoshin` that is not 2.x is kept to say so.
    pub fn detect_in(workdir: Option<&Path>) -> Machine {
        let found = catalog_for(workdir);
        let plugin = plugin_in(&found);
        let other = plugin
            .is_none()
            .then(|| {
                found
                    .iter()
                    .find(|e| e.kind == kata_core::catalog::EntryKind::Plugin && e.name == "hoshin")
            })
            .flatten()
            .map(|e| (e.path.clone(), version(&e.path)));
        Machine {
            other,
            ..Machine::detect(plugin.as_deref())
        }
    }
}

fn catalog_for(workdir: Option<&Path>) -> Vec<kata_core::catalog::CatalogEntry> {
    let workdir = workdir.map(|w| w.to_string_lossy().into_owned());
    kata_core::catalog::discover(&kata_core::catalog::roots_for_workdir(workdir.as_deref()))
}

/// The hoshin 2.x or later plugin a run in `workdir` would be given: the catalog's plugin named `hoshin` that
/// provides the `build-to-spec` skill (2.x) or the `plan` and `build` skills without 1.x's `setup` (3.x), from the
/// project scope of `workdir` or the user scope. A 1.x install is not found. Whether the version found is recent
/// enough is [`readiness`]'s to say.
pub fn find_plugin(workdir: Option<&Path>) -> Option<PathBuf> {
    plugin_in(&catalog_for(workdir))
}

/// The hoshin 2.x or later plugin among catalog entries; see [`find_plugin`].
pub fn plugin_in(found: &[kata_core::catalog::CatalogEntry]) -> Option<PathBuf> {
    found
        .iter()
        .find(|e| {
            let has = |skill: &str| e.provides.iter().any(|p| p == skill);
            e.kind == kata_core::catalog::EntryKind::Plugin
                && e.name == "hoshin"
                && (has("skill:build-to-spec")
                    || (has("skill:plan") && has("skill:build") && !has("skill:setup")))
        })
        .map(|e| e.path.clone())
}

/// The `version` of `<plugin>/.claude-plugin/plugin.json`.
pub fn version(plugin_dir: &Path) -> Option<String> {
    let text =
        std::fs::read_to_string(plugin_dir.join(".claude-plugin").join("plugin.json")).ok()?;
    let json: serde_json::Value = serde_json::from_str(&text).ok()?;
    json["version"].as_str().map(String::from)
}

fn node_version() -> Option<String> {
    let mut command = kata_core::proc::hidden_command("node").ok()?;
    let out = command.arg("--version").output().ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
        .filter(|v| !v.is_empty())
}

fn numbers(version: &str) -> Option<Vec<u64>> {
    let core = version.trim().trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    core.split('.').map(|n| n.parse().ok()).collect()
}

/// Whether `version` is `min` or later, comparing dotted numbers; an unreadable version is not.
pub fn at_least(version: &str, min: &str) -> bool {
    match (numbers(version), numbers(min)) {
        (Some(mut v), Some(mut m)) => {
            let len = v.len().max(m.len());
            v.resize(len, 0);
            m.resize(len, 0);
            v >= m
        }
        _ => false,
    }
}

/// Whether the mode can run on `machine`.
pub fn readiness(machine: &Machine) -> HoshinReadiness {
    let blocked = |reason, message: String| HoshinReadiness::Blocked { reason, message };
    let Some((dir, version)) = &machine.plugin else {
        let message = match &machine.other {
            Some((dir, version)) => format!(
                "The hoshin plugin found ({} at {}) is not hoshin {MIN_PLUGIN} or later. Install or enable hoshin {MIN_PLUGIN} with /plugin install hoshin@hoshin.",
                version.as_deref().unwrap_or("an unknown version"),
                dir.display()
            ),
            None => "The hoshin plugin is not installed. Install it with /plugin install hoshin@hoshin.".into(),
        };
        return blocked(HoshinBlock::PluginMissing, message);
    };
    let Some(version) = version.as_deref().filter(|v| at_least(v, MIN_PLUGIN)) else {
        return blocked(
            HoshinBlock::PluginTooOld,
            format!(
                "The hoshin plugin is {}; this mode needs {MIN_PLUGIN} or later. Update it with /plugin update hoshin.",
                version.as_deref().unwrap_or("of an unknown version")
            ),
        );
    };
    let runtime = match &machine.node {
        Some(v) if at_least(v, MIN_NODE) => HoshinRuntime::Node { version: v.clone() },
        _ if machine.bun => HoshinRuntime::Bun,
        Some(v) => {
            return blocked(
                HoshinBlock::NoRuntime,
                format!("Node.js {v} is too old for the hoshin checks; install Node.js {MIN_NODE} or later, or Bun."),
            )
        }
        None => {
            return blocked(
                HoshinBlock::NoRuntime,
                format!("The hoshin checks need Node.js {MIN_NODE} or later, or Bun, and neither was found."),
            )
        }
    };
    HoshinReadiness::Ready {
        plugin_dir: dir.clone(),
        version: version.to_string(),
        runtime,
        git: machine.git,
        gh: machine.gh,
    }
}

/// Whether a file named `program` (or `program` plus one of the `pathext` extensions, as Windows resolves
/// a command) is in a folder of `path`. It only looks at the file system and starts nothing.
pub fn on_path(program: &str, path: &std::ffi::OsStr, pathext: Option<&std::ffi::OsStr>) -> bool {
    let exts: Vec<String> = pathext
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
        .split(';')
        .filter(|e| !e.is_empty())
        .flat_map(|e| [e.to_string(), e.to_lowercase()])
        .collect();
    std::env::split_paths(path).any(|dir| {
        std::iter::once(program.to_string())
            .chain(exts.iter().map(|e| format!("{program}{e}")))
            .any(|name| dir.join(name).is_file())
    })
}

/// The program to start for `runtime`.
pub fn program(runtime: &HoshinRuntime) -> &'static OsStr {
    match runtime {
        HoshinRuntime::Node { .. } => OsStr::new("node"),
        HoshinRuntime::Bun => OsStr::new("bun"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn machine(plugin: Option<&str>, node: Option<&str>, bun: bool) -> Machine {
        Machine {
            plugin: Some((PathBuf::from("/p"), plugin.map(String::from))),
            other: None,
            node: node.map(String::from),
            bun,
            git: true,
            gh: false,
        }
    }

    #[test]
    fn versions_compare_by_number() {
        assert!(at_least("2.0.0", "2.0.0"));
        assert!(at_least("v22.18.1", "22.18"));
        assert!(at_least("10.0.0", "2.0.0"));
        assert!(!at_least("1.2.1", "2.0.0"));
        assert!(!at_least("v22.9.0", "22.18"));
        assert!(at_least("2.1.0-beta.1", "2.0.0"));
        assert!(!at_least("garbage", "2.0.0"));
    }

    #[test]
    fn readiness_rows() {
        let ready = readiness(&machine(Some("3.0.0"), Some("v22.18.0"), false));
        assert!(matches!(
            ready,
            HoshinReadiness::Ready {
                runtime: HoshinRuntime::Node { .. },
                git: true,
                gh: false,
                ..
            }
        ));
        let bun = readiness(&machine(Some("3.1.0"), Some("v20.0.0"), true));
        assert!(matches!(
            bun,
            HoshinReadiness::Ready {
                runtime: HoshinRuntime::Bun,
                ..
            }
        ));
        let rows = [
            (
                machine(Some("1.2.1"), Some("v22.18.0"), false),
                HoshinBlock::PluginTooOld,
            ),
            (
                machine(Some("2.0.1"), Some("v22.18.0"), false),
                HoshinBlock::PluginTooOld,
            ),
            (
                machine(None, Some("v22.18.0"), false),
                HoshinBlock::PluginTooOld,
            ),
            (
                machine(Some("3.0.0"), Some("v20.0.0"), false),
                HoshinBlock::NoRuntime,
            ),
            (machine(Some("3.0.0"), None, false), HoshinBlock::NoRuntime),
        ];
        for (m, want) in rows {
            assert!(
                matches!(readiness(&m), HoshinReadiness::Blocked { reason, .. } if reason == want),
                "{m:?}"
            );
        }
        let missing = Machine {
            plugin: None,
            ..machine(None, None, false)
        };
        assert!(matches!(
            readiness(&missing),
            HoshinReadiness::Blocked {
                reason: HoshinBlock::PluginMissing,
                ..
            }
        ));
        // A plugin named hoshin that is not 2.x is named, with its version and folder.
        let other = Machine {
            other: Some((PathBuf::from("/old/hoshin"), Some("1.1.0".into()))),
            ..missing
        };
        match readiness(&other) {
            HoshinReadiness::Blocked {
                reason: HoshinBlock::PluginMissing,
                message,
            } => assert!(
                message.contains("1.1.0") && message.contains("/old/hoshin"),
                "{message}"
            ),
            got => panic!("{got:?}"),
        }
    }

    #[test]
    fn only_a_hoshin_2_or_later_is_found() {
        use kata_core::catalog::{CatalogEntry, EntryKind};
        let entry = |name: &str, provides: &[&str], path: &str| CatalogEntry {
            kind: EntryKind::Plugin,
            name: name.into(),
            description: String::new(),
            source: "user".into(),
            path: PathBuf::from(path),
            provides: provides.iter().map(|p| p.to_string()).collect(),
            mcp_servers: Vec::new(),
        };
        let found = [
            entry(
                "hoshin",
                &["skill:build", "skill:plan", "skill:setup"],
                "/old",
            ),
            entry("other", &["skill:build-to-spec"], "/other"),
            entry("hoshin", &["skill:intent", "skill:build-to-spec"], "/two"),
        ];
        assert_eq!(plugin_in(&found), Some(PathBuf::from("/two")));
        assert_eq!(plugin_in(&found[..2]), None);
        let three = [
            found[0].clone(),
            entry(
                "hoshin",
                &["skill:intent", "skill:plan", "skill:build"],
                "/three",
            ),
        ];
        assert_eq!(plugin_in(&three), Some(PathBuf::from("/three")));
    }

    #[test]
    fn the_version_comes_from_the_manifest() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".claude-plugin")).unwrap();
        std::fs::write(
            dir.path().join(".claude-plugin/plugin.json"),
            r#"{"name":"hoshin","version":"2.0.0"}"#,
        )
        .unwrap();
        assert_eq!(version(dir.path()).as_deref(), Some("2.0.0"));
        assert_eq!(version(&dir.path().join("none")), None);
    }

    /// git and gh are looked up as files on `PATH` (with `PATHEXT`), never started.
    #[test]
    fn git_and_gh_are_found_without_starting_them() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("git.exe"), b"").unwrap();
        let path = std::env::join_paths([dir.path()]).unwrap();
        let ext = std::ffi::OsString::from(".COM;.EXE");
        // The file is empty, so starting it would fail; finding it proves nothing was spawned.
        assert!(on_path("git", &path, Some(&ext)));
        assert!(!on_path("gh", &path, Some(&ext)));
    }
}
