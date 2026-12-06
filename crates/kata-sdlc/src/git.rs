//! Repository reads, done with libgit2 so that reading works on a machine without git installed.
//! A failed operation is a `GitError`: `args` names the git command the operation replaces and
//! `stderr` carries libgit2's message.
use git2::{ErrorCode, Oid};
use std::collections::{HashMap, HashSet};
use std::path::Path;

/// A failed repository operation: the git command it replaces and the reason.
#[derive(Debug, thiserror::Error)]
#[error("git {args}: {stderr}")]
pub struct GitError {
    pub args: String,
    pub stderr: String,
}

impl GitError {
    /// A libgit2 failure reported the way a failed git command was: `action` names the command the
    /// operation replaces and `stderr` is libgit2's message. A lock error always names `index.lock`.
    pub fn from_git2(action: &str, e: git2::Error) -> GitError {
        let mut stderr = e.message().to_string();
        if e.code() == ErrorCode::Locked && !stderr.contains("index.lock") {
            stderr = format!("{stderr}: index.lock");
        }
        GitError {
            args: action.to_string(),
            stderr,
        }
    }
}

fn utf8(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// A repository opened for reading.
pub struct Repo {
    inner: git2::Repository,
}

impl Repo {
    pub fn open(path: &Path) -> Result<Repo, GitError> {
        git2::Repository::open(path)
            .map(|inner| Repo { inner })
            .map_err(|e| GitError::from_git2("rev-parse --git-dir", e))
    }

    /// How many commits `rev-list --count <rev>..HEAD -- <include> <:(exclude) each of exclude>` counts.
    pub fn count_since(
        &self,
        rev: &str,
        include: &[&str],
        exclude: &[&str],
    ) -> Result<u32, GitError> {
        self.simplified_since(rev, include, exclude)
            .map(|ids| ids.len() as u32)
    }

    fn simplified_since(
        &self,
        rev: &str,
        include: &[&str],
        exclude: &[&str],
    ) -> Result<Vec<Oid>, GitError> {
        let fail = |e| GitError::from_git2(&format!("rev-list {rev}..HEAD"), e);
        let tip = self
            .inner
            .revparse_single(rev)
            .and_then(|o| o.peel_to_commit())
            .map_err(fail)?
            .id();
        let head = self
            .inner
            .head()
            .and_then(|h| h.peel_to_commit())
            .map_err(fail)?
            .id();

        let keep = |path: &str| {
            let under = |p: &&str| {
                *p == "." || *p == path || path.strip_prefix(*p).is_some_and(|r| r.starts_with('/'))
            };
            (include.is_empty() || include.iter().any(under)) && !exclude.iter().any(under)
        };
        let changes = |old: Option<Oid>, new: Oid| -> Result<bool, GitError> {
            let old = old
                .map(|id| self.inner.find_tree(id))
                .transpose()
                .map_err(fail)?;
            let new = self.inner.find_tree(new).map_err(fail)?;
            let diff = self
                .inner
                .diff_tree_to_tree(old.as_ref(), Some(&new), None)
                .map_err(fail)?;
            Ok(diff.deltas().any(|d| {
                [d.old_file().path(), d.new_file().path()]
                    .into_iter()
                    .flatten()
                    .any(|p| keep(&utf8(p)))
            }))
        };
        let mut meta: HashMap<Oid, (i64, Vec<Oid>, Oid)> = HashMap::new();
        let mut load = |id: Oid| -> Result<(i64, Vec<Oid>, Oid), GitError> {
            if let Some(found) = meta.get(&id) {
                return Ok(found.clone());
            }
            let c = self.inner.find_commit(id).map_err(fail)?;
            let found = (
                c.time().seconds(),
                c.parent_ids().collect::<Vec<_>>(),
                c.tree_id(),
            );
            meta.insert(id, found.clone());
            Ok(found)
        };

        // This follows git's own walk for a range with paths (`limit_list` and
        // `try_to_simplify_commit`), including the order commits come off the queue: which parents
        // count as outside the range when a commit is looked at depends on how far the hiding of
        // the range's ancestors has spread by then.
        let mut queue: Vec<(i64, Oid)> = Vec::new();
        let mut hidden: HashSet<Oid> = HashSet::new();
        let mut seen: HashSet<Oid> = HashSet::new();
        let mut parsed: HashSet<Oid> = HashSet::new();
        let insert = |queue: &mut Vec<(i64, Oid)>, time: i64, id: Oid| {
            let at = queue
                .iter()
                .position(|(t, _)| *t < time)
                .unwrap_or(queue.len());
            queue.insert(at, (time, id));
        };
        // `mark_parents_uninteresting`: hide the parents, and go on through those already parsed.
        fn hide_parents(
            of: Oid,
            hidden: &mut HashSet<Oid>,
            parsed: &HashSet<Oid>,
            load: &mut dyn FnMut(Oid) -> Result<(i64, Vec<Oid>, Oid), GitError>,
        ) -> Result<(), GitError> {
            let mut todo: Vec<Oid> = load(of)?.1;
            while let Some(mut id) = todo.pop() {
                loop {
                    if hidden.contains(&id) {
                        break;
                    }
                    hidden.insert(id);
                    if !parsed.contains(&id) {
                        break;
                    }
                    let parents = load(id)?.1;
                    let Some((first, rest)) = parents.split_first() else {
                        break;
                    };
                    todo.extend(rest.iter().copied());
                    id = *first;
                }
            }
            Ok(())
        }

        for id in [head, tip] {
            parsed.insert(id);
            seen.insert(id);
            let time = load(id)?.0;
            insert(&mut queue, time, id);
        }
        hidden.insert(tip);
        hide_parents(tip, &mut hidden, &parsed, &mut load)?;

        let mut date = i64::MAX;
        let mut slop = 5;
        let mut listed: Vec<Oid> = Vec::new();
        let mut treesame: HashSet<Oid> = HashSet::new();
        while !queue.is_empty() {
            let (_, id) = queue.remove(0);
            let (time, parents, tree) = load(id)?;
            if hidden.contains(&id) {
                for p in &parents {
                    hidden.insert(*p);
                    parsed.insert(*p);
                    if !load(*p)?.1.is_empty() {
                        hide_parents(*p, &mut hidden, &parsed, &mut load)?;
                    }
                    if seen.insert(*p) {
                        let t = load(*p)?.0;
                        insert(&mut queue, t, *p);
                    }
                }
                hide_parents(id, &mut hidden, &parsed, &mut load)?;
                slop = match queue.first() {
                    None => 0,
                    Some((t, _)) if date <= *t => 5,
                    Some(_) if queue.iter().any(|(_, q)| !hidden.contains(q)) => 5,
                    Some(_) => slop - 1,
                };
                if slop > 0 {
                    continue;
                }
                break;
            }
            // `try_to_simplify_commit`
            let mut follow = parents.clone();
            let same;
            if parents.is_empty() {
                same = !changes(None, tree)?;
            } else {
                let mut relevant_parents = 0;
                let mut relevant_change = false;
                let mut irrelevant_change = false;
                let mut early = None;
                for p in &parents {
                    // The commit named by `rev` counts as inside the range here, as git decides it:
                    // pinned by the parity runs against merges whose tree equals a parent's.
                    let relevant = !hidden.contains(p) || *p == tip;
                    if relevant {
                        relevant_parents += 1;
                    }
                    let differs = changes(Some(load(*p)?.2), tree)?;
                    if !differs {
                        if relevant {
                            early = Some(*p);
                            break;
                        }
                    } else if relevant {
                        relevant_change = true;
                    } else {
                        irrelevant_change = true;
                    }
                }
                match early {
                    Some(p) => {
                        follow = vec![p];
                        same = true;
                    }
                    None => {
                        same = !(if relevant_parents > 0 {
                            relevant_change
                        } else {
                            irrelevant_change
                        });
                    }
                }
            }
            for p in follow {
                parsed.insert(p);
                if seen.insert(p) {
                    let t = load(p)?.0;
                    insert(&mut queue, t, p);
                }
            }
            date = time;
            listed.push(id);
            if same {
                treesame.insert(id);
            }
        }
        Ok(listed
            .into_iter()
            .filter(|id| !hidden.contains(id) && !treesame.contains(id))
            .collect())
    }

    /// The checked-out branch; `None` on a detached or unborn `HEAD`.
    pub(crate) fn current_branch(&self) -> Option<String> {
        self.inner.head().ok()?.peel_to_commit().ok()?;
        let head = self.inner.find_reference("HEAD").ok()?;
        let name = String::from_utf8_lossy(head.symbolic_target_bytes()?).into_owned();
        name.strip_prefix("refs/heads/")
            .filter(|b| !b.is_empty())
            .map(str::to_string)
    }
}

#[cfg(test)]
pub use crate::testutil::run;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn run_reports_stderr() {
        let tmp = tempfile::tempdir().unwrap();
        let err = run(tmp.path(), &["rev-parse", "HEAD"]).unwrap_err();
        assert!(
            err.to_string().starts_with("git rev-parse HEAD:"),
            "got: {err}"
        );
    }

    #[test]
    fn a_lock_error_names_index_lock() {
        let e = git2::Error::new(
            ErrorCode::Locked,
            git2::ErrorClass::Index,
            "failed to lock file",
        );
        assert!(GitError::from_git2("commit", e)
            .stderr
            .contains("index.lock"));
    }
}
