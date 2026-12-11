//! `kata changes`: the repository mode's reads and edits as JSON, for hosts that cannot link `kata-sdlc` in
//! process (Dojo, through `Kata.Workflows`). Every answer is the same value the Workbench gets from the library,
//! so the two hosts cannot disagree about a change.
//!
//! Exit codes: 0 with the JSON answer on stdout; 1 when the change does not offer the edit asked for (or, for
//! `delete`, its build has started); 2 when the
//! folder, system or change cannot be read (the reason on stderr).

use clap::{Subcommand, ValueEnum};
use kata_sdlc::repo::{
    accept, checks, delete, diff, knowledge, machine, runspec, stage::HoshinAction, view,
};
use kata_sdlc::tracker::{self, Access, TicketError, TrackerKind, TrackerSetup};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

#[derive(Subcommand)]
pub enum ChangesCmd {
    /// Whether this machine can run the repository mode: the hoshin plugin 3.0.0 or later, and Node.js 22.18 or later or Bun.
    Ready {
        /// Find a project-scoped plugin from this folder too.
        #[arg(long)]
        workdir: Option<PathBuf>,
        /// Use the plugin in this folder instead of the one the catalog finds.
        #[arg(long)]
        plugin: Option<PathBuf>,
    },
    /// The repository a folder is in: its systems, context files and changes.
    Repo { folder: PathBuf },
    /// One change in full.
    Show {
        folder: PathBuf,
        system: String,
        change: String,
    },
    /// Every system's knowledge: each file of each repository's context folder, and the system's `policies.md`.
    Context { folder: PathBuf },
    /// What the change's branch changed against the default branch: each file, committed or not, with its hunks,
    /// and the files each build task's commit changed.
    Diff {
        folder: PathBuf,
        system: String,
        change: String,
    },
    /// Accept or reject the change's intent, spec or plan (edits its `status` line, commits nothing).
    Set {
        folder: PathBuf,
        system: String,
        change: String,
        edit: Edit,
    },
    /// Delete a change whose build has not started: removes its folder under `intent/` (commits nothing, keeps its
    /// branch) and prints the repository as it reads after.
    Delete {
        folder: PathBuf,
        system: String,
        change: String,
    },
    /// The run-spec of a run of a hoshin skill: `request` is a JSON `HoshinRunRequest`
    /// (`{"kind":"change","system":..,"change":..,"action":"build","note":..}`, `{"kind":"newChange",..}` or
    /// `{"kind":"context",..}`). Start it with `kata run`.
    Runspec { folder: PathBuf, request: String },
    /// Tickets, for a system whose `intent/<system>/tracker.json` names Jira or a GitHub project. On only when
    /// `KATA_TICKETS_ENABLED` is `1`; the Jira email comes from `KATA_JIRA_EMAIL`, and each token from
    /// `KATA_JIRA_TOKEN` or `KATA_GITHUB_TOKEN`, else the credential store.
    #[command(subcommand)]
    Ticket(TicketCmd),
    /// Run the plugin's checks that apply to the change where it stands.
    Check {
        folder: PathBuf,
        system: String,
        change: String,
        /// Use the plugin in this folder instead of the one the catalog finds.
        #[arg(long)]
        plugin: Option<PathBuf>,
    },
}

#[derive(Subcommand)]
pub enum TicketCmd {
    /// Which systems have a tracker, and whether a token is kept for each site.
    Status { folder: PathBuf },
    /// One ticket: key, summary, description, status, URL and the fields `tracker.json` maps.
    Show {
        folder: PathBuf,
        system: String,
        key: String,
    },
    /// The moves the ticket can make now: Jira's transitions, or the GitHub project's other Status options.
    Moves {
        folder: PathBuf,
        system: String,
        key: String,
    },
    /// Move the ticket with one of its moves (by id), filling the `tracker.json` defaults it takes; prints the
    /// ticket as it reads after.
    Move {
        folder: PathBuf,
        system: String,
        key: String,
        id: String,
    },
    /// The account the token signs in as, to test the setup.
    Whoami { folder: PathBuf, system: String },
    /// Set a system's tracker and site in its `intent/<system>/tracker.json`, making the file the first time;
    /// prints the status after. `setup` is a JSON `TrackerSetup`: `{"tracker":"jira","host":..,"project":..}` or
    /// `{"tracker":"github","host":..,"owner":..,"number":..,"repository":..,"statusField":..}`.
    Setup {
        folder: PathBuf,
        system: String,
        setup: String,
    },
    /// Keep a token for a tracker's site in the credential store, read from standard input (never an argument).
    /// An empty input forgets the site's token.
    Login {
        #[arg(long, value_enum)]
        tracker: TrackerArg,
        #[arg(long)]
        host: String,
    },
}

#[derive(Clone, Copy, ValueEnum)]
pub enum TrackerArg {
    Jira,
    Github,
}

impl From<TrackerArg> for TrackerKind {
    fn from(t: TrackerArg) -> TrackerKind {
        match t {
            TrackerArg::Jira => TrackerKind::Jira,
            TrackerArg::Github => TrackerKind::GitHub,
        }
    }
}

#[derive(Clone, Copy, ValueEnum)]
pub enum Edit {
    AcceptIntent,
    RejectIntent,
    AcceptSpec,
    RejectSpec,
    AcceptPlan,
    RejectPlan,
}

impl From<Edit> for HoshinAction {
    fn from(edit: Edit) -> HoshinAction {
        match edit {
            Edit::AcceptIntent => HoshinAction::AcceptIntent,
            Edit::RejectIntent => HoshinAction::RejectIntent,
            Edit::AcceptSpec => HoshinAction::AcceptSpec,
            Edit::RejectSpec => HoshinAction::RejectSpec,
            Edit::AcceptPlan => HoshinAction::AcceptPlan,
            Edit::RejectPlan => HoshinAction::RejectPlan,
        }
    }
}

fn print(value: &impl Serialize) -> ExitCode {
    match serde_json::to_string_pretty(value) {
        Ok(json) => {
            println!("{json}");
            ExitCode::SUCCESS
        }
        Err(e) => fail(e),
    }
}

fn fail(e: impl std::fmt::Display) -> ExitCode {
    eprintln!("error: {e}");
    ExitCode::from(2)
}

fn root(folder: &Path) -> Result<PathBuf, view::OpenError> {
    view::root_of(folder)
}

pub fn run(cmd: ChangesCmd) -> ExitCode {
    match cmd {
        ChangesCmd::Ready { workdir, plugin } => {
            let machine = match plugin {
                Some(dir) => machine::Machine::detect(Some(&dir)),
                None => machine::Machine::detect_in(workdir.as_deref()),
            };
            print(&machine::readiness(&machine))
        }
        ChangesCmd::Repo { folder } => match view::repo(&folder) {
            Ok(repo) => print(&repo),
            Err(e) => fail(e),
        },
        ChangesCmd::Show {
            folder,
            system,
            change,
        } => match root(&folder).and_then(|r| view::change(&r, &system, &change)) {
            Ok(change) => print(&change),
            Err(e) => fail(e),
        },
        ChangesCmd::Context { folder } => match knowledge::knowledge(&folder) {
            Ok(k) => print(&k),
            Err(e) => fail(e),
        },
        ChangesCmd::Diff {
            folder,
            system,
            change,
        } => match root(&folder)
            .map_err(diff::DiffError::from)
            .and_then(|r| diff::diff(&r, &system, &change))
        {
            Ok(d) => print(&d),
            Err(e) => fail(e),
        },
        ChangesCmd::Set {
            folder,
            system,
            change,
            edit,
        } => {
            let root = match root(&folder) {
                Ok(root) => root,
                Err(e) => return fail(e),
            };
            match accept::apply(&root, &system, &change, edit.into()) {
                Ok(after) => print(&after),
                Err(e @ accept::AcceptError::NotOffered { .. }) => {
                    eprintln!("error: {e}");
                    ExitCode::from(1)
                }
                Err(e) => fail(e),
            }
        }
        ChangesCmd::Delete {
            folder,
            system,
            change,
        } => {
            let root = match root(&folder) {
                Ok(root) => root,
                Err(e) => return fail(e),
            };
            match delete::delete(&root, &system, &change) {
                Ok(after) => print(&after),
                Err(e @ delete::DeleteError::Built { .. }) => {
                    eprintln!("error: {e}");
                    ExitCode::from(1)
                }
                Err(e) => fail(e),
            }
        }
        ChangesCmd::Runspec { folder, request } => {
            let request: runspec::HoshinRunRequest = match serde_json::from_str(&request) {
                Ok(request) => request,
                Err(e) => return fail(format!("the run request is not valid: {e}")),
            };
            let root = match root(&folder) {
                Ok(root) => root,
                Err(e) => return fail(e),
            };
            match runspec::spec_with(&root, &request, &Access::from_env()) {
                Ok(spec) => print(&spec),
                Err(e @ runspec::RunSpecError::NotOffered { .. }) => {
                    eprintln!("error: {e}");
                    ExitCode::from(1)
                }
                Err(e) => fail(e),
            }
        }
        ChangesCmd::Ticket(cmd) => ticket(cmd),
        ChangesCmd::Check {
            folder,
            system,
            change,
            plugin,
        } => {
            let root = match root(&folder) {
                Ok(root) => root,
                Err(e) => return fail(e),
            };
            let view = match view::change(&root, &system, &change) {
                Ok(view) => view,
                Err(e) => return fail(e),
            };
            let machine = match plugin {
                Some(dir) => machine::Machine::detect(Some(&dir)),
                None => machine::Machine::detect_in(Some(&root)),
            };
            let (plugin_dir, runtime) = match machine::readiness(&machine) {
                machine::HoshinReadiness::Ready {
                    plugin_dir,
                    runtime,
                    ..
                } => (plugin_dir, runtime),
                machine::HoshinReadiness::Blocked { message, .. } => return fail(message),
            };
            let results: Vec<_> = checks::checks_for(&root, &view)
                .into_iter()
                .map(|kind| checks::run(&root, &plugin_dir, &runtime, &view.folder, kind))
                .collect();
            print(&results)
        }
    }
}

fn ticket_fail(e: TicketError) -> ExitCode {
    eprintln!("error: {e}");
    match e {
        TicketError::NotOffered { .. } => ExitCode::from(1),
        _ => ExitCode::from(2),
    }
}

fn ticket(cmd: TicketCmd) -> ExitCode {
    let access = Access::from_env();
    let answer = |folder: &Path| root(folder).map_err(|e| e.to_string());
    match cmd {
        TicketCmd::Status { folder } => match answer(&folder) {
            Ok(r) => print(&tracker::status(&r, &access)),
            Err(e) => fail(e),
        },
        TicketCmd::Show {
            folder,
            system,
            key,
        } => match answer(&folder) {
            Ok(r) => {
                tracker::ticket(&r, &system, &key, &access).map_or_else(ticket_fail, |t| print(&t))
            }
            Err(e) => fail(e),
        },
        TicketCmd::Moves {
            folder,
            system,
            key,
        } => match answer(&folder) {
            Ok(r) => {
                tracker::moves(&r, &system, &key, &access).map_or_else(ticket_fail, |t| print(&t))
            }
            Err(e) => fail(e),
        },
        TicketCmd::Move {
            folder,
            system,
            key,
            id,
        } => match answer(&folder) {
            Ok(r) => tracker::move_ticket(&r, &system, &key, &id, &access)
                .map_or_else(ticket_fail, |t| print(&t)),
            Err(e) => fail(e),
        },
        TicketCmd::Whoami { folder, system } => match answer(&folder) {
            Ok(r) => {
                tracker::whoami(&r, &system, &access).map_or_else(ticket_fail, |name| print(&name))
            }
            Err(e) => fail(e),
        },
        TicketCmd::Setup {
            folder,
            system,
            setup,
        } => {
            let setup: TrackerSetup = match serde_json::from_str(&setup) {
                Ok(s) => s,
                Err(e) => return fail(format!("the setup is not a tracker setup: {e}")),
            };
            match answer(&folder) {
                Ok(r) => tracker::save_setup(&r, &system, &setup, &access)
                    .map_or_else(ticket_fail, |s| print(&s)),
                Err(e) => fail(e),
            }
        }
        TicketCmd::Login {
            tracker: kind,
            host,
        } => {
            let Some(host) = tracker::config::normalize_host(&host) else {
                return fail(format!("{host:?} is not an https address"));
            };
            let token = match tracker::token::read_piped(std::io::stdin()) {
                Ok(token) => token,
                Err(e) => return fail(e),
            };
            match tracker::token::save(kind.into(), &host, &token, &tracker::token::Keychain) {
                Ok(()) => print(&serde_json::json!({ "host": host, "saved": !token.is_empty() })),
                Err(e) => ticket_fail(e),
            }
        }
    }
}
