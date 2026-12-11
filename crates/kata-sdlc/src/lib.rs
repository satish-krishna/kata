//! The hoshin 3.x repository mode: a repository's systems, changes and documents read from its files, the
//! offers a change's stage allows, the run-spec of each hoshin skill, and the Workbench's own local settings.
#![cfg_attr(test, allow(clippy::disallowed_methods))]

pub mod frontmatter;
pub mod git;
pub mod permissions;
pub mod repo;
pub mod store;
pub mod tracker;

#[cfg(test)]
mod testutil;
