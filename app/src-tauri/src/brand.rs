//! The Workbench's brand: the product's name, mark, fonts, corner radius and colours for a light and a dark
//! theme, read from a brand bundle at start-up.
//!
//! A bundle is a folder holding `brand.json` and the files it names. Its shape is Dojo's (`brand.json`,
//! `schemaVersion` 1, see Dojo's `docs/white-labelling.md`), so one folder brands both products: the Workbench
//! reads the parts it draws (`product`, `assets`, `typography`, `shape`, `themes`, `defaultTheme`) and accepts
//! Dojo's `modules`, `groups` and `terms` without using them. The bundle is checked the way Dojo checks it: every
//! colour token for both themes as six-digit hex, the asset files inside the folder, and WCAG AA contrast (4.5:1
//! for text pairs, 3:1 for the focus ring) in both themes. A bundle that fails is refused with every problem
//! listed; the Workbench never draws a half-branded window.
//!
//! Where the bundle comes from, first match wins: the folder `KATA_BRAND` names, then `<kata-home>/brand/`, then
//! the default bundle compiled in from `app/src-tauri/brand/kata/`.

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Component, Path, PathBuf};

/// Every colour token a brand supplies for each theme: spartan's semantic tokens, the same list as Dojo's
/// `COLOR_TOKENS`. The Workbench renders each as `--brand-<token>`.
pub const COLOR_TOKENS: [&str; 35] = [
    "background",
    "foreground",
    "card",
    "card-foreground",
    "popover",
    "popover-foreground",
    "primary",
    "primary-foreground",
    "secondary",
    "secondary-foreground",
    "muted",
    "muted-foreground",
    "accent",
    "accent-foreground",
    "destructive",
    "destructive-foreground",
    "border",
    "input",
    "ring",
    "success",
    "success-foreground",
    "warning",
    "warning-foreground",
    "info",
    "info-foreground",
    "sidebar",
    "sidebar-foreground",
    "sidebar-primary",
    "sidebar-primary-foreground",
    "sidebar-accent",
    "sidebar-accent-foreground",
    "sidebar-muted",
    "sidebar-muted-foreground",
    "sidebar-border",
    "sidebar-ring",
];

/// Text on a surface: each must clear 4.5:1. Dojo's list.
const TEXT_PAIRS: [(&str, &str); 11] = [
    ("primary-foreground", "primary"),
    ("secondary-foreground", "secondary"),
    ("destructive-foreground", "destructive"),
    ("accent-foreground", "accent"),
    ("muted-foreground", "muted"),
    ("card-foreground", "card"),
    ("popover-foreground", "popover"),
    ("foreground", "background"),
    ("sidebar-foreground", "sidebar"),
    ("sidebar-primary-foreground", "sidebar-primary"),
    ("sidebar-accent-foreground", "sidebar-accent"),
];

/// The focus ring on a surface: each must clear 3:1. Dojo's list.
const RING_PAIRS: [(&str, &str); 3] = [
    ("ring", "background"),
    ("ring", "card"),
    ("sidebar-ring", "sidebar"),
];

/// The top-level keys a bundle may carry: the Workbench's, and Dojo's that it accepts without using.
const KNOWN_KEYS: [&str; 10] = [
    "schemaVersion",
    "product",
    "assets",
    "typography",
    "shape",
    "themes",
    "defaultTheme",
    "modules",
    "groups",
    "terms",
];

/// A brand's two themes.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum Theme {
    Light,
    Dark,
}

/// The brand as the Workbench applies it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub struct BrandView {
    /// The product's name: the window title.
    pub name: String,
    /// The short name, where the full one does not fit.
    pub short_name: String,
    pub tagline: String,
    /// The stylesheet that themes the window: `--brand-<token>` for the light theme on `:root` and for the dark
    /// one on `:root.dark`, plus the fonts and the radius.
    pub css: String,
    /// The bundle's font stylesheet with every file it names inlined, or null when the bundle has none.
    pub fonts_css: Option<String>,
    /// The mark, as a data URL.
    pub logo_mark: String,
    /// The favicon, as a data URL.
    pub favicon: String,
    /// The theme to show: the one the engineer last picked, else the brand's default.
    pub theme: Theme,
    /// Where the bundle came from: a folder, or "built-in".
    pub source: String,
}

/// What loading the brand gave: the brand, or the bundle and every problem with it.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", tag = "kind")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(export, export_to = "../../../app/src/bindings/"))]
pub enum BrandLoad {
    Ready { brand: BrandView },
    Problem { source: String, issues: Vec<String> },
}

/// Where a bundle's files are read from.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Bundle {
    /// The default bundle compiled into the Workbench.
    BuiltIn,
    /// A folder on disk.
    Folder(PathBuf),
}

impl Bundle {
    fn label(&self) -> String {
        match self {
            Bundle::BuiltIn => "built-in".to_string(),
            Bundle::Folder(p) => p.display().to_string(),
        }
    }

    /// A file of the bundle by its path relative to the bundle folder. The path has been checked to stay inside.
    fn read(&self, rel: &str) -> Option<Vec<u8>> {
        match self {
            Bundle::BuiltIn => match rel {
                "brand.json" => Some(include_bytes!("../brand/kata/brand.json").to_vec()),
                "mark.svg" => Some(include_bytes!("../brand/kata/mark.svg").to_vec()),
                "favicon.svg" => Some(include_bytes!("../brand/kata/favicon.svg").to_vec()),
                _ => None,
            },
            Bundle::Folder(dir) => std::fs::read(dir.join(rel)).ok(),
        }
    }
}

/// The bundle to load: `KATA_BRAND`'s folder, then `<kata-home>/brand/` when that folder exists, then the built-in one.
pub fn locate(env: Option<&str>, kata_home: Option<&Path>) -> Bundle {
    if let Some(dir) = env.map(str::trim).filter(|d| !d.is_empty()) {
        return Bundle::Folder(PathBuf::from(dir));
    }
    match kata_home.map(|h| h.join("brand")) {
        Some(dir) if dir.is_dir() => Bundle::Folder(dir),
        _ => Bundle::BuiltIn,
    }
}

/// The checked parts of a bundle the Workbench draws.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Brand {
    pub name: String,
    pub short_name: String,
    pub tagline: String,
    pub logo_mark: String,
    pub favicon: String,
    pub sans: String,
    pub mono: String,
    pub stylesheet: Option<String>,
    pub radius: String,
    pub light: Vec<(String, String)>,
    pub dark: Vec<(String, String)>,
    pub default_theme: Theme,
}

/// Load and check a bundle, then build what the Workbench applies. `saved` is the theme the engineer last picked.
pub fn load(bundle: &Bundle, saved: Option<Theme>) -> BrandLoad {
    let source = bundle.label();
    let problem = |issues: Vec<String>| BrandLoad::Problem {
        source: source.clone(),
        issues,
    };
    let Some(bytes) = bundle.read("brand.json") else {
        return problem(vec![format!("brand.json not found in {source}")]);
    };
    let brand = match check(&bytes, |rel| bundle.read(rel).is_some()) {
        Ok(brand) => brand,
        Err(issues) => return problem(issues),
    };
    let asset = |rel: &str| bundle.read(rel).unwrap_or_default();
    let fonts_css = match &brand.stylesheet {
        Some(rel) => match inline_fonts(&String::from_utf8_lossy(&asset(rel)), rel, |f| {
            bundle.read(f)
        }) {
            Ok(css) => Some(css),
            Err(issues) => return problem(issues),
        },
        None => None,
    };
    let logo_mark = data_url(&brand.logo_mark, &asset(&brand.logo_mark));
    BrandLoad::Ready {
        brand: BrandView {
            css: css(&brand, &logo_mark),
            fonts_css,
            logo_mark,
            favicon: data_url(&brand.favicon, &asset(&brand.favicon)),
            theme: saved.unwrap_or(brand.default_theme),
            name: brand.name,
            short_name: brand.short_name,
            tagline: brand.tagline,
            source,
        },
    }
}

/// Check `brand.json` against Dojo's contract, collecting every problem. `exists` says whether a bundle file is there.
pub fn check(bytes: &[u8], exists: impl Fn(&str) -> bool) -> Result<Brand, Vec<String>> {
    let root: Value = serde_json::from_slice(bytes)
        .map_err(|e| vec![format!("brand.json is not valid JSON: {e}")])?;
    let Some(root) = root.as_object() else {
        return Err(vec!["brand.json must be a JSON object".to_string()]);
    };
    let mut issues = Vec::new();

    for key in root.keys() {
        if !KNOWN_KEYS.contains(&key.as_str()) {
            issues.push(format!("brand.json: unknown key {key}"));
        }
    }
    if root.get("schemaVersion").and_then(Value::as_i64) != Some(1) {
        issues.push("brand.json: schemaVersion must be 1".to_string());
    }

    let name = word(root, "product", "name", &mut issues);
    let short_name = word(root, "product", "shortName", &mut issues);
    let tagline = word(root, "product", "tagline", &mut issues);
    let logo_mark = asset(root, "assets", "logoMark", true, &exists, &mut issues);
    let favicon = asset(root, "assets", "favicon", true, &exists, &mut issues);
    let sans = word(root, "typography", "sans", &mut issues);
    let mono = word(root, "typography", "mono", &mut issues);
    let stylesheet = asset(
        root,
        "typography",
        "stylesheet",
        false,
        &exists,
        &mut issues,
    );
    let radius = word(root, "shape", "radius", &mut issues);
    if !radius.is_empty() && !is_radius(&radius) {
        issues.push("brand.json: shape.radius must be a length in rem or px".to_string());
    }
    let light = theme(root, "light", &mut issues);
    let dark = theme(root, "dark", &mut issues);
    let default_theme = match root.get("defaultTheme").and_then(Value::as_str) {
        Some("light") => Theme::Light,
        Some("dark") => Theme::Dark,
        _ => {
            issues.push("brand.json: defaultTheme must be 'light' or 'dark'".to_string());
            Theme::Dark
        }
    };
    for key in ["modules", "groups", "terms"] {
        if root.get(key).is_some_and(|v| !v.is_object()) {
            issues.push(format!("brand.json: {key} must be an object"));
        }
    }

    if !issues.is_empty() {
        return Err(issues);
    }
    Ok(Brand {
        name,
        short_name,
        tagline,
        logo_mark: logo_mark.unwrap_or_default(),
        favicon: favicon.unwrap_or_default(),
        sans,
        mono,
        stylesheet,
        radius,
        light,
        dark,
        default_theme,
    })
}

/// A required, non-empty string at `section.field`, trimmed; empty after recording the problem.
fn word(root: &Map<String, Value>, section: &str, field: &str, issues: &mut Vec<String>) -> String {
    let value = root
        .get(section)
        .and_then(Value::as_object)
        .and_then(|o| o.get(field))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default();
    if value.is_empty() {
        issues.push(format!("brand.json: {section}.{field} cannot be empty"));
    }
    value.to_string()
}

/// A file path at `section.field`, relative to the bundle folder, staying inside it, and present.
fn asset(
    root: &Map<String, Value>,
    section: &str,
    field: &str,
    required: bool,
    exists: &impl Fn(&str) -> bool,
    issues: &mut Vec<String>,
) -> Option<String> {
    let value = root
        .get(section)
        .and_then(Value::as_object)
        .and_then(|o| o.get(field));
    let Some(value) = value else {
        if required {
            issues.push(format!("brand.json: {section}.{field} is missing"));
        }
        return None;
    };
    let path = value.as_str().unwrap_or_default();
    if !is_inside(path) {
        issues.push(format!(
            "brand.json: {section}.{field} must be a relative path inside the bundle folder"
        ));
        return None;
    }
    if !exists(path) {
        issues.push(format!(
            "brand.json: {section}.{field} names {path}, which is not in the bundle"
        ));
        return None;
    }
    Some(path.to_string())
}

/// Dojo's asset rule: starts with a letter or digit, only `[A-Za-z0-9._/-]`, and no `..` segment.
fn is_inside(path: &str) -> bool {
    let mut chars = path.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && path
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._/-".contains(c))
        && Path::new(path)
            .components()
            .all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}

/// A length in rem or px: digits, an optional fraction, then the unit.
fn is_radius(radius: &str) -> bool {
    let number = radius
        .strip_suffix("rem")
        .or_else(|| radius.strip_suffix("px"))
        .unwrap_or("");
    let mut parts = number.splitn(2, '.');
    let whole = parts.next().unwrap_or("");
    let digits = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit());
    digits(whole) && parts.next().is_none_or(digits)
}

/// Every token of one theme, checked for shape and contrast.
fn theme(root: &Map<String, Value>, name: &str, issues: &mut Vec<String>) -> Vec<(String, String)> {
    let Some(theme) = root
        .get("themes")
        .and_then(Value::as_object)
        .and_then(|t| t.get(name))
        .and_then(Value::as_object)
    else {
        issues.push(format!("brand.json: themes.{name} is missing"));
        return Vec::new();
    };
    for key in theme.keys() {
        if !COLOR_TOKENS.contains(&key.as_str()) {
            issues.push(format!(
                "brand.json: themes.{name}.{key} is not a colour token"
            ));
        }
    }
    let mut colors = Vec::new();
    for token in COLOR_TOKENS {
        match theme.get(token).and_then(Value::as_str).filter(|v| is_hex(v)) {
            Some(hex) => colors.push((token.to_string(), hex.to_ascii_lowercase())),
            None => issues.push(format!(
                "brand.json: themes.{name}.{token} must be a six-digit hex colour, for example #1e92d8"
            )),
        }
    }
    let find = |t: &str| colors.iter().find(|(k, _)| k == t).map(|(_, v)| v.as_str());
    let pairs = TEXT_PAIRS
        .iter()
        .map(|p| (p, 4.5))
        .chain(RING_PAIRS.iter().map(|p| (p, 3.0)));
    for ((fg, bg), floor) in pairs {
        if let (Some(f), Some(b)) = (find(fg), find(bg)) {
            let ratio = contrast(f, b);
            if ratio < floor {
                issues.push(format!(
                    "brand.json: themes.{name} contrast {fg} on {bg} is {ratio:.2}:1 (minimum {floor:.1}:1)"
                ));
            }
        }
    }
    colors
}

fn is_hex(v: &str) -> bool {
    v.len() == 7 && v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit())
}

/// The WCAG 2 contrast ratio of two six-digit hex colours.
pub fn contrast(a: &str, b: &str) -> f64 {
    let (la, lb) = (luminance(a), luminance(b));
    (la.max(lb) + 0.05) / (la.min(lb) + 0.05)
}

fn luminance(hex: &str) -> f64 {
    let channel = |i: usize| {
        let v = f64::from(u8::from_str_radix(&hex[i..i + 2], 16).unwrap_or(0)) / 255.0;
        if v <= 0.03928 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/// The stylesheet that themes the Workbench. The Workbench's own tokens (`src/styles/kata/tokens/colors.css`)
/// derive from the `--brand-*` tokens, so this is the one place a brand's values enter the page. `mark` is the
/// mark as a data URL; the seal draws it from `--brand-mark`.
pub fn css(brand: &Brand, mark: &str) -> String {
    let colors = |theme: &[(String, String)]| {
        theme
            .iter()
            .map(|(k, v)| format!("  --brand-{k}: {v};"))
            .collect::<Vec<_>>()
            .join("\n")
    };
    format!(
        "/* Generated from a brand bundle by kata-app's brand.rs. Do not edit. */\n\
         :root {{\n  color-scheme: light;\n  --brand-font-sans: {};\n  --brand-font-mono: {};\n  --brand-radius: {};\n  --brand-mark: url(\"{}\");\n{}\n}}\n\n\
         :root.dark {{\n  color-scheme: dark;\n{}\n}}\n",
        font_stack(&brand.sans, "system-ui, -apple-system, sans-serif"),
        font_stack(&brand.mono, "ui-monospace, 'SF Mono', Menlo, monospace"),
        brand.radius,
        mark,
        colors(&brand.light),
        colors(&brand.dark),
    )
}

/// A family name, quoted, then the fallbacks, so a missing font still falls back cleanly.
fn font_stack(family: &str, fallback: &str) -> String {
    let clean: String = family
        .chars()
        .filter(|c| !matches!(c, '\'' | '"' | '\\' | ';' | '{' | '}' | '<' | '>'))
        .collect();
    format!("'{clean}', {fallback}")
}

/// The bundle's font stylesheet with each `url(...)` it names replaced by the file as a data URL, so the page
/// needs no access to the bundle folder. A url outside the bundle, or a file missing from it, is a problem.
fn inline_fonts(
    css: &str,
    sheet: &str,
    read: impl Fn(&str) -> Option<Vec<u8>>,
) -> Result<String, Vec<String>> {
    let base = Path::new(sheet).parent().unwrap_or(Path::new(""));
    let mut out = String::with_capacity(css.len());
    let mut issues = Vec::new();
    let mut rest = css;
    while let Some(at) = rest.find("url(") {
        out.push_str(&rest[..at + 4]);
        rest = &rest[at + 4..];
        let Some(end) = rest.find(')') else {
            issues.push(format!("{sheet}: an url( is not closed"));
            break;
        };
        let raw = rest[..end].trim().trim_matches(|c| c == '\'' || c == '"');
        let rel = raw.strip_prefix("./").unwrap_or(raw);
        let joined = base.join(rel).to_string_lossy().replace('\\', "/");
        if raw.starts_with("data:") {
            out.push_str(&rest[..end]);
        } else if !is_inside(&joined) {
            issues.push(format!(
                "{sheet}: {raw} must be a relative path inside the bundle folder"
            ));
        } else if let Some(bytes) = read(&joined) {
            out.push_str(&data_url(&joined, &bytes));
        } else {
            issues.push(format!("{sheet}: {raw} is not in the bundle"));
        }
        rest = &rest[end..];
    }
    out.push_str(rest);
    if issues.is_empty() {
        Ok(out)
    } else {
        Err(issues)
    }
}

fn data_url(name: &str, bytes: &[u8]) -> String {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    let mime = match ext.as_str() {
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "ico" => "image/x-icon",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => "application/octet-stream",
    };
    format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

fn theme_file() -> Option<PathBuf> {
    kata_sdlc::store::workbench_dir().map(|d| d.join("theme.json"))
}

/// The theme the engineer last picked, or none.
pub fn saved_theme_in(path: &Path) -> Option<Theme> {
    let text = std::fs::read_to_string(path).ok()?;
    let value: Value = serde_json::from_str(&text).ok()?;
    serde_json::from_value(value.get("theme")?.clone()).ok()
}

pub fn save_theme_to(path: &Path, theme: Theme) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, serde_json::json!({ "theme": theme }).to_string())
}

/// The brand this Workbench runs under, with the theme to show.
pub fn current() -> BrandLoad {
    let env = std::env::var("KATA_BRAND").ok();
    let home = kata_sdlc::store::workbench_dir().and_then(|d| d.parent().map(Path::to_path_buf));
    let saved = theme_file().and_then(|f| saved_theme_in(&f));
    load(&locate(env.as_deref(), home.as_deref()), saved)
}

/// Remember the theme the engineer picked.
pub fn save_theme(theme: Theme) -> Result<(), String> {
    let file = theme_file().ok_or("no home folder to keep the theme in")?;
    save_theme_to(&file, theme).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn built_in() -> Brand {
        let bundle = Bundle::BuiltIn;
        check(&bundle.read("brand.json").unwrap(), |r| {
            bundle.read(r).is_some()
        })
        .unwrap()
    }

    /// A copy of a valid bundle as JSON, to break one thing in.
    fn json() -> Value {
        serde_json::from_slice(include_bytes!("../brand/kata/brand.json")).unwrap()
    }

    fn issues_of(v: &Value) -> Vec<String> {
        check(v.to_string().as_bytes(), |_| true).unwrap_err()
    }

    #[test]
    fn the_built_in_bundle_is_valid() {
        let brand = built_in();
        assert_eq!(brand.short_name, "Kata");
        assert_eq!(brand.default_theme, Theme::Dark);
        assert_eq!(brand.light.len(), COLOR_TOKENS.len());
    }

    /// The Workbench's own stylesheet (`app/src/styles/kata/tokens/brand.css`) is the built-in bundle rendered, so a
    /// plain browser and the first paint show the default brand. `KATA_BLESS_BRAND=1` rewrites it.
    #[test]
    fn the_default_brand_stylesheet_is_fresh() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/styles/kata/tokens/brand.css");
        let brand = built_in();
        let mark = data_url(
            &brand.logo_mark,
            &Bundle::BuiltIn.read(&brand.logo_mark).unwrap(),
        );
        let fresh = css(&brand, &mark);
        if std::env::var_os("KATA_BLESS_BRAND").is_some() {
            std::fs::write(&path, &fresh).unwrap();
        }
        let on_disk = std::fs::read_to_string(&path)
            .unwrap_or_default()
            .replace("\r\n", "\n");
        assert_eq!(
            on_disk, fresh,
            "brand.css is stale: run KATA_BLESS_BRAND=1 cargo test -p kata-app the_default_brand_stylesheet_is_fresh"
        );
    }

    /// Dojo's two sample bundles, copied from Dojo's `shell/deployments/`, are accepted unchanged.
    #[test]
    fn dojo_bundles_are_accepted() {
        for name in ["dojo", "support-example"] {
            let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("tests/brands")
                .join(name);
            match load(&Bundle::Folder(dir), None) {
                BrandLoad::Ready { brand } => {
                    assert!(brand.css.contains(":root.dark"));
                    assert!(brand.logo_mark.starts_with("data:image/svg+xml;base64,"));
                }
                BrandLoad::Problem { issues, .. } => panic!("{name}: {issues:?}"),
            }
        }
    }

    #[test]
    fn a_font_stylesheet_is_inlined() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/brands/dojo");
        let BrandLoad::Ready { brand } = load(&Bundle::Folder(dir), None) else {
            panic!("dojo bundle refused");
        };
        let fonts = brand.fonts_css.unwrap();
        assert!(fonts.contains("url(data:font/woff2;base64,"));
        assert!(!fonts.contains("./fonts/"));
    }

    #[test]
    fn every_problem_is_listed_together() {
        let mut v = json();
        v["product"]["name"] = Value::from("  ");
        v["themes"]["dark"]["primary"] = Value::from("blue");
        v["shape"]["radius"] = Value::from("5em");
        v["extra"] = Value::from(1);
        let issues = issues_of(&v);
        assert!(issues.contains(&"brand.json: product.name cannot be empty".to_string()));
        assert!(issues
            .iter()
            .any(|i| i.starts_with("brand.json: themes.dark.primary must be")));
        assert!(
            issues.contains(&"brand.json: shape.radius must be a length in rem or px".to_string())
        );
        assert!(issues.contains(&"brand.json: unknown key extra".to_string()));
    }

    #[test]
    fn low_contrast_is_refused_in_either_theme() {
        let mut v = json();
        v["themes"]["light"]["foreground"] = Value::from("#dddddd");
        v["themes"]["dark"]["ring"] = Value::from("#111111");
        let issues = issues_of(&v);
        assert!(issues.iter().any(
            |i| i.starts_with("brand.json: themes.light contrast foreground on background is")
        ));
        assert!(issues
            .iter()
            .any(|i| i.starts_with("brand.json: themes.dark contrast ring on background is")));
    }

    #[test]
    fn an_asset_outside_the_bundle_or_missing_is_refused() {
        let mut v = json();
        v["assets"]["logoMark"] = Value::from("../mark.svg");
        v["assets"]["favicon"] = Value::from("gone.svg");
        let issues = check(v.to_string().as_bytes(), |r| r != "gone.svg").unwrap_err();
        assert!(issues.contains(
            &"brand.json: assets.logoMark must be a relative path inside the bundle folder"
                .to_string()
        ));
        assert!(issues.contains(
            &"brand.json: assets.favicon names gone.svg, which is not in the bundle".to_string()
        ));
    }

    #[test]
    fn a_missing_brand_json_is_a_problem_not_the_default() {
        let dir = tempfile::tempdir().unwrap();
        match load(&Bundle::Folder(dir.path().to_path_buf()), None) {
            BrandLoad::Problem { issues, .. } => {
                assert!(issues[0].starts_with("brand.json not found"))
            }
            BrandLoad::Ready { .. } => panic!("an empty folder must not fall back"),
        }
    }

    #[test]
    fn the_saved_theme_wins_over_the_default() {
        let BrandLoad::Ready { brand } = load(&Bundle::BuiltIn, Some(Theme::Light)) else {
            panic!("built-in refused");
        };
        assert_eq!(brand.theme, Theme::Light);
        let BrandLoad::Ready { brand } = load(&Bundle::BuiltIn, None) else {
            panic!("built-in refused");
        };
        assert_eq!(brand.theme, Theme::Dark);
    }

    #[test]
    fn the_theme_is_remembered() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("workbench/theme.json");
        assert_eq!(saved_theme_in(&file), None);
        save_theme_to(&file, Theme::Light).unwrap();
        assert_eq!(saved_theme_in(&file), Some(Theme::Light));
    }

    #[test]
    fn the_bundle_is_found_env_first_then_home_then_built_in() {
        let home = tempfile::tempdir().unwrap();
        assert_eq!(locate(None, Some(home.path())), Bundle::BuiltIn);
        assert_eq!(locate(Some("  "), None), Bundle::BuiltIn);
        std::fs::create_dir(home.path().join("brand")).unwrap();
        assert_eq!(
            locate(None, Some(home.path())),
            Bundle::Folder(home.path().join("brand"))
        );
        assert_eq!(
            locate(Some("/brands/harbor"), Some(home.path())),
            Bundle::Folder(PathBuf::from("/brands/harbor"))
        );
    }

    #[test]
    fn a_radius_is_rem_or_px() {
        assert!(is_radius("5px") && is_radius("0.375rem") && is_radius("12rem"));
        assert!(!is_radius("5") && !is_radius(".5rem") && !is_radius("5em") && !is_radius("1.rem"));
    }

    #[test]
    fn font_names_cannot_break_out_of_the_stylesheet() {
        assert_eq!(font_stack("A'}; b{x", "serif"), "'A bx', serif");
    }
}
