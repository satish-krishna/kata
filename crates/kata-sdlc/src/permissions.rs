//! Claude's rule shape for a path, the one owner of it for the repository mode's runs.
//!
//! Only `Edit(path)` rules are checked by claude's file permissions (they cover `Write` and every other
//! editing tool). On Windows claude matches only the colon-less, lowercase-drive form, so `D:\ws` is
//! `//d/ws`; the proofs in `crates/kata-core/tests/run_it.rs` take their rule strings from [`rule_path`].

use std::path::Path;

/// The path with forward slashes and no trailing slash.
pub(crate) fn slashes(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_string()
}

/// A path in claude's absolute-path rule form: `//` then the path with forward slashes. On Windows
/// claude matches only the colon-less, lowercase-drive form (`D:\ws` becomes `//d/ws`).
pub fn rule_path(path: &Path) -> String {
    let s = slashes(path);
    let b = s.as_bytes();
    if b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b.len() == 2 || b[2] == b'/')
    {
        let rest = if b.len() == 2 { "" } else { &s[3..] };
        return format!("//{}/{}", s[..1].to_lowercase(), rest);
    }
    format!("//{}", s.trim_start_matches('/'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rule_path_drops_the_colon_and_lowercases_the_drive() {
        assert_eq!(rule_path(Path::new(r"D:\ws")), "//d/ws");
        assert_eq!(rule_path(Path::new("D:/ws/")), "//d/ws");
        assert_eq!(rule_path(Path::new("C:/Users/u")), "//c/Users/u");
        assert_eq!(rule_path(Path::new("/home/u/ws")), "//home/u/ws");
        assert_eq!(rule_path(Path::new("D:")), "//d/");
    }
}
