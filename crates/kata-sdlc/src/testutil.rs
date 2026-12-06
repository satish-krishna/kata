//! Git fixtures for tests.
use crate::git::{self, GitError};
use std::path::{Path, PathBuf};

fn exec(dir: &Path, args: &[&str]) -> Result<Vec<u8>, GitError> {
    let fail = |stderr: String| GitError {
        args: args.join(" "),
        stderr,
    };
    let mut cmd = std::process::Command::new("git");
    cmd.arg("-C").arg(dir).args(args);
    let out = cmd.output().map_err(|e| fail(e.to_string()))?;
    if !out.status.success() {
        return Err(fail(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }
    Ok(out.stdout)
}

/// Run `git -C <dir> <args>` and return stdout without its trailing newline.
pub fn run(dir: &Path, args: &[&str]) -> Result<String, GitError> {
    exec(dir, args).map(|out| {
        String::from_utf8_lossy(&out)
            .trim_end_matches(['\r', '\n'])
            .to_string()
    })
}

/// Create `<dir>/<name>` as a git repo with a local identity and one commit on `main`.
pub fn repo(dir: &Path, name: &str) -> PathBuf {
    let path = dir.join(name);
    std::fs::create_dir_all(&path).unwrap();
    git::run(&path, &["init", "-q", "-b", "main"]).unwrap();
    git::run(&path, &["config", "user.name", "Test"]).unwrap();
    git::run(&path, &["config", "user.email", "test@example.com"]).unwrap();
    git::run(&path, &["config", "commit.gpgsign", "false"]).unwrap();
    commit_file(&path, "README.md", "init\n", "init");
    path
}

/// Write `rel` (creating parents), stage it, and commit.
pub fn commit_file(repo: &Path, rel: &str, contents: &str, msg: &str) {
    let file = repo.join(rel);
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    std::fs::write(&file, contents).unwrap();
    git::run(repo, &["add", "--", rel]).unwrap();
    git::run(repo, &["commit", "-q", "-m", msg]).unwrap();
}

/// Write `rel` (creating parents) without staging it.
pub fn write(repo: &Path, rel: &str, contents: &str) {
    let file = repo.join(rel);
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    std::fs::write(file, contents).unwrap();
}
