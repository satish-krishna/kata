use crate::assemble::{assemble, AssembleError};
use crate::catalog::CatalogEntry;
use crate::command::{build_invocation_with, ClaudeInvocation};
use crate::event::{refusal, user_message_line, KataEvent};
use crate::given::{
    apply, given_event, hooks_fired, merge_settings, resolve, ResolveOptions, ResolveRoots,
};
use crate::spec::{validate, Isolation, PermissionMode, RunSpec, UnmatchedPolicy};
use std::collections::{HashMap, HashSet};
use std::io::{BufReader, Write};
use std::path::Path;
use std::process::{ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug)]
pub struct RunOutcome {
    pub exit_code: i32,
    /// Absolute path of the per-run transcript, or `None` if it could not be written.
    pub transcript_path: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum RunError {
    #[error("invalid spec: {0:?}")]
    Invalid(Vec<String>),
    #[error("assembling kit: {0}")]
    Assemble(#[from] AssembleError),
    #[error("spawning claude: {0}")]
    Spawn(String),
    #[error("worktree isolation: {0}")]
    Worktree(String),
    #[error("auth: {0}")]
    Auth(String),
    #[error("claude version: {0}")]
    ClaudeVersion(String),
}

/// Cooperative cancellation shared with the run loop.
#[derive(Clone, Default)]
pub struct CancelToken(Arc<AtomicBool>);

impl CancelToken {
    pub fn new() -> Self {
        Self(Arc::new(AtomicBool::new(false)))
    }
    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
    /// Share the underlying flag (e.g. with a Ctrl-C handler).
    pub fn flag(&self) -> Arc<AtomicBool> {
        self.0.clone()
    }
}

const POLL: Duration = Duration::from_millis(100);

/// An operator's answer to a pending `ask.requested`, routed from the engine's
/// stdin (kata-cli) into the run loop.
#[derive(Debug, Clone)]
pub struct Answer {
    pub id: String,
    pub answers: Vec<Vec<String>>,
}

/// A message a program or the operator sends to a live run, routed from the
/// engine's stdin (kata-cli) into the run loop. `id` is chosen by the sender
/// and must be new within the run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    pub id: String,
    pub text: String,
}

/// What polling an operator inbox found.
enum Inbox<T> {
    /// A reply arrived.
    Reply(T),
    /// Nothing yet; someone may still answer.
    Waiting,
    /// Nobody can ever answer: the caller passed an empty inbox, or dropped the
    /// sender (kata-cli drops it when its stdin reaches EOF).
    Closed,
}

fn poll<T>(rx: Option<&mpsc::Receiver<T>>) -> Inbox<T> {
    match rx.map(|rx| rx.try_recv()) {
        Some(Ok(v)) => Inbox::Reply(v),
        Some(Err(mpsc::TryRecvError::Empty)) => Inbox::Waiting,
        Some(Err(mpsc::TryRecvError::Disconnected)) | None => Inbox::Closed,
    }
}

/// The run loop's answer inbox. `Default` is an empty inbox: nobody can answer,
/// so a question claude asks ends the run with 123 instead of waiting forever.
/// Build a live one with [`answer_channel`].
#[derive(Default)]
pub struct AnswerRx(Option<mpsc::Receiver<Answer>>);

impl AnswerRx {
    fn poll(&self) -> Inbox<Answer> {
        poll(self.0.as_ref())
    }
}

/// Create a connected (sender, inbox) pair. Every run can ask the operator a
/// question, so any caller that can relay an answer should pass one.
pub fn answer_channel() -> (mpsc::Sender<Answer>, AnswerRx) {
    let (tx, rx) = mpsc::channel();
    (tx, AnswerRx(Some(rx)))
}

/// The run loop's message inbox. `Default` is a closed inbox: nobody sends.
/// A closed inbox is never an error and never ends a run. Build a live one
/// with [`message_channel`].
#[derive(Default)]
pub struct MessageRx(Option<mpsc::Receiver<Message>>);

impl MessageRx {
    fn poll(&self) -> Inbox<Message> {
        poll(self.0.as_ref())
    }
}

/// Create a connected (sender, inbox) pair for a run that takes messages.
pub fn message_channel() -> (mpsc::Sender<Message>, MessageRx) {
    let (tx, rx) = mpsc::channel();
    (tx, MessageRx(Some(rx)))
}

/// An operator's verdict on a pending `permission.requested`, routed from the
/// engine's stdin (kata-cli) into the run loop.
#[derive(Debug, Clone)]
pub struct Decision {
    pub id: String,
    pub allow: bool,
    /// Why it was denied. Claude sees this and may take another route.
    pub message: Option<String>,
}

/// The run loop's decision inbox. `Default` is an empty inbox — correct for
/// every run that is not in `[permissions] mode = "prompt"` with
/// `unmatched = "ask"`, since nothing else ever pauses on a decision.
#[derive(Default)]
pub struct DecisionRx(Option<mpsc::Receiver<Decision>>);

impl DecisionRx {
    fn poll(&self) -> Inbox<Decision> {
        poll(self.0.as_ref())
    }
}

/// Create a connected (sender, inbox) pair for a run that asks the operator to
/// approve tool calls.
pub fn decision_channel() -> (mpsc::Sender<Decision>, DecisionRx) {
    let (tx, rx) = mpsc::channel();
    (tx, DecisionRx(Some(rx)))
}

/// Cap on the rendered tool input carried by `permission.*` events. Generous
/// enough that an operator sees a whole shell command, bounded so a pathological
/// tool input cannot flood the stream or the transcript.
const PERMISSION_SUMMARY_MAX: usize = 2000;
/// A plan put to the operator by `ExitPlanMode` is the whole decision, so it is kept far longer.
const PLAN_SUMMARY_MAX: usize = 64 * 1024;

/// Denial reasons handed back to claude. Claude reads these and may adjust its
/// approach, so each says *why* rather than just "no".
/// A deny *rule* never produces a message here — claude enforces those itself
/// from the generated settings file and reports its own refusal. This covers
/// the other case: a call no rule matched, refused by `unmatched = "deny"`.
const DENY_BY_POLICY: &str =
    "Denied: this run only permits tools listed in its permissions.allow rules.";
const DENY_BY_OPERATOR: &str = "The operator denied this tool call.";

/// Retasking note appended to claude's system prompt on every run. It is
/// additive (applied even under identity Replace mode) because it describes a
/// Kata-provided capability the operator did not author. See the interactive
/// sessions design spec.
pub(crate) const INTERACTIVE_RETASK: &str = "You have an `ask_user` tool. When you hit a consequential fork you cannot resolve from the task and context — ambiguous requirements, a decision with real trade-offs, a destructive action you are unsure about — call `ask_user` with a crisp question (choose the `kind` that fits: confirm / select / text) instead of guessing. Do not use it for trivia you can decide yourself. Do NOT use any built-in question or prompt tool such as `AskUserQuestion`; only `ask_user` reaches the operator.\n\nCRITICAL: there is no human reading your messages turn by turn. A question you write as plain text does NOT reach the operator — it simply ends the run with the question unanswered. `ask_user` is the ONLY channel that reaches them. So whenever a skill or instruction tells you to \"ask the user\", \"ask one question at a time\", \"present options\", \"get approval\", or \"wait for approval\" before continuing, you MUST carry that out by calling `ask_user` — never by emitting the question as prose and stopping. If a skill expects a back-and-forth dialogue, conduct every turn of that dialogue through `ask_user`.";

/// Append the interactive retask note to the invocation's system prompt without
/// colliding with an identity-mode append.
///
/// claude rejects mixing `--append-system-prompt` (inline) with
/// `--append-system-prompt-file`, and an Append-mode identity has already passed
/// the file form (see `command::build_invocation`). So the retask always uses the
/// file form too: when an identity file already exists, fold the note into it (no
/// new flag); otherwise write a fresh note under `scratch` and pass it. Both
/// `system_prompt_file` and `scratch` must outlive the spawned child.
fn append_interactive_retask(
    inv: &mut ClaudeInvocation,
    system_prompt_file: Option<&str>,
    retask: &str,
    scratch: &std::path::Path,
) -> std::io::Result<()> {
    match system_prompt_file {
        Some(existing) => {
            // command.rs already passed `--append-system-prompt-file <existing>`;
            // append to that file rather than adding a colliding second flag.
            let mut f = std::fs::OpenOptions::new().append(true).open(existing)?;
            write!(f, "\n\n{retask}")?;
        }
        None => {
            let note = scratch.join("retask.txt");
            std::fs::write(&note, retask)?;
            inv.args.push("--append-system-prompt-file".into());
            inv.args.push(note.to_string_lossy().into_owned());
        }
    }
    Ok(())
}

/// Per-run transcript writer: each `KataEvent` is one JSON line, flushed
/// immediately so a run killed by the leash, a cancel, or a panic still leaves a
/// complete-up-to-the-cut record.
struct Transcript {
    out: std::io::BufWriter<std::fs::File>,
}

impl Transcript {
    fn write(&mut self, event: &KataEvent) {
        if let Ok(line) = serde_json::to_string(event) {
            let _ = writeln!(self.out, "{line}");
            let _ = self.out.flush();
        }
    }
}

/// Best-effort: open `<kata-home>/runs/<slug>-<utc>.jsonl`. `Err` (no home,
/// unwritable) means the caller logs a warning and runs without a transcript.
fn open_transcript(spec_name: &str) -> Result<(Transcript, std::path::PathBuf), String> {
    let dir =
        crate::fsutil::runs_dir().ok_or_else(|| "no home directory for ~/.kata".to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let name = format!(
        "{}-{}.jsonl",
        crate::fsutil::slug(spec_name),
        crate::fsutil::utc_stamp(now)
    );
    let path = dir.join(name);
    let file = std::fs::File::create(&path).map_err(|e| e.to_string())?;
    Ok((
        Transcript {
            out: std::io::BufWriter::new(file),
        },
        path,
    ))
}

/// Materialize the carried-over project items as a plugin: a manifest naming
/// `CARRY_PLUGIN` and each source copied to its path under the plugin folder.
fn write_carry_plugin(
    dir: &std::path::Path,
    files: &[(std::path::PathBuf, std::path::PathBuf)],
) -> std::io::Result<()> {
    std::fs::create_dir_all(dir.join(".claude-plugin"))?;
    std::fs::write(
        dir.join(".claude-plugin/plugin.json"),
        serde_json::json!({
            "name": crate::given::CARRY_PLUGIN,
            "version": "0.0.1",
            "description": "the project's own skills, agents and commands",
        })
        .to_string(),
    )?;
    for (source, rel) in files {
        let to = dir.join(rel);
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::copy(source, &to)?;
    }
    Ok(())
}

/// What a run reports, as opposed to what it does. Kept out of `RunSpec` on
/// purpose: a spec stays a reproducible description of the work.
#[derive(Debug, Clone, Copy, Default)]
pub struct RunOptions {
    /// Emit raw tool `input` / `output` on tool events (`kata run --full-payloads`).
    pub full_payloads: bool,
}

pub fn run<F: FnMut(KataEvent)>(
    spec: &RunSpec,
    catalog: &[CatalogEntry],
    cancel: &CancelToken,
    answers: &AnswerRx,
    decisions: &DecisionRx,
    messages: &MessageRx,
    emit: F,
) -> Result<RunOutcome, RunError> {
    run_with(
        spec,
        catalog,
        cancel,
        answers,
        decisions,
        messages,
        RunOptions::default(),
        emit,
    )
}

// The three inboxes are separate on purpose: each has its own sender in kata-cli.
#[allow(clippy::too_many_arguments)]
pub fn run_with<F: FnMut(KataEvent)>(
    spec: &RunSpec,
    catalog: &[CatalogEntry],
    cancel: &CancelToken,
    answers: &AnswerRx,
    decisions: &DecisionRx,
    messages: &MessageRx,
    opts: RunOptions,
    mut emit: F,
) -> Result<RunOutcome, RunError> {
    // Every run loads the plugins Kata ships to all of them (hoshin), added to
    // the kit here, before anything reads the spec.
    let spec = &*crate::builtin::with_bundled(spec, catalog);
    validate(spec).map_err(RunError::Invalid)?;
    // What the run is given is resolved once, here, and applied once; nothing
    // re-reads the setup after this point.
    let roots = ResolveRoots::for_spec(spec);
    let given_opts = ResolveOptions::from_spec(spec);
    let resolved = resolve(spec, &roots, &given_opts);
    let applied = apply(spec, &resolved, &roots, &roots.workdir);
    let assembled = assemble(spec, catalog, &applied.kit_skip)?;
    let mut inv = build_invocation_with(spec, &assembled, &applied);

    // Tee the event stream to a per-run transcript. Best-effort: a missing
    // transcript must never fail a real run. Set up before the auth fail-fast so a
    // refused run still leaves a record of why.
    let (mut transcript, transcript_path) = match open_transcript(&spec.name) {
        Ok((t, p)) => (Some(t), Some(p)),
        Err(e) => {
            emit(KataEvent::Log {
                level: "warn".into(),
                message: format!("transcript unavailable: {e}"),
            });
            (None, None)
        }
    };
    // `forward` names the original sink so the tee below reads unambiguously as
    // "write to the transcript, then forward to the original emitter". (Rust `let`
    // is non-recursive, so a closure that shadows `emit` and calls `emit` would
    // resolve to the *previous* binding, not itself — but the rename removes the
    // footgun appearance entirely.)
    let mut forward = emit;
    let mut emit = |event: KataEvent| {
        if let Some(t) = transcript.as_mut() {
            t.write(&event);
        }
        forward(event);
    };

    // A run that ends before it is under way still says what it was given: the
    // refusals below and every setup failure on the way to the spawn.
    macro_rules! record_given_none {
        () => {
            emit(given_event(&resolved, &given_opts, None, &[]))
        };
    }
    macro_rules! spawn_fail {
        ($e:expr) => {{
            record_given_none!();
            RunError::Spawn($e.to_string())
        }};
    }

    // Fail fast: a bare run that references a token var it cannot resolve would
    // reach the API unauthenticated. Refuse before creating a worktree or spawning.
    if spec.auth.bare {
        if let Some(name) = spec
            .auth
            .token_env
            .as_ref()
            .filter(|n| !n.trim().is_empty())
        {
            let resolved = std::env::var(name).ok().filter(|v| !v.trim().is_empty());
            if resolved.is_none() {
                record_given_none!();
                let message = format!(
                    "auth.token_env names '{name}', but it is unset or empty in the environment"
                );
                emit(KataEvent::RunError {
                    message: message.clone(),
                    exit_code: 2,
                    cost_usd: None,
                    duration_ms: 0, // fires before the run clock (Instant::now()) starts
                });
                return Err(RunError::Auth(message));
            }
        }
    }

    // Kata needs a Claude Code new enough to take messages mid-run. There is no
    // fallback to the old way for a run nobody intends to steer.
    if let Err(refusal) = crate::claude::check_installed(&crate::claude::program()) {
        record_given_none!();
        let message = refusal.to_string();
        emit(KataEvent::RunError {
            message: message.clone(),
            exit_code: 2,
            cost_usd: None,
            duration_ms: 0,
        });
        return Err(RunError::ClaudeVersion(message));
    }

    let isolation = match spec.leash.isolation {
        Isolation::None => "none",
        Isolation::Worktree => "worktree",
    };

    // Worktree isolation: branch off HEAD into ~/.kata/worktrees and run there.
    // Refuse (before spawning claude) if workdir is not a git repo.
    let mut cwd = inv.cwd.clone();
    let mut worktree: Option<crate::worktree::Worktree> = None;
    if spec.leash.isolation == Isolation::Worktree {
        match crate::worktree::create(&spec.workdir, &spec.name) {
            Ok(wt) => {
                cwd = wt.path.clone();
                worktree = Some(wt);
            }
            Err(e) => {
                record_given_none!();
                let message = format!("worktree isolation failed for {}: {e}", spec.workdir);
                emit(KataEvent::RunError {
                    message: message.clone(),
                    exit_code: 2,
                    cost_usd: None,
                    duration_ms: 0, // fires before the run clock (Instant::now()) starts
                });
                return Err(RunError::Worktree(message));
            }
        }
    }

    let (wt_path, wt_branch) = match &worktree {
        Some(wt) => (Some(wt.path.clone()), Some(wt.branch.clone())),
        None => (None, None),
    };
    // What the run is given is applied against the folder claude will run in: an
    // isolated run reads its own copy of the project, so a path switched off in
    // the live workdir is rewritten under the worktree. Kit assembly and the
    // flags above do not depend on that folder, so they were built from the
    // first application.
    let applied = if worktree.is_some() {
        apply(spec, &resolved, &roots, std::path::Path::new(&cwd))
    } else {
        applied
    };

    // Every run gets Kata's own MCP server in the child, because every run gets
    // the `ask_user` tool: no permission mode stops claude from wanting to ask,
    // and its built-in AskUserQuestion (disallowed in command.rs) kills a
    // headless session. Whether or not the spec is `[interactive]`, a question
    // pauses on the operator — there is no automatic answer. `[permissions] mode
    // = "prompt"` or "auto" additionally advertises the `approve_tool` handler
    // behind `--permission-prompt-tool`. The temp dir holds the mcp-config and,
    // when there is no identity append file to fold into, the retask note file
    // (see `append_interactive_retask`); it lives until after the child exits.
    let permissions_bridge = matches!(
        spec.permissions.mode,
        PermissionMode::Prompt | PermissionMode::Auto
    );
    let tools = crate::ask::Tools {
        ask_user: true,
        approve_tool: permissions_bridge,
    };
    // One private folder per run holds every per-run file (tool servers, settings,
    // the retask note); see `fsutil::run_temp_dir`. It is removed when this guard
    // drops, on every return below.
    let run_tmp = crate::fsutil::run_temp_dir().map_err(|e| spawn_fail!(e))?;
    let bridge_rx = {
        let bridge = crate::ask::Bridge::bind().map_err(|e| spawn_fail!(e))?;
        let port = bridge.port();
        let (atx, arx) = mpsc::channel();
        bridge.serve(atx, cancel.clone());

        let exe = std::env::current_exe().map_err(|e| spawn_fail!(e))?;
        let cfg = run_tmp.path().join("mcp-config.json");
        // Pass the port and tool set via the per-server env block too: relying on
        // claude to propagate them from the child env to this grandchild is not
        // guaranteed. Belt and suspenders.
        let mut server_env = serde_json::Map::new();
        server_env.insert("KATA_ASK_PORT".into(), port.to_string().into());
        server_env.insert(crate::ask::TOOLS_ENV.into(), tools.to_env().into());
        let mut servers = serde_json::Map::new();
        servers.insert(
            crate::ask::MCP_SERVER_NAME.into(),
            // `alwaysLoad`: claude defers MCP tools behind its tool search by default and
            // connects servers in the background, so without it `ask_user` is either missing
            // from the first turn or only a name the model must look up first, and a skill
            // that asks at once reports the tool as not available. Loading it upfront also
            // makes claude wait for this server before the first prompt.
            serde_json::json!({
                "command": exe.to_string_lossy(),
                "args": ["mcp-ask"],
                "env": server_env,
                "alwaysLoad": true,
            }),
        );
        // The project's own servers it could not keep (their source was dropped)
        // ride in the same file. Never strict: claude's own scopes still apply.
        if let Some(carried) = applied
            .carry
            .as_ref()
            .and_then(|c| c.mcp.as_ref())
            .and_then(|m| m.get("mcpServers"))
            .and_then(|m| m.as_object())
        {
            for (name, def) in carried {
                servers.entry(name.clone()).or_insert_with(|| def.clone());
            }
        }
        let cfg_body = serde_json::json!({ "mcpServers": servers }).to_string();
        std::fs::write(&cfg, cfg_body).map_err(|e| spawn_fail!(e))?;

        inv.args.push("--mcp-config".into());
        inv.args.push(cfg.to_string_lossy().into_owned());
        // A system prompt that is off was never passed, so there is no file to fold into.
        let prompt_file = assembled
            .system_prompt_file
            .as_deref()
            .filter(|_| !applied.drop_system_prompt);
        append_interactive_retask(&mut inv, prompt_file, INTERACTIVE_RETASK, run_tmp.path())
            .map_err(|e| spawn_fail!(e))?;
        inv.env.push(("KATA_ASK_PORT".into(), port.to_string()));
        inv.env
            .push((crate::ask::TOOLS_ENV.to_string(), tools.to_env()));
        arx
    };

    // Under prompt and auto modes the spec's rules are authored into a settings file and
    // enforced by claude itself. They are deliberately NOT matched engine-side:
    // claude resolves a call against these *before* it would consult the prompt
    // tool, so a rule written here reaches every call — including the read-only
    // commands (`git status`, `cat`, `ls`) that claude auto-approves without
    // asking anyone, and which therefore never reach `approve_tool` at all. A
    // deny that lived only in Kata's matcher would be silently inert for them.
    //
    // What is left over — matching no rule and not auto-approved — is what
    // reaches `approve_tool`, where the `unmatched` policy decides or the
    // operator does.
    //
    // The same file carries what switched-off items change (`applied.settings`),
    // with the permissions block merged on top. Under bypass with nothing off
    // there is nothing to say, so no file is written.
    let mut file_settings = applied.settings.clone();
    if permissions_bridge {
        let permissions = serde_json::json!({
            "permissions": {
                "allow": spec.permissions.allow,
                "deny": spec.permissions.deny,
                "ask": spec.permissions.ask,
            }
        });
        if let Some(p) = permissions.as_object() {
            merge_settings(&mut file_settings, p);
        }
    }
    if !file_settings.is_empty() {
        let path = run_tmp.path().join("settings.json");
        let body = serde_json::Value::Object(file_settings).to_string();
        std::fs::write(&path, body).map_err(|e| spawn_fail!(e))?;
        inv.args.push("--settings".into());
        inv.args.push(path.to_string_lossy().into_owned());
    }

    // The rest of a dropped project source: its skills, agents and commands as a
    // generated plugin next to the kit's, its standing instructions through
    // `--add-dir` with the switch that makes claude read them, set on the child
    // only. The folder lives in the run's temporary folder and goes with it.
    if let Some(carry) = &applied.carry {
        if !carry.plugin.is_empty() {
            let dir = run_tmp.path().join("carry-plugin");
            write_carry_plugin(&dir, &carry.plugin).map_err(|e| spawn_fail!(e))?;
            inv.args.push("--plugin-dir".into());
            inv.args.push(dir.to_string_lossy().into_owned());
        }
        if let Some(add) = &carry.add_dir {
            inv.args.push("--add-dir".into());
            inv.args.push(add.to_string_lossy().into_owned());
        }
        for (k, v) in &carry.env {
            inv.env.push(((*k).to_string(), (*v).to_string()));
        }
    }

    emit(KataEvent::RunStarted {
        spec: spec.name.clone(),
        model: spec.model.id.clone(),
        workdir: spec.workdir.clone(),
        isolation: isolation.to_string(),
        worktree: wt_path,
        branch: wt_branch,
    });
    emit(KataEvent::Log {
        level: "info".into(),
        message: format!(
            "assembled kit: {} skill(s), {} plugin(s)",
            spec.skills.len(),
            spec.plugins.len()
        ),
    });
    if let Some(p) = &transcript_path {
        emit(KataEvent::Log {
            level: "info".into(),
            message: format!("transcript: {}", p.display()),
        });
    }

    let start = Instant::now();
    let mut cmd = crate::proc::hidden_command(&inv.program).map_err(|e| spawn_fail!(e))?;
    // claude runs headless (`-p`) in streaming-input mode: the task and any later
    // message arrive on its stdin, a pipe Kata owns. Never inherit the parent's
    // stdin: it would let an unauthenticated claude block forever on an
    // interactive login prompt instead of fast-failing. Kata closes the pipe once
    // the run begins to end. (Cancellation uses the *engine's* stdin, handled in
    // kata-cli — not the child's.)
    cmd.args(&inv.args)
        .current_dir(&cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // The child inherits the parent process environment by default. Apply the set
    // layers in order (later entries win for a repeated key), then the removals last
    // so RunSpec.env_remove strips a key even if an earlier layer — including the
    // token_env-derived ANTHROPIC_API_KEY — set it. All applied to the child
    // Command only; the host process environment is never mutated, which is what
    // makes two concurrent runs with divergent env correct by construction.
    for (k, v) in &inv.env {
        cmd.env(k, v);
    }
    for k in &inv.env_remove {
        cmd.env_remove(k);
    }
    let mut child = cmd.spawn().map_err(|e| spawn_fail!(e))?;
    let input_tx = spawn_input_writer(child.stdin.take().expect("piped stdin"));
    // The task is the first user message. A send fails only if the writer has
    // already stopped, which is the same as Claude being gone.
    let _ = input_tx.send(InputCmd::Line(user_message_line(
        TASK_UUID,
        &crate::command::compose_prompt(spec),
    )));
    let mut input_open = true;
    // Operator messages: ids accepted so far (only accepted ids count as used, so a
    // refused id can be retried), the acceptances counted for the `kata-msg-<n>`
    // uuids, and the accepted messages Claude has not echoed back yet, by uuid.
    let mut accepted_ids: HashSet<String> = HashSet::new();
    let mut accepted_n: u32 = 0;
    let mut unread: HashMap<String, String> = HashMap::new();
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");

    // Reader threads -> one channel of tagged lines. claude reports results on
    // stdout (stream-json) but human-readable errors and prompts (e.g. "Not logged
    // in") go to stderr; we drain stderr on its own thread so a chatty child can't
    // deadlock on a full pipe, and surface each line as a warn-level log event.
    let (tx, rx) = mpsc::channel::<ChildLine>();
    let tx_err = tx.clone();
    let reader_handle = thread::spawn(move || {
        use std::io::BufRead;
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            match line {
                Ok(l) => {
                    if tx.send(ChildLine::Out(l)).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });
    let stderr_handle = thread::spawn(move || {
        use std::io::BufRead;
        let reader = BufReader::new(stderr);
        for line in reader.lines() {
            match line {
                Ok(l) => {
                    if tx_err.send(ChildLine::Err(l)).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });

    // Main loop: pull lines, enforce leash + cancel.
    // The wall-clock cap is never optional: an unset timeout falls back to a
    // default so a hung run is always reaped instead of running forever.
    let timeout_secs = spec.leash.effective_timeout_secs();
    if spec.leash.timeout_secs.is_none() {
        emit(KataEvent::Log {
            level: "info".into(),
            message: format!("no timeout set; applying default wall-clock cap of {timeout_secs}s"),
        });
    }
    let deadline = start + Duration::from_secs(timeout_secs);
    let mut turns: u32 = 0;
    // One parser for the whole stream: it carries the tool_use_id → name map
    // that labels each tool.result. A fresh parser per line loses it.
    let mut parser = crate::event::StreamParser::new(opts.full_payloads);
    let mut totals = RunTotals::default();
    // Claude's start report and the hooks seen firing, checked against
    // `resolved`, the list the run was given at the start (R16.1). The first
    // `run.given` is the report; each hook's first firing adds another.
    let mut start_report: Option<crate::event::InitReport> = None;
    let mut fired: Vec<crate::event::HookFired> = Vec::new();
    let mut last_firings = crate::given::HookFirings::default();
    let mut termination: Option<Termination> = None;

    // Await state, shared by both things that can pause a run: an unanswered
    // question and an undecided permission check. The work-clock excludes time
    // spent waiting on the operator — `paused` accumulates it and shifts the
    // deadline — and `interactive.answer_timeout_secs` bounds either wait.
    let answer_deadline = spec
        .interactive
        .answer_timeout_secs
        .map(Duration::from_secs);
    let mut awaiting_since: Option<Instant> = None;
    let mut paused: Duration = Duration::ZERO;
    let mut pending: Option<Pending> = None;
    let mut ask_seq: u32 = 0;
    let mut perm_seq: u32 = 0;

    loop {
        if cancel.is_cancelled() {
            termination = Some(Termination::Cancelled);
            break;
        }
        // Work-clock deadline excludes time spent awaiting an answer.
        if awaiting_since.is_none() && Instant::now() >= deadline + paused {
            termination = Some(Termination::TimedOut);
            break;
        }
        // Answer-deadline: only while awaiting, only if configured.
        if let (Some(since), Some(limit)) = (awaiting_since, answer_deadline) {
            if since.elapsed() >= limit {
                termination = Some(Termination::AnswerTimeout);
                break;
            }
        }
        // A new request from the bridge. A question always pauses the run; a
        // permission check pauses only when no rule resolved it and the spec
        // says to ask.
        if pending.is_none() {
            if let Ok(req) = bridge_rx.try_recv() {
                match req.payload {
                    crate::ask::RequestPayload::Ask(questions) => {
                        ask_seq += 1;
                        let id = format!("q{ask_seq}");
                        pending = Some(Pending::Ask {
                            id: id.clone(),
                            reply: req.reply,
                        });
                        awaiting_since = Some(Instant::now());
                        emit(KataEvent::AskRequested { id, questions });
                    }
                    crate::ask::RequestPayload::Approve { tool, input } => {
                        perm_seq += 1;
                        let id = format!("p{perm_seq}");
                        let summary = crate::event::truncate(
                            &crate::permission::target_of(&tool, &input),
                            if tool == "ExitPlanMode" {
                                PLAN_SUMMARY_MAX
                            } else {
                                PERMISSION_SUMMARY_MAX
                            },
                        );
                        // Kata's own bridge tools are exempt. `ask_user` is an
                        // ordinary MCP tool as far as claude is concerned, so
                        // in prompt mode it needs permission like anything
                        // else — and putting it to the rules would let a
                        // headless deny policy silently disable interactivity,
                        // or (under `ask`) ask the operator for permission to
                        // ask the operator. The engine owns these tools; it
                        // does not negotiate with itself over them.
                        let settled = if crate::event::is_bridge_tool(&tool) {
                            Some((true, "engine", None))
                        } else if spec.permissions.mode == PermissionMode::Auto {
                            // Under auto a call only reaches this tool because
                            // a `permissions.ask` rule matched it — an explicit
                            // request for the operator. Route it there; the
                            // classifier already handled everything unruled, so
                            // `unmatched` does not apply. `validate` guarantees
                            // interactive is on when ask rules exist.
                            None
                        } else {
                            // The spec's allow/deny rules never reach here:
                            // claude enforced them from the generated
                            // settings file and only calls this tool for
                            // what they left unresolved. So the `unmatched`
                            // policy is the whole decision.
                            match spec.permissions.unmatched {
                                UnmatchedPolicy::Deny => Some((
                                    false,
                                    "unmatched-policy",
                                    Some(DENY_BY_POLICY.to_string()),
                                )),
                                UnmatchedPolicy::Allow => Some((true, "unmatched-policy", None)),
                                // `validate` guarantees interactive is on here.
                                UnmatchedPolicy::Ask => None,
                            }
                        };
                        match settled {
                            Some((allow, decided_by, message)) => {
                                let _ = req.reply.send(crate::ask::ReplyPayload::Verdict(
                                    crate::ask::Verdict {
                                        allow,
                                        message: message.clone(),
                                    },
                                ));
                                emit(KataEvent::PermissionDecided {
                                    id,
                                    tool,
                                    input_summary: summary,
                                    allow,
                                    decided_by: decided_by.to_string(),
                                    message,
                                });
                            }
                            None => {
                                pending = Some(Pending::Approve {
                                    id: id.clone(),
                                    tool: tool.clone(),
                                    input_summary: summary.clone(),
                                    reply: req.reply,
                                });
                                awaiting_since = Some(Instant::now());
                                emit(KataEvent::PermissionRequested {
                                    id,
                                    tool,
                                    input_summary: summary,
                                });
                            }
                        }
                    }
                }
            }
        }
        // The operator's reply → return it down the bridge, resume the clock.
        match &pending {
            Some(Pending::Ask { id: pid, .. }) => match answers.poll() {
                Inbox::Closed => {
                    termination = Some(Termination::Unanswerable);
                    break;
                }
                Inbox::Waiting => {}
                Inbox::Reply(ans) => {
                    if &ans.id == pid {
                        let Some(Pending::Ask { id, reply }) = pending.take() else {
                            unreachable!("matched Pending::Ask above")
                        };
                        let _ = reply.send(crate::ask::ReplyPayload::Answers(ans.answers.clone()));
                        if let Some(since) = awaiting_since.take() {
                            paused += since.elapsed();
                        }
                        emit(KataEvent::AskAnswered {
                            id,
                            answers: ans.answers,
                        });
                    }
                }
            },
            Some(Pending::Approve { id: pid, .. }) => match decisions.poll() {
                Inbox::Closed => {
                    termination = Some(Termination::Unanswerable);
                    break;
                }
                Inbox::Waiting => {}
                Inbox::Reply(d) => {
                    if &d.id == pid {
                        let Some(Pending::Approve {
                            id,
                            tool,
                            input_summary,
                            reply,
                        }) = pending.take()
                        else {
                            unreachable!("matched Pending::Approve above")
                        };
                        let message = if d.allow {
                            None
                        } else {
                            Some(
                                d.message
                                    .clone()
                                    .unwrap_or_else(|| DENY_BY_OPERATOR.to_string()),
                            )
                        };
                        let _ =
                            reply.send(crate::ask::ReplyPayload::Verdict(crate::ask::Verdict {
                                allow: d.allow,
                                message: message.clone(),
                            }));
                        if let Some(since) = awaiting_since.take() {
                            paused += since.elapsed();
                        }
                        emit(KataEvent::PermissionDecided {
                            id,
                            tool,
                            input_summary,
                            allow: d.allow,
                            decided_by: "operator".into(),
                            message,
                        });
                    }
                }
            },
            None => {}
        }
        // Decide every waiting message before the next child line is read, so a
        // message that reached Kata before a `result` is settled before that result
        // is acted on. Nothing here pauses the work clock.
        while let Inbox::Reply(m) = messages.poll() {
            let pending_kind = match &pending {
                Some(Pending::Ask { .. }) => PendingKind::Ask,
                Some(Pending::Approve { .. }) => PendingKind::Approve,
                None => PendingKind::None,
            };
            match admit(
                &m.text,
                accepted_ids.contains(&m.id),
                pending_kind,
                input_open,
            ) {
                Admission::Ignore => {}
                Admission::Refuse(reason) => emit(KataEvent::MessageRefused {
                    id: m.id,
                    reason: reason.to_string(),
                    text: m.text,
                }),
                Admission::Accept => {
                    accepted_n += 1;
                    let uuid = format!("kata-msg-{accepted_n}");
                    accepted_ids.insert(m.id.clone());
                    unread.insert(uuid.clone(), m.id.clone());
                    let _ = input_tx.send(InputCmd::Line(user_message_line(&uuid, &m.text)));
                    emit(KataEvent::MessageSent {
                        id: m.id,
                        text: m.text,
                        sent_at: now_ms(),
                    });
                }
            }
        }
        match rx.recv_timeout(POLL) {
            Ok(ChildLine::Out(line)) => {
                if line.trim().is_empty() {
                    continue;
                }
                let parsed = parser.push(&line);
                // Claude sends another start report at each new request; only the
                // first is the run's start report.
                if let Some(report) = parsed.init.filter(|_| start_report.is_none()) {
                    start_report = Some(report);
                    emit(given_event(
                        &resolved,
                        &given_opts,
                        start_report.as_ref(),
                        &fired,
                    ));
                }
                // Claude's echo of a message Kata wrote: the task's is not an event;
                // an accepted operator message's is the moment it was read.
                if let Some(uuid) = &parsed.replay {
                    if let Some(id) = unread.remove(uuid) {
                        emit(KataEvent::MessageRead {
                            id,
                            read_at: now_ms(),
                        });
                    }
                    continue;
                }
                if let Some(hook) = parsed.hook {
                    if parsed.hook_started {
                        fired.push(hook);
                    } else if fired.last().is_some_and(|l| !l.event.is_empty()) {
                        // A response ends the occurrence its started lines made.
                        fired.push(crate::event::HookFired {
                            event: String::new(),
                            name: String::new(),
                            command: None,
                        });
                    }
                    let now = hooks_fired(&resolved.items, &fired);
                    if start_report.is_some() && now != last_firings {
                        emit(given_event(
                            &resolved,
                            &given_opts,
                            start_report.as_ref(),
                            &fired,
                        ));
                    }
                    last_firings = now;
                }
                if parsed.starts_turn {
                    // Engine-side leash: claude 2.1.x has no --max-turns flag, so the
                    // turn cap is enforced here. `None` means unlimited (bounded only
                    // by the wall-clock timeout); when a cap is set, stop once a turn
                    // beyond it begins and kill the child.
                    if let Some(cap) = spec.leash.max_turns {
                        if turns >= cap {
                            termination = Some(Termination::MaxTurns(cap));
                            break;
                        }
                    }
                    turns += 1;
                    emit(KataEvent::Turn {
                        n: turns,
                        parent_id: parsed.parent_id.clone(),
                    });
                }
                for e in parsed.events {
                    emit(e);
                }
                if let Some(r) = parsed.result {
                    let kind = if r.is_budget_exhausted() {
                        ResultKind::Budget
                    } else if r.is_error {
                        ResultKind::Failed
                    } else {
                        ResultKind::Success
                    };
                    totals.add(&r);
                    if after_result(kind, unread.len(), input_open) == AfterResult::CloseInput {
                        let _ = input_tx.send(InputCmd::Close);
                        input_open = false;
                    }
                }
            }
            Ok(ChildLine::Err(line)) => {
                if line.trim().is_empty() {
                    continue;
                }
                emit(KataEvent::Log {
                    level: "warn".into(),
                    message: line,
                });
            }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                // Both reader threads ended (stdio EOF). Usually the child has
                // exited or is about to — break and let child.wait() collect it.
                // But a child that closes its stdio early yet keeps running must
                // stay leashed: if it has not exited, keep looping so the
                // deadline/cancel checks reap it, instead of blocking forever in
                // an unbounded child.wait().
                match child.try_wait() {
                    Ok(Some(_)) => break,
                    Ok(None) => thread::sleep(POLL),
                    Err(e) => {
                        if start_report.is_none() {
                            emit(given_event(&resolved, &given_opts, None, &fired));
                        }
                        return Err(RunError::Spawn(e.to_string()));
                    }
                }
            }
        }
    }

    // Stop the child for any leashed termination, and decide the terminal event.
    let (exit_code, terminal) = match termination {
        Some(term) => {
            let _ = child.kill();
            let _ = child.wait();
            let duration_ms = start.elapsed().as_millis() as u64;
            // A killed child never emitted its final `result` line, so cost is
            // usually absent here; forward whatever we have.
            let cost_usd = totals.cost_usd();
            match term {
                Termination::Cancelled => (
                    130,
                    KataEvent::RunCancelled {
                        exit_code: 130,
                        cost_usd,
                        duration_ms,
                    },
                ),
                Termination::TimedOut => (
                    124,
                    KataEvent::RunError {
                        message: format!("timed out after {timeout_secs}s"),
                        exit_code: 124,
                        cost_usd,
                        duration_ms,
                    },
                ),
                Termination::MaxTurns(cap) => (
                    125,
                    KataEvent::RunError {
                        message: format!("reached max turns ({cap})"),
                        exit_code: 125,
                        cost_usd,
                        duration_ms,
                    },
                ),
                Termination::Unanswerable => (
                    123,
                    KataEvent::RunError {
                        message:
                            "the run is waiting on the operator, but nobody can answer: \
                                  the engine's input is closed (for kata-cli, stdin reached EOF). \
                                  Keep stdin open to answer, or set interactive.answer_timeout_secs"
                                .into(),
                        exit_code: 123,
                        cost_usd,
                        duration_ms,
                    },
                ),
                Termination::AnswerTimeout => (
                    123,
                    KataEvent::RunError {
                        message: format!(
                            "answer deadline exceeded after {}s",
                            spec.interactive.answer_timeout_secs.unwrap_or(0)
                        ),
                        exit_code: 123,
                        cost_usd,
                        duration_ms,
                    },
                ),
            }
        }
        None => {
            let status = child.wait().map_err(|e| {
                if start_report.is_none() {
                    emit(given_event(&resolved, &given_opts, None, &fired));
                }
                RunError::Spawn(e.to_string())
            })?;
            let code = status.code().unwrap_or(1);
            let payload = totals.payload(turns, code);
            // Guard on the spec actually setting a budget: exit 122 is only
            // reachable when leash.max_budget_usd is set, so a result that
            // carries the subtype without a configured ceiling stays a normal
            // completion (defensive against future subtype reuse).
            if payload.is_budget_exhausted() && spec.leash.max_budget_usd.is_some() {
                let ceiling = spec.leash.max_budget_usd.unwrap_or(0.0);
                let spent = payload.cost_usd.unwrap_or(0.0);
                (
                    122,
                    KataEvent::RunError {
                        message: format!("budget ceiling ${ceiling:.2} reached; spent ${spent:.2}"),
                        exit_code: 122,
                        cost_usd: payload.cost_usd,
                        duration_ms: start.elapsed().as_millis() as u64,
                    },
                )
            } else {
                (
                    code,
                    KataEvent::RunCompleted {
                        exit_code: code,
                        is_error: payload.is_error,
                        num_turns: payload.num_turns,
                        cost_usd: payload.cost_usd,
                        duration_ms: start.elapsed().as_millis() as u64,
                        result: payload.result,
                    },
                )
            }
        }
    };

    // A run that ended before Claude's start report still says what it was given.
    if start_report.is_none() {
        emit(given_event(&resolved, &given_opts, None, &fired));
    }

    // The child has exited; surface the changeset before the terminal event.
    // Runs against `cwd` — the worktree path when isolated, the workdir
    // otherwise. A non-git workdir is benign and common (a bare run outside
    // a repo), so it gets a quiet info note; any other diff failure (missing
    // git, a git command erroring) degrades to a warning. Either way it
    // never masks the run outcome. worktree/branch are set only for an
    // isolated run.
    match crate::changeset::diff_at(Path::new(&cwd)) {
        Ok(d) => emit(KataEvent::RunDiff {
            worktree: worktree.as_ref().map(|wt| wt.path.clone()),
            branch: worktree.as_ref().map(|wt| wt.branch.clone()),
            files: d.files,
            insertions: d.insertions,
            deletions: d.deletions,
            by_type: d.by_type,
        }),
        Err(crate::changeset::ChangesetError::NotARepo) => emit(KataEvent::Log {
            level: "info".into(),
            message: "no changeset: workdir is not a git repository".into(),
        }),
        Err(e) => emit(KataEvent::Log {
            level: "warn".into(),
            message: format!("changeset diff failed: {e}"),
        }),
    }
    emit(terminal);

    let _ = reader_handle.join();
    let _ = stderr_handle.join();
    // Keep the run folder (the generated mcp-config and settings file) alive
    // until the child has fully exited above; drop it only now.
    drop(run_tmp);
    Ok(RunOutcome {
        exit_code,
        transcript_path: transcript_path.map(|p| p.display().to_string()),
    })
}

/// What the run is waiting on the operator for, as `admit` sees it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PendingKind {
    None,
    Ask,
    Approve,
}

/// What the run does with one message from the operator.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Admission {
    /// Blank text: no event.
    Ignore,
    /// Refused with this reason (`event::refusal`).
    Refuse(&'static str),
    Accept,
}

/// Decide what to do with a message, by the first row that applies:
///
/// 1. blank text: ignored, whatever else is true;
/// 2. an id already accepted: refused as repeated;
/// 3. a question or approval pending: refused as waiting on the operator (the
///    input cannot be closed then, because Claude cannot end a request while it
///    is blocked on a bridge tool call);
/// 4. Claude's input already closed: refused as the run ending;
/// 5. otherwise accepted.
fn admit(text: &str, already_accepted: bool, pending: PendingKind, input_open: bool) -> Admission {
    if text.trim().is_empty() {
        Admission::Ignore
    } else if already_accepted {
        Admission::Refuse(refusal::REPEATED)
    } else if pending != PendingKind::None {
        Admission::Refuse(refusal::WAITING_ON_OPERATOR)
    } else if !input_open {
        Admission::Refuse(refusal::RUN_ENDING)
    } else {
        Admission::Accept
    }
}

/// Milliseconds since the Unix epoch, from the system clock.
fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// How one `result` line from Claude ended its request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResultKind {
    Success,
    /// Claude stopped on `--max-budget-usd` (`error_max_budget_usd`).
    Budget,
    /// Any other `is_error: true` result.
    Failed,
}

/// What the run does with Claude's input once a request has ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AfterResult {
    /// The run begins to end: close Claude's input so it exits.
    CloseInput,
    /// Keep reading; check again at the next result.
    KeepOpen,
}

/// When the run begins to end. `unread` is the number of accepted messages not
/// yet echoed back by Claude.
pub fn after_result(kind: ResultKind, unread: usize, input_open: bool) -> AfterResult {
    if !input_open {
        // Already closed: a message written before the close may still be in
        // Claude's queue; keep reading until Claude exits.
        return AfterResult::KeepOpen;
    }
    match kind {
        // Claude works on the waiting message; check again at the next result.
        ResultKind::Success if unread > 0 => AfterResult::KeepOpen,
        // A budget stop or a failure ends the run; waiting messages stay unread.
        ResultKind::Success | ResultKind::Budget | ResultKind::Failed => AfterResult::CloseInput,
    }
}

/// The run's totals across several `result` lines (one per request Claude makes).
#[derive(Debug, Default)]
pub struct RunTotals {
    seen: bool,
    turns: u32,
    cost_usd: Option<f64>,
    is_error: bool,
    result: Option<String>,
    subtype: Option<String>,
}

impl RunTotals {
    /// Fold in one request's result.
    pub fn add(&mut self, r: &crate::event::ResultPayload) {
        self.seen = true;
        // Each request reports only its own turns; the run's turns are their sum.
        self.turns += r.num_turns;
        // `total_cost_usd` is the session's running total, so the last one wins.
        if r.cost_usd.is_some() {
            self.cost_usd = r.cost_usd;
        }
        self.is_error = r.is_error;
        self.result = r.result.clone();
        self.subtype = r.subtype.clone();
    }

    /// True once at least one result was added.
    pub fn is_empty(&self) -> bool {
        !self.seen
    }

    /// The running cost so far, if Claude reported one.
    pub fn cost_usd(&self) -> Option<f64> {
        self.cost_usd
    }

    /// The run's result. With no result added, the fallback a run that ended
    /// without one reports: the engine's own turn count and `exit != 0`.
    pub fn payload(&self, fallback_turns: u32, exit: i32) -> crate::event::ResultPayload {
        if !self.seen {
            return crate::event::ResultPayload {
                num_turns: fallback_turns,
                cost_usd: None,
                is_error: exit != 0,
                result: None,
                subtype: None,
            };
        }
        crate::event::ResultPayload {
            num_turns: self.turns,
            cost_usd: self.cost_usd,
            is_error: self.is_error,
            result: self.result.clone(),
            subtype: self.subtype.clone(),
        }
    }
}

/// What the run asks of the thread that owns Claude's input.
enum InputCmd {
    Line(String),
    Close,
}

/// The `uuid` of the task message, the first user message on Claude's input.
const TASK_UUID: &str = "kata-task";

/// Start the thread that owns Claude's input. The run loop only sends commands,
/// so it never blocks on a full pipe and the leash keeps ticking. A write error
/// (Claude already gone, a closed pipe) is the input being closed, never a run
/// error. The thread drops stdin, which is what closes Claude's input, when it
/// is told to or when it can no longer write.
fn spawn_input_writer(mut stdin: ChildStdin) -> mpsc::Sender<InputCmd> {
    let (tx, rx) = mpsc::channel::<InputCmd>();
    // Detached on purpose: it ends when the sender is dropped or a write fails.
    thread::spawn(move || {
        for cmd in rx {
            match cmd {
                InputCmd::Line(line) => {
                    if stdin.write_all(line.as_bytes()).is_err() || stdin.flush().is_err() {
                        break;
                    }
                }
                InputCmd::Close => break,
            }
        }
    });
    tx
}

/// A line drained from the child, tagged by which stream it came from.
enum ChildLine {
    Out(String),
    Err(String),
}

enum Termination {
    Cancelled,
    TimedOut,
    MaxTurns(u32),
    AnswerTimeout,
    /// Paused on the operator with no way for an answer to ever arrive.
    Unanswerable,
}

/// What the run is currently paused on. At most one at a time: claude blocks on
/// the bridge tool result, so it cannot have two requests outstanding.
enum Pending {
    Ask {
        id: String,
        reply: mpsc::Sender<crate::ask::ReplyPayload>,
    },
    Approve {
        id: String,
        tool: String,
        input_summary: String,
        reply: mpsc::Sender<crate::ask::ReplyPayload>,
    },
}

#[cfg(test)]
mod tests {
    use super::{
        after_result, append_interactive_retask, AfterResult, ClaudeInvocation, ResultKind,
        RunTotals, INTERACTIVE_RETASK,
    };
    use crate::event::ResultPayload;

    #[test]
    fn after_result_table() {
        use AfterResult::{CloseInput, KeepOpen};
        use ResultKind::{Budget, Failed, Success};
        let rows = [
            (Success, 0, true, CloseInput),
            (Success, 1, true, KeepOpen),
            (Budget, 0, true, CloseInput),
            (Budget, 2, true, CloseInput),
            (Failed, 0, true, CloseInput),
            (Failed, 1, true, CloseInput),
            (Success, 0, false, KeepOpen),
            (Budget, 1, false, KeepOpen),
            (Failed, 0, false, KeepOpen),
        ];
        for (kind, unread, open, want) in rows {
            assert_eq!(
                after_result(kind, unread, open),
                want,
                "{kind:?} unread={unread} input_open={open}"
            );
        }
    }

    #[test]
    fn admit_table() {
        use super::{
            admit,
            Admission::{Accept, Ignore, Refuse},
            PendingKind::{Approve, Ask, None as Idle},
        };
        use crate::event::refusal::{REPEATED, RUN_ENDING, WAITING_ON_OPERATOR};
        // (text, already accepted, pending, input open, outcome); rows in precedence order.
        let rows = [
            // 1: blank text is ignored whatever else is true.
            ("", false, Idle, true, Ignore),
            ("  \t ", true, Ask, false, Ignore),
            // 2: an accepted id is repeated.
            ("go", true, Idle, true, Refuse(REPEATED)),
            ("go", true, Approve, true, Refuse(REPEATED)),
            // 3: waiting on the operator while the input is open.
            ("go", false, Ask, true, Refuse(WAITING_ON_OPERATOR)),
            ("go", false, Approve, true, Refuse(WAITING_ON_OPERATOR)),
            // 5: nothing pending, the input already closed.
            ("go", false, Idle, false, Refuse(RUN_ENDING)),
            // 6: nothing pending, the input open.
            ("go", false, Idle, true, Accept),
            // A refused id is not "already accepted", so the retry is admitted.
            ("go", false, Idle, true, Accept),
        ];
        for (text, accepted, pending, open, want) in rows {
            assert_eq!(
                admit(text, accepted, pending, open),
                want,
                "{text:?} accepted={accepted} {pending:?} open={open}"
            );
        }
    }

    fn result(turns: u32, cost: f64, text: &str) -> ResultPayload {
        ResultPayload {
            num_turns: turns,
            cost_usd: Some(cost),
            is_error: false,
            result: Some(text.into()),
            subtype: Some("success".into()),
        }
    }

    #[test]
    fn run_totals_sum_turns_and_keep_last_cost() {
        let mut totals = RunTotals::default();
        totals.add(&result(2, 0.005, "first"));
        totals.add(&result(1, 0.006, "second"));
        totals.add(&result(1, 0.007, "third"));
        let p = totals.payload(99, 0);
        assert_eq!(p.num_turns, 4);
        assert_eq!(p.cost_usd, Some(0.007));
        assert_eq!(p.result.as_deref(), Some("third"));

        let mut one = RunTotals::default();
        one.add(&result(2, 0.02, "done"));
        assert_eq!(one.payload(99, 0), result(2, 0.02, "done"));
    }

    #[test]
    fn run_totals_with_no_result_use_the_fallback() {
        let totals = RunTotals::default();
        assert!(totals.is_empty());
        let p = totals.payload(3, 1);
        assert_eq!(p.num_turns, 3);
        assert!(p.is_error);
        assert_eq!(p.cost_usd, None);
    }

    fn has_inline_append(inv: &ClaudeInvocation) -> bool {
        inv.args.iter().any(|a| a == "--append-system-prompt")
    }
    fn append_file_count(inv: &ClaudeInvocation) -> usize {
        inv.args
            .iter()
            .filter(|a| *a == "--append-system-prompt-file")
            .count()
    }

    #[test]
    fn retask_note_steers_to_ask_user_and_bans_the_builtin() {
        assert!(INTERACTIVE_RETASK.contains("ask_user"));
        assert!(INTERACTIVE_RETASK.contains("AskUserQuestion"));
    }

    // Regression: a skill like superpowers:brainstorming drives interaction
    // through prose ("ask one question at a time", "wait for approval") and has no
    // knowledge of `ask_user`. In `claude -p` print mode a prose question silently
    // ends the run, so the operator never sees it. The retask must explicitly
    // override that pattern: name the prose trap and redirect the skill verbs
    // ("ask the user", "present options", "wait for approval") through `ask_user`.
    #[test]
    fn retask_overrides_skill_prose_question_patterns() {
        let note = INTERACTIVE_RETASK.to_lowercase();
        assert!(
            note.contains("plain text") || note.contains("plain-text"),
            "retask must name the prose trap explicitly: {INTERACTIVE_RETASK}"
        );
        assert!(
            note.contains("does not reach") || note.contains("will not reach"),
            "retask must say a prose question does not reach the operator: {INTERACTIVE_RETASK}"
        );
        assert!(
            note.contains("end the run") || note.contains("ends the run"),
            "retask must warn a prose question ends the run: {INTERACTIVE_RETASK}"
        );
        // The skill verbs that must be redirected through ask_user.
        assert!(
            note.contains("present options"),
            "retask must redirect the 'present options' pattern: {INTERACTIVE_RETASK}"
        );
        assert!(
            note.contains("approval"),
            "retask must redirect the 'wait for approval' pattern: {INTERACTIVE_RETASK}"
        );
    }

    // The regression: an Append-mode identity already passed
    // `--append-system-prompt-file`. The interactive retask must NOT also emit the
    // inline `--append-system-prompt` (claude rejects mixing the two forms) nor add
    // a second file flag — it folds the note into the existing identity file.
    #[test]
    fn interactive_retask_folds_into_identity_append_file() {
        let td = tempfile::tempdir().unwrap();
        let id_file = td.path().join("system.txt");
        std::fs::write(&id_file, "IDENTITY PROMPT").unwrap();
        let id_path = id_file.to_string_lossy().into_owned();
        let mut inv = ClaudeInvocation {
            program: "claude".into(),
            args: vec!["--append-system-prompt-file".into(), id_path.clone()],
            cwd: "/w".into(),
            env: vec![],
            env_remove: vec![],
        };

        append_interactive_retask(&mut inv, Some(&id_path), INTERACTIVE_RETASK, td.path()).unwrap();

        assert!(
            !has_inline_append(&inv),
            "must not add inline --append-system-prompt"
        );
        assert_eq!(
            append_file_count(&inv),
            1,
            "must not add a second --append-system-prompt-file"
        );
        let merged = std::fs::read_to_string(&id_file).unwrap();
        assert!(
            merged.starts_with("IDENTITY PROMPT"),
            "identity prompt preserved"
        );
        assert!(
            merged.contains(INTERACTIVE_RETASK),
            "retask folded into the identity file"
        );
    }

    // With no identity prompt there is no existing file: write our own and pass it
    // by the file form (still never the inline form).
    #[test]
    fn interactive_retask_uses_file_form_when_no_identity_prompt() {
        let td = tempfile::tempdir().unwrap();
        let mut inv = ClaudeInvocation {
            program: "claude".into(),
            args: vec![],
            cwd: "/w".into(),
            env: vec![],
            env_remove: vec![],
        };

        append_interactive_retask(&mut inv, None, INTERACTIVE_RETASK, td.path()).unwrap();

        assert!(!has_inline_append(&inv));
        assert_eq!(append_file_count(&inv), 1);
        let idx = inv
            .args
            .iter()
            .position(|a| a == "--append-system-prompt-file")
            .unwrap();
        let written = std::fs::read_to_string(&inv.args[idx + 1]).unwrap();
        assert_eq!(written, INTERACTIVE_RETASK);
    }
}
