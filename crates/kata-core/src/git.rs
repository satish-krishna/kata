//! The per-file line counts of a diff, the way `git diff --numstat` gives them.

use git2::{Delta, Diff, Patch};

/// What one file of a diff adds and removes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct FileCounts {
    pub added: u32,
    pub removed: u32,
    /// libgit2 treats the file as binary (a NUL byte, a binary attribute, or a high share of
    /// control characters). A binary file has no line counts.
    pub binary: bool,
}

/// The line counts of the file at `index` in `diff`, the way `git diff --numstat` gives them, with
/// binary detection from libgit2's patch flags.
///
/// A renamed file has its lines counted unless `renames_count_lines` is false, in which case it
/// reports zero added and removed lines (and no patch is built for it). A file that has no patch
/// reports zero lines and the binary flag of its delta.
pub fn file_counts(
    diff: &Diff<'_>,
    index: usize,
    renames_count_lines: bool,
) -> Result<FileCounts, git2::Error> {
    if !renames_count_lines {
        if let Some(delta) = diff.get_delta(index) {
            if delta.status() == Delta::Renamed {
                return Ok(FileCounts::default());
            }
        }
    }
    Ok(match Patch::from_diff(diff, index)? {
        Some(patch) => {
            let (_, added, removed) = patch.line_stats()?;
            let binary = patch.delta().flags().is_binary();
            counts(added, removed, binary)
        }
        None => {
            let binary = diff.get_delta(index).is_some_and(|d| d.flags().is_binary());
            counts(0, 0, binary)
        }
    })
}

fn counts(added: usize, removed: usize, binary: bool) -> FileCounts {
    FileCounts {
        added: if binary { 0 } else { added as u32 },
        removed: if binary { 0 } else { removed as u32 },
        binary,
    }
}
