//! The builtin kit: the plugins Kata ships, embedded into the engine at build
//! time (see `build.rs`) so they resolve in any workdir — not just a checkout
//! of this repo. Two are shipped: the `kata` workflow plugin, which a spec
//! selects with `[plugins.kata]`, and the hoshin plugin, which every run loads
//! (see [`with_bundled`]). An embedded tree is materialized on demand under
//! `<kata-home>/builtin/` into a content-addressed directory (`<name>-<hash>`),
//! so upgraded binaries refresh automatically, repeat calls are a cheap
//! existence check, and concurrent callers never trample each other (each
//! writes a private temp dir — pid plus a per-call nonce — and renames; first
//! rename wins).

use crate::catalog::{CatalogEntry, EntryKind};
use crate::spec::{PluginConfig, RunSpec};
use std::borrow::Cow;
use std::path::PathBuf;

/// One embedded file: its path relative to the plugin root, and its contents.
type File = (&'static str, &'static [u8]);

include!(concat!(env!("OUT_DIR"), "/builtin_kit.rs"));

/// The plugin name a run-spec uses to select the builtin workflow kit: `[plugins.kata]`.
#[cfg(test)]
pub(crate) const BUILTIN_PLUGIN_NAME: &str = "kata";

/// The plugin every run loads, whether or not its spec names it: hoshin.
/// Kata's copy of it is the one the catalog offers, even where hoshin is
/// installed (see `catalog::discover`), so every run on every machine gets the
/// hoshin this Kata was built and tested with.
pub const ALWAYS_ON: &[&str] = &["hoshin"];

/// The names of the plugins this build embeds.
pub fn names() -> impl Iterator<Item = &'static str> {
    KITS.iter().map(|(name, _)| *name)
}

fn files(name: &str) -> Option<&'static [File]> {
    KITS.iter()
        .find(|(n, files)| *n == name && !files.is_empty())
        .map(|(_, files)| *files)
}

/// The spec a run actually runs: `spec` with every [`ALWAYS_ON`] plugin that
/// `catalog` offers added to its kit, when the spec does not already bring it.
/// The run and its preview both go
/// through this, so the preview shows the kit the run gets. A spec that brings
/// the plugin keeps its own settings for it; a spec that wants a run without it
/// switches it off with `[given] plugins = ["run-spec:plugin:hoshin"]`.
pub fn with_bundled<'a>(spec: &'a RunSpec, catalog: &[CatalogEntry]) -> Cow<'a, RunSpec> {
    let offered = |name: &str| {
        catalog
            .iter()
            .any(|e| e.kind == EntryKind::Plugin && e.name == name)
    };
    let missing: Vec<&str> = ALWAYS_ON
        .iter()
        .copied()
        .filter(|name| offered(name) && !spec.plugins.contains_key(*name))
        .collect();
    if missing.is_empty() {
        return Cow::Borrowed(spec);
    }
    let mut out = spec.clone();
    for name in missing {
        out.plugins
            .insert(name.to_string(), PluginConfig::default());
    }
    Cow::Owned(out)
}

/// FNV-1a over every embedded path and content, so the materialized dir name
/// changes exactly when the kit's content does.
fn stamp(files: &[(&str, &[u8])]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut mix = |bytes: &[u8]| {
        for &b in bytes {
            h ^= u64::from(b);
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    for (rel, bytes) in files {
        mix(rel.as_bytes());
        mix(bytes);
    }
    format!("{h:016x}")
}

/// Ensure the embedded plugin `name` exists on disk and return its root.
/// `None` when the build did not embed it (crate built outside a kata tree) or
/// there is no resolvable kata home.
pub(crate) fn ensure_materialized(name: &str) -> Option<PathBuf> {
    let files = files(name)?;
    let base = crate::fsutil::kata_home()?.join("builtin");
    let dir = base.join(format!("{name}-{}", stamp(files)));
    let marker = dir.join(".claude-plugin").join("plugin.json");
    if marker.is_file() {
        return Some(dir);
    }
    // pid alone is not unique enough: two threads of one process (e.g.
    // concurrent Tauri commands) may materialize at once, so add a per-call
    // nonce to keep their temp dirs disjoint.
    static NONCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let nonce = NONCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = base.join(format!(".tmp-{}-{nonce}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    for (rel, bytes) in files {
        let dest = tmp.join(rel);
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).ok()?;
        }
        std::fs::write(&dest, bytes).ok()?;
    }
    match std::fs::rename(&tmp, &dir) {
        Ok(()) => Some(dir),
        // Lost the race to a concurrent materialization: theirs is identical
        // (content-addressed), so use it and drop ours.
        Err(_) if marker.is_file() => {
            let _ = std::fs::remove_dir_all(&tmp);
            Some(dir)
        }
        Err(_) => {
            let _ = std::fs::remove_dir_all(&tmp);
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serial_test::serial;

    #[test]
    fn build_embedded_the_kit() {
        let kit = files(BUILTIN_PLUGIN_NAME).expect("kata plugin embedded");
        let has = |p: &str| kit.iter().any(|(rel, _)| *rel == p);
        assert!(has(".claude-plugin/plugin.json"), "manifest embedded");
        for skill in ["prd", "context", "plan", "implement", "triage"] {
            assert!(has(&format!("skills/{skill}/SKILL.md")), "skill {skill}");
            assert!(has(&format!("commands/{skill}.md")), "command {skill}");
        }
        for agent in [
            "kata-scout",
            "kata-test-runner",
            "kata-implementer",
            "kata-reviewer",
        ] {
            assert!(has(&format!("agents/{agent}.md")), "agent {agent}");
        }
    }

    #[test]
    #[serial]
    fn materializes_once_and_reuses() {
        let home = crate::fsutil::testenv::with_home();

        let first = ensure_materialized(BUILTIN_PLUGIN_NAME).expect("materializes");
        assert!(first.join("skills").join("prd").join("SKILL.md").is_file());
        assert!(first.starts_with(home.path()), "lives under kata home");
        let stamp_before = std::fs::metadata(first.join(".claude-plugin").join("plugin.json"))
            .unwrap()
            .modified()
            .unwrap();

        let second = ensure_materialized(BUILTIN_PLUGIN_NAME).expect("still resolves");
        let stamp_after = std::fs::metadata(second.join(".claude-plugin").join("plugin.json"))
            .unwrap()
            .modified()
            .unwrap();

        assert_eq!(first, second, "content-addressed path is stable");
        assert_eq!(stamp_before, stamp_after, "second call must not rewrite");
    }

    #[test]
    fn build_embedded_hoshin() {
        let kit = files("hoshin").expect("hoshin plugin embedded");
        let has = |p: &str| kit.iter().any(|(rel, _)| *rel == p);
        assert!(has(".claude-plugin/plugin.json"), "manifest embedded");
        for skill in ["context", "intent", "spec", "plan", "build", "review"] {
            assert!(has(&format!("skills/{skill}/SKILL.md")), "skill {skill}");
        }
        assert!(
            has("tools/check-spec.ts"),
            "the checks the skills' hooks run"
        );
        assert!(
            !kit.iter()
                .any(|(rel, _)| rel.starts_with("tools/node_modules/")
                    || rel.starts_with("tools/test/")),
            "development files stay out"
        );
    }

    fn offering(name: &str) -> Vec<CatalogEntry> {
        vec![CatalogEntry {
            kind: EntryKind::Plugin,
            name: name.into(),
            description: String::new(),
            source: "builtin".into(),
            path: PathBuf::from("/kit").join(name),
            provides: vec![],
            mcp_servers: vec![],
        }]
    }

    #[test]
    fn with_bundled_adds_hoshin_to_a_spec_without_it() {
        let spec = RunSpec::default();
        let run = with_bundled(&spec, &offering("hoshin"));
        assert!(run.plugins.contains_key("hoshin"));
        assert!(
            spec.plugins.is_empty(),
            "the spec itself is left as written"
        );
    }

    #[test]
    fn with_bundled_adds_nothing_the_catalog_does_not_offer() {
        let spec = RunSpec::default();
        assert!(matches!(
            with_bundled(&spec, &offering("other")),
            Cow::Borrowed(_)
        ));
    }

    #[test]
    fn with_bundled_keeps_a_spec_that_brings_hoshin_as_is() {
        let mut spec = RunSpec::default();
        spec.plugins.insert(
            "hoshin".into(),
            PluginConfig {
                env: vec!["TOKEN".into()],
                ..Default::default()
            },
        );
        let run = with_bundled(&spec, &offering("hoshin"));
        assert!(matches!(run, Cow::Borrowed(_)));
        assert_eq!(run.plugins["hoshin"].env, ["TOKEN"]);
    }

    #[test]
    #[serial]
    fn materializes_hoshin_beside_kata() {
        let _home = crate::fsutil::testenv::with_home();
        let kata = ensure_materialized(BUILTIN_PLUGIN_NAME).unwrap();
        let hoshin = ensure_materialized("hoshin").unwrap();
        assert_ne!(kata, hoshin);
        assert!(hoshin
            .join("skills")
            .join("build")
            .join("SKILL.md")
            .is_file());
        assert!(ensure_materialized("nope").is_none());
    }
}
