mod brand;
mod changes;
mod close_guard;
mod history;
mod runs;
mod versions;
mod zoom;

use kata_core::catalog::{self, CatalogEntry};
use kata_core::given::{self, Resolved};
use kata_core::spec::{self, RunSpec};
use kata_sdlc as sdlc;
use runs::{LiveRun, RunTable};
use serde_json::{json, Value};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_shell::process::CommandEvent;
use tauri_plugin_shell::ShellExt;

/// Channel the engine's normalized KataEvents are relayed on to the webview.
const RUN_EVENT: &str = "kata://event";

/// Shared run control: every live run plus a monotonic id source. A stale
/// reader task (a finished run still tearing down) removes only its own id, so
/// it never clears a newer run's handle.
#[derive(Default)]
struct RunControl {
    state: Arc<Mutex<RunTable>>,
    next_id: AtomicU64,
}

/// Run ids cross the webview as strings; anything that is not one names no run.
fn parse_run_id(run_id: &str) -> Option<u64> {
    run_id.trim().parse().ok()
}

/// User skills/plugins plus the workdir's project scope (if any).
#[tauri::command]
fn catalog(workdir: Option<String>) -> Vec<CatalogEntry> {
    let roots = catalog::roots_for_workdir(workdir.as_deref());
    catalog::discover(&roots)
}

/// What the run would be given, resolved against the spec's own workdir. Holds
/// names only, never an environment value.
#[tauri::command]
fn preview_run(spec: RunSpec) -> Resolved {
    given::preview(&spec)
}

#[tauri::command]
fn load_spec(path: String) -> Result<RunSpec, String> {
    spec::load(Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_spec(path: String, spec: RunSpec) -> Result<(), String> {
    spec::save(Path::new(&path), &spec).map_err(|e| e.to_string())
}

/// Returns the list of validation error strings (empty = valid).
#[tauri::command]
fn validate_spec(spec: RunSpec) -> Vec<String> {
    spec::validate(&spec).err().unwrap_or_default()
}

/// Start a run: write the spec to a temp file, spawn `kata run` in the spec's
/// workdir as a sidecar, and relay its JSON-line KataEvents over `kata://event`.
/// Returns the run id once spawned; an async task drains stdout for the run's
/// lifetime. Every relayed event is wrapped as `{ runId, seq, event }`, `seq`
/// being its position in the run, counted from 0.
#[tauri::command]
async fn run_spec(
    app: AppHandle,
    control: State<'_, RunControl>,
    history: State<'_, Arc<history::RunHistory>>,
    spec: RunSpec,
) -> Result<String, String> {
    // Refuse an old Claude Code before anything is claimed or spawned. The probe
    // blocks, so it runs off the async worker and ahead of the table lock.
    tauri::async_runtime::spawn_blocking(claude_ready)
        .await
        .map_err(|e| e.to_string())??;
    start_run(&app, &control, history.inner(), spec)
}

/// Claim the spec's folder, spawn `kata run` for it and relay its events.
fn start_run(
    app: &AppHandle,
    control: &RunControl,
    history: &Arc<history::RunHistory>,
    spec: RunSpec,
) -> Result<String, String> {
    // Hold the table across claim, spawn and insert so two starts cannot both
    // pass the claim.
    let mut table = control.state.lock().unwrap();
    table.claim(Path::new(&spec.workdir))?;

    // Each run gets a unique id so its reader task only ever touches its own temp
    // file and child handle. A new run can begin the moment a terminal event
    // reaches the UI, before this run's sidecar has finished tearing down.
    let id = control.next_id.fetch_add(1, Ordering::SeqCst) + 1;

    // The engine reads a spec file; serialize this one to a per-run temp path.
    let tmp = std::env::temp_dir().join(format!(
        "kata-workbench-run-{}-{}.toml",
        std::process::id(),
        id
    ));
    spec::save(&tmp, &spec).map_err(|e| e.to_string())?;

    let spawn_result = app.shell().sidecar("kata").and_then(|cmd| {
        // The Observe pane renders tool payloads, so the GUI always asks for them.
        cmd.args(["run", "--full-payloads", &tmp.to_string_lossy()])
            .current_dir(&spec.workdir) // engine discovers its catalog relative to cwd
            .spawn()
    });
    let (mut rx, child) = match spawn_result {
        Ok(pair) => pair,
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("spawn kata: {e}"));
        }
    };

    let engine_pid = child.pid();
    table.insert(LiveRun {
        id,
        workdir: std::path::PathBuf::from(&spec.workdir),
        child: Some(child),
    });
    drop(table);
    let state = control.state.clone();
    let history = history.clone();
    let app = app.clone();

    tauri::async_runtime::spawn(async move {
        let mut terminal_seen = false;
        let mut exit_code: Option<i32> = None;
        loop {
            let received = tokio::time::timeout(RELAY_TICK, rx.recv()).await;
            let (next, event) = match received {
                Ok(Some(CommandEvent::Terminated(payload))) => {
                    exit_code = Some(payload.code.unwrap_or(-1));
                    (Next::Ended, None)
                }
                Ok(Some(event)) => (Next::Event, Some(event)),
                Ok(None) => (Next::Ended, None),
                Err(_) => (Next::Silent, None),
            };
            let alive = match next {
                Next::Silent => kata_core::pid_alive(engine_pid),
                _ => true,
            };
            let step = relay_step(next, terminal_seen, alive);
            match step {
                Step::Wait => continue,
                Step::End { result } => {
                    if warns(next, &step) {
                        let ev = outlived_warning(id, engine_pid);
                        let seq = history.push(id, &ev);
                        // The in-memory history is gone after a restart, so the transcript keeps the evidence.
                        // Best-effort: a failure here never stops the run from ending.
                        let seen: Vec<Value> =
                            history.replay(id).into_iter().map(|e| e.event).collect();
                        if let Some(run_id) = history::transcript_run_id(&seen) {
                            let _ = kata_core::history::append_event(&run_id, &ev);
                        }
                        let _ = app.emit(RUN_EVENT, runs::wrap(id, seq, ev));
                    }
                    if !result {
                        let message = match exit_code {
                            Some(code) => format!("engine exited ({code}) without a result"),
                            None => "the engine exited without a result".to_string(),
                        };
                        let ev = json!({ "type": "run.error", "message": message });
                        let seq = history.push(id, &ev);
                        let _ = app.emit(RUN_EVENT, runs::wrap(id, seq, ev));
                    }
                    break;
                }
                Step::Relay => {}
            }
            let Some(event) = event else { continue };
            match event {
                CommandEvent::Stdout(bytes) => match serde_json::from_slice::<Value>(&bytes) {
                    Ok(v) => {
                        if matches!(
                            v.get("type").and_then(Value::as_str),
                            Some("run.completed" | "run.error" | "run.cancelled")
                        ) {
                            terminal_seen = true;
                        }
                        let seq = history.push(id, &v);
                        let _ = app.emit(RUN_EVENT, runs::wrap(id, seq, v));
                    }
                    Err(_) => relay_log(&app, &history, id, &bytes),
                },
                CommandEvent::Stderr(bytes) => relay_log(&app, &history, id, &bytes),
                CommandEvent::Error(err) => {
                    terminal_seen = true;
                    let ev = json!({ "type": "run.error", "message": err });
                    let seq = history.push(id, &ev);
                    let _ = app.emit(RUN_EVENT, runs::wrap(id, seq, ev));
                }
                _ => {}
            }
        }
        let _ = std::fs::remove_file(&tmp);
        // Remove only this run; a newer run keeps its own entry.
        state.lock().unwrap().remove(id);
        // The run's last replay is taken; its events are in the transcript the engine wrote.
        history.finish(id);
    });

    Ok(id.to_string())
}

/// Every event of a run from its start, in order, for a session opened after the run began.
#[tauri::command]
fn sdlc_run_history(
    history: State<Arc<history::RunHistory>>,
    run_id: String,
) -> Vec<history::HistoryEntry> {
    parse_run_id(&run_id)
        .map(|id| history.replay(id))
        .unwrap_or_default()
}

/// Step the window's zoom and remember the new level for the next launch.
#[tauri::command]
fn zoom(
    webview: tauri::Webview,
    level: State<zoom::Level>,
    step: zoom::Step,
) -> Result<f64, String> {
    zoom::apply(
        &level.0,
        step,
        |z| webview.set_zoom(z).map_err(|e| e.to_string()),
        zoom::save,
    )
}

/// The Workbench's mode choice.
#[tauri::command]
fn sdlc_settings() -> sdlc::store::Settings {
    sdlc::store::load_settings()
}

#[tauri::command]
fn sdlc_save_settings(settings: sdlc::store::Settings) -> Result<(), String> {
    // The mode screen owns the mode; the ticket settings are saved by `ticket_save_settings` and kept as stored.
    let stored = sdlc::store::load_settings();
    sdlc::store::save_settings(&sdlc::store::Settings {
        tickets: stored.tickets,
        ..settings
    })
    .map_err(|e| e.to_string())
}

/// The Workbench and hoshin versions for the version line. The hoshin plugin is the one the engineer's own
/// scope provides.
#[tauri::command(async)]
fn app_versions(app: tauri::AppHandle) -> versions::Versions {
    versions::versions(
        &app.package_info().version.to_string(),
        cfg!(debug_assertions),
        versions::find_hoshin(None),
    )
}

/// The brand the Workbench runs under, or every problem with its bundle. The window takes the brand's
/// name as its title and the theme for its frame.
#[tauri::command(async)]
fn get_brand(app: AppHandle) -> brand::BrandLoad {
    let load = brand::current();
    if let (brand::BrandLoad::Ready { brand }, Some(window)) =
        (&load, app.get_webview_window("main"))
    {
        let _ = window.set_title(&brand.name);
        let _ = window.set_theme(Some(window_theme(brand.theme)));
    }
    load
}

/// Show and remember the theme the engineer picked.
#[tauri::command]
fn set_theme(app: AppHandle, theme: brand::Theme) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_theme(Some(window_theme(theme)));
    }
    brand::save_theme(theme)
}

fn window_theme(theme: brand::Theme) -> tauri::Theme {
    match theme {
        brand::Theme::Light => tauri::Theme::Light,
        brand::Theme::Dark => tauri::Theme::Dark,
    }
}

/// Relay a non-JSON stdout/stderr line as a warn-level log event.
fn relay_log(app: &AppHandle, history: &history::RunHistory, run_id: u64, bytes: &[u8]) {
    let line = String::from_utf8_lossy(bytes);
    let line = line.trim();
    if !line.is_empty() {
        let event = json!({ "type": "log", "level": "warn", "message": line });
        let seq = history.push(run_id, &event);
        let _ = app.emit(RUN_EVENT, runs::wrap(run_id, seq, event));
    }
}

/// Cancel one run: write a `cancel` line to its engine's stdin so it traps it,
/// kills claude, cleans up, and emits run.cancelled. Falls back to a hard kill
/// if the stdin write fails (child already gone). Touches only that run.
#[tauri::command]
fn cancel_run(control: State<RunControl>, run_id: String) {
    let Some(id) = parse_run_id(&run_id) else {
        return;
    };
    cancel_by_id(&control, id);
}

/// The write `cancel_run` does, for a run the backend itself holds the id of.
fn cancel_by_id(control: &RunControl, id: u64) {
    let mut table = control.state.lock().unwrap();
    let Some(run) = table.get_mut(id) else {
        return;
    };
    let still_alive = run
        .child
        .as_mut()
        .map(|c| c.write(b"cancel\n").is_ok())
        .unwrap_or(false);
    if !still_alive {
        if let Some(child) = run.child.take() {
            let _ = child.kill();
        }
    }
}

/// The close guard's wrapper: apply `on_close` to the live runs. A confirm cancels every run the table
/// holds, as `cancel_run` does, waits up to ten seconds for the table to empty, then destroys the window
/// (a plain `close` would ask again). No lock is held across the wait.
fn close_window(app: &AppHandle, answer: close_guard::CloseAnswer) {
    let live = app.state::<RunControl>().state.lock().unwrap().live();
    match close_guard::on_close(&live, answer) {
        close_guard::CloseOutcome::Close => destroy_main(app),
        ask @ close_guard::CloseOutcome::Ask { .. } => {
            let _ = app.emit(close_guard::CLOSE_ASKED_EVENT, ask);
        }
        close_guard::CloseOutcome::Stay => {}
        close_guard::CloseOutcome::CancelThenClose { .. } => {
            let app = app.clone();
            std::thread::spawn(move || {
                let control = app.state::<RunControl>();
                let deadline = std::time::Instant::now()
                    + std::time::Duration::from_secs(close_guard::CANCEL_WAIT_SECS);
                let mut cancelled: std::collections::HashSet<u64> = Default::default();
                loop {
                    let live = control.state.lock().unwrap().live();
                    if live.is_empty() {
                        break;
                    }
                    for run in &live {
                        if cancelled.insert(run.id) {
                            cancel_by_id(&control, run.id);
                        }
                    }
                    if std::time::Instant::now() >= deadline {
                        break;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(50));
                }
                destroy_main(&app);
            });
        }
    }
}

fn destroy_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.destroy();
    }
}

/// The engineer's answer to the close question.
#[tauri::command]
fn sdlc_close_answer(app: AppHandle, confirm: bool) {
    close_window(
        &app,
        if confirm {
            close_guard::CloseAnswer::Confirm
        } else {
            close_guard::CloseAnswer::Decline
        },
    );
}

/// List all completed runs from the history store.
#[tauri::command]
fn list_runs() -> Result<Vec<kata_core::history::RunRecord>, String> {
    Ok(kata_core::history::list_runs())
}

/// Load the full detail for a single run by id.
#[tauri::command]
fn load_run(id: String) -> Result<kata_core::history::RunDetail, String> {
    kata_core::history::load_run(&id).map_err(|e| e.to_string())
}

/// Save a kata (named run-spec) to the user's kata library.
#[tauri::command]
fn save_kata(spec: kata_core::spec::RunSpec) -> Result<(), String> {
    kata_core::katas::save_kata(&spec)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// List the user's kata library: the katas that loaded, and any `*.toml` that
/// would not. The failures are returned rather than dropped so a broken kata
/// shows up as broken instead of silently disappearing.
#[tauri::command]
fn list_katas() -> Result<kata_core::katas::KataListing, String> {
    Ok(kata_core::katas::list_katas())
}

/// Load a single kata by name from the user's kata library.
#[tauri::command]
fn load_kata(name: String) -> Result<kata_core::spec::RunSpec, String> {
    kata_core::katas::load_kata(&name).map_err(|e| e.to_string())
}

/// List all presets from the user's preset library.
#[tauri::command]
fn list_presets() -> Result<Vec<kata_core::presets::Preset>, String> {
    Ok(kata_core::presets::list_presets())
}

/// Save a preset (named prompt body) to the user's preset library.
#[tauri::command]
fn save_preset(name: String, body: String) -> Result<(), String> {
    kata_core::presets::save_preset(&kata_core::presets::Preset { name, body })
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Export a kata as a portable bundle directory under the given output path.
/// Bundles into a fresh `<slug>-bundle` subdirectory of the picked folder
/// and uses force=true so re-exporting overwrites cleanly.
#[tauri::command]
fn export_bundle(spec: kata_core::spec::RunSpec, out: String) -> Result<(), String> {
    let workdir = std::path::PathBuf::from(&spec.workdir);
    let roots = kata_core::catalog::DiscoveryRoots::defaults(&workdir);
    let catalog = kata_core::catalog::discover(&roots);
    let dest = std::path::Path::new(&out).join(kata_core::bundle::default_out_dir(&spec));
    kata_core::bundle::bundle(&spec, &catalog, &dest, true).map_err(|e| e.to_string())
}

/// Send the operator's answer to a paused interactive run: write an
/// `answer <id> <json>` line to the engine's stdin (the engine returns it to
/// claude as the ask_user tool result and emits ask.answered).
#[tauri::command]
fn submit_answer(
    control: State<RunControl>,
    run_id: String,
    id: String,
    answers: Vec<Vec<String>>,
) {
    let json = serde_json::to_string(&answers).unwrap_or_else(|_| "[]".into());
    let line = format!("answer {id} {json}\n");
    write_to_run(&control, &run_id, &line);
}

/// Something a line can be written to: a run's engine stdin, or a fake in a test.
trait InputSink {
    fn send(&mut self, bytes: &[u8]);
}

impl InputSink for tauri_plugin_shell::process::CommandChild {
    fn send(&mut self, bytes: &[u8]) {
        let _ = self.write(bytes);
    }
}

/// Write one line to the input of run `run_id` in `table`, and to no other run's.
fn write_line<C: InputSink>(table: &mut RunTable<C>, run_id: &str, line: &str) {
    let Some(run_id) = parse_run_id(run_id) else {
        return;
    };
    if let Some(child) = table.get_mut(run_id).and_then(|r| r.child.as_mut()) {
        child.send(line.as_bytes());
    }
}

/// Check the installed Claude Code before a run starts, with the same function the
/// engine uses, so the Workbench refuses a run the engine would refuse. Blocks for
/// up to the version probe's limit; callers keep it off the UI thread.
fn claude_ready() -> Result<(), String> {
    kata_core::claude::check_installed(&kata_core::claude::program())
        .map(|_| ())
        .map_err(|refusal| refusal.to_string())
}

/// Write one line to the stdin of run `run_id`'s engine, and to no other run's.
fn write_to_run(control: &RunControl, run_id: &str, line: &str) {
    write_line(&mut control.state.lock().unwrap(), run_id, line);
}

/// Send the operator's message to a live run: write a `say <id> <json>` line to that
/// run's engine stdin and to no other run's. The line is built by the engine's own
/// formatter, never here. The engine answers with `message.sent`, `message.read` or
/// `message.refused` on the event channel.
#[tauri::command]
fn send_message(
    control: State<RunControl>,
    run_id: String,
    id: String,
    text: String,
) -> Result<(), String> {
    let line = kata_core::control::say_line(&id, &text)
        .ok_or_else(|| "a message id must be non-empty and contain no whitespace".to_string())?;
    write_to_run(&control, &run_id, &line);
    Ok(())
}

/// Send the operator's verdict on a paused permission check: write a
/// `decide <id> allow|deny [reason]` line to the engine's stdin (the engine
/// returns it to claude as the permission-prompt tool result and emits
/// permission.decided). The reason is free text and must stay on one line, so
/// newlines collapse to spaces before it goes on the wire.
#[tauri::command]
fn submit_decision(
    control: State<RunControl>,
    run_id: String,
    id: String,
    allow: bool,
    message: Option<String>,
) {
    let verdict = if allow { "allow" } else { "deny" };
    let reason = message
        .map(|m| m.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|m| !m.is_empty())
        .map(|m| format!(" {m}"))
        .unwrap_or_default();
    let line = format!("decide {id} {verdict}{reason}\n");
    write_to_run(&control, &run_id, &line);
}

/// Accepts only http and https addresses.
fn web_url(url: &str) -> Result<&str, String> {
    let scheme = url.split_once(':').map_or("", |(s, _)| s);
    if scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https") {
        Ok(url)
    } else if scheme.is_empty() {
        Err("only http and https addresses can be opened".to_string())
    } else {
        Err(format!(
            "only http and https addresses can be opened, not {scheme}"
        ))
    }
}

/// Open a web address in the default browser. The webview has no opener permission; it asks here.
#[tauri::command]
fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = web_url(&url)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        // The plugin's click-catching script would forward target="_blank" and Ctrl/Shift-clicked links to
        // a command the webview has no permission for, so it is refused and logs an error. Off; `open_url` opens links.
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let live = app.state::<RunControl>().state.lock().unwrap().live();
                if !live.is_empty() {
                    api.prevent_close();
                    close_window(app, close_guard::CloseAnswer::NotAsked);
                }
            }
        })
        .manage(RunControl::default())
        .manage(Arc::new(history::RunHistory::default()))
        .setup(|app| {
            // Open at the remembered zoom; a failure leaves the window at 100%.
            let saved = zoom::load();
            let applied = app
                .get_webview_window("main")
                .is_some_and(|w| w.set_zoom(saved).is_ok());
            app.manage(zoom::Level(std::sync::Mutex::new(if applied {
                saved
            } else {
                1.0
            })));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            changes::changes_ready,
            changes::changes_repo,
            changes::changes_show,
            changes::changes_context,
            changes::changes_diff,
            changes::changes_set,
            changes::changes_delete,
            changes::changes_check,
            changes::changes_runspec,
            changes::ticket_status,
            changes::ticket_show,
            changes::ticket_moves,
            changes::ticket_move,
            changes::ticket_whoami,
            changes::ticket_save_setup,
            changes::ticket_save_settings,
            changes::ticket_save_token,
            catalog,
            app_versions,
            get_brand,
            set_theme,
            load_spec,
            save_spec,
            validate_spec,
            preview_run,
            run_spec,
            sdlc_run_history,
            sdlc_close_answer,
            cancel_run,
            submit_answer,
            send_message,
            submit_decision,
            list_runs,
            load_run,
            save_kata,
            list_katas,
            load_kata,
            list_presets,
            save_preset,
            export_bundle,
            sdlc_settings,
            sdlc_save_settings,
            zoom,
            open_url
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// What the relay loop saw next: an event from the engine, the end of its stream or its
/// termination, or a poll tick that passed with nothing. `Event` is a marker; the loop
/// keeps the event itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Next {
    Event,
    Ended,
    Silent,
}

/// What the relay loop does with what it saw.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Step {
    /// Handle the event as usual.
    Relay,
    /// Keep waiting.
    Wait,
    /// Leave the loop; `result` says whether the run had already reported its result.
    End { result: bool },
}

/// The relay loop's decision, by what it saw, whether the run reported a result and whether
/// its engine process still exists.
fn relay_step(next: Next, result_seen: bool, engine_alive: bool) -> Step {
    match next {
        Next::Event => Step::Relay,
        Next::Ended => Step::End {
            result: result_seen,
        },
        Next::Silent if engine_alive => Step::Wait,
        Next::Silent => Step::End {
            result: result_seen,
        },
    }
}

/// How often the relay loop checks that the engine still exists while its output is quiet.
const RELAY_TICK: std::time::Duration = std::time::Duration::from_secs(2);

/// The `log` event recorded when a run is ended because its engine exited while its output
/// stayed open.
fn outlived_warning(run: u64, pid: u32) -> Value {
    json!({
        "type": "log",
        "level": "warn",
        "message": format!(
            "run {run}: the engine (pid {pid}) exited, but its output stayed open; the run was ended without waiting for it"
        ),
    })
}

/// Whether ending the run on this step records the outlived-output warning: only an end
/// decided on a quiet poll (`Silent`), never one the stream itself reported.
fn warns(next: Next, step: &Step) -> bool {
    next == Next::Silent && matches!(step, Step::End { .. })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn relay_ends_per_table() {
        use Next::*;
        // (next, result seen, engine alive, expected)
        let rows = [
            (Event, true, true, Step::Relay),
            (Event, true, false, Step::Relay),
            (Event, false, true, Step::Relay),
            (Event, false, false, Step::Relay),
            (Ended, true, true, Step::End { result: true }),
            (Ended, true, false, Step::End { result: true }),
            (Ended, false, true, Step::End { result: false }),
            (Ended, false, false, Step::End { result: false }),
            (Silent, true, true, Step::Wait),
            (Silent, true, false, Step::End { result: true }),
            (Silent, false, true, Step::Wait),
            (Silent, false, false, Step::End { result: false }),
        ];
        for (next, seen, alive, expected) in rows {
            assert_eq!(
                relay_step(next, seen, alive),
                expected,
                "{next:?} seen={seen} alive={alive}"
            );
        }
    }

    #[test]
    fn ending_by_engine_exit_records_one_warning() {
        let ev = outlived_warning(7, 4242);
        assert_eq!(ev["type"], "log");
        assert_eq!(ev["level"], "warn");
        let message = ev["message"].as_str().unwrap();
        assert!(message.contains("run 7"), "{message}");
        assert!(message.contains("4242"), "{message}");

        for seen in [true, false] {
            let silent_end = relay_step(Next::Silent, seen, false);
            assert!(warns(Next::Silent, &silent_end));
            assert!(!warns(Next::Silent, &relay_step(Next::Silent, seen, true)));
            for next in [Next::Ended, Next::Event] {
                for alive in [true, false] {
                    assert!(!warns(next, &relay_step(next, seen, alive)));
                }
            }
        }
    }

    /// Held by every test that points HOME at another folder.
    pub(crate) static ENV_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn open_url_refuses_non_web_addresses() {
        for bad in [
            "file:///C:/Windows/notepad.exe",
            "javascript:alert(1)",
            "C:\\x.exe",
        ] {
            let err = web_url(bad).expect_err(bad);
            assert!(err.contains("http"), "reason should explain: {err}");
        }
        assert_eq!(
            web_url("https://github.com/o/r/pull/1"),
            Ok("https://github.com/o/r/pull/1")
        );
        assert_eq!(web_url("http://example.com"), Ok("http://example.com"));
        assert!(web_url("HTTPS://example.com").is_ok());
    }

    #[derive(Default)]
    struct FakeInput(Vec<u8>);

    impl InputSink for FakeInput {
        fn send(&mut self, bytes: &[u8]) {
            self.0.extend_from_slice(bytes);
        }
    }

    fn live_with_input(id: u64) -> LiveRun<FakeInput> {
        LiveRun {
            id,
            workdir: std::path::PathBuf::from(format!("D:/ws/repo{id}")),
            child: Some(FakeInput::default()),
        }
    }

    #[test]
    fn send_message_writes_only_to_the_named_run() {
        let mut table = RunTable::<FakeInput>::default();
        table.insert(live_with_input(1));
        table.insert(live_with_input(2));
        let line = kata_core::control::say_line("m1", "Stop editing the parser").unwrap();
        write_line(&mut table, "2", &line);
        let sent = |t: &mut RunTable<FakeInput>, id| {
            t.get_mut(id).unwrap().child.as_ref().unwrap().0.clone()
        };
        assert_eq!(sent(&mut table, 2), line.as_bytes());
        assert!(sent(&mut table, 1).is_empty());
    }

    /// The tests that point `KATA_CLAUDE_BIN` at fake-claude share the process environment.
    static CLAUDE_ENV: Mutex<()> = Mutex::new(());

    /// Run `claude_ready` with `KATA_CLAUDE_BIN` set to the fake-claude beside the test binaries
    /// (`cargo build -p kata-core --bin fake-claude` builds it) and its version set to `version`.
    fn ready_with(version: Option<&str>) -> Result<(), String> {
        let _guard = CLAUDE_ENV.lock().unwrap_or_else(|e| e.into_inner());
        let exe = std::env::current_exe().unwrap();
        let name = format!("fake-claude{}", std::env::consts::EXE_SUFFIX);
        let fake = kata_core::find_upward(exe.parent().unwrap(), &name).unwrap_or_else(|| {
            panic!(
                "build fake-claude first (cargo build -p kata-core --bin fake-claude); none found above {}",
                exe.display()
            )
        });
        std::env::set_var("KATA_CLAUDE_BIN", &fake);
        match version {
            Some(v) => std::env::set_var("KATA_FAKE_CLAUDE_VERSION", v),
            None => std::env::remove_var("KATA_FAKE_CLAUDE_VERSION"),
        }
        let got = claude_ready();
        std::env::remove_var("KATA_CLAUDE_BIN");
        std::env::remove_var("KATA_FAKE_CLAUDE_VERSION");
        got
    }

    #[test]
    fn run_spec_refuses_too_old_claude() {
        let err = ready_with(Some("2.0.1 (Claude Code)")).unwrap_err();
        assert!(err.contains("2.0.1") && err.contains("2.1.311"), "{err}");
        let err = ready_with(Some("garbage")).unwrap_err();
        assert!(err.contains("could not read"), "{err}");
        assert_eq!(ready_with(None), Ok(()));
    }

    #[test]
    fn preview_run_resolves_against_the_specs_workdir() {
        let dir = std::env::temp_dir().join(format!("kata-preview-run-{}", std::process::id()));
        let skill = dir.join(".claude").join("skills").join("preview-probe");
        std::fs::create_dir_all(&skill).unwrap();
        std::fs::write(
            skill.join("SKILL.md"),
            "---\nname: preview-probe\ndescription: does preview-probe\n---\nbody\n",
        )
        .unwrap();
        // The setup's skills are listed outside the empty room only.
        let mut spec = RunSpec {
            workdir: dir.to_string_lossy().into_owned(),
            ..RunSpec::default()
        };
        spec.auth.bare = false;
        let resolved = preview_run(spec);
        let _ = std::fs::remove_dir_all(&dir);
        assert!(
            resolved
                .items
                .iter()
                .any(|i| i.id == "project:skill:preview-probe"),
            "items: {:?}",
            resolved.items.iter().map(|i| &i.id).collect::<Vec<_>>()
        );
    }

    #[test]
    fn preview_run_reads_the_options_from_the_spec() {
        use kata_core::given::LockReason;
        let dir = std::env::temp_dir().join(format!("kata-preview-opts-{}", std::process::id()));
        // A project-scoped hoshin, so the test never depends on the machine having the plugin installed.
        let plugin = dir.join(".claude").join("plugins").join("hoshin");
        std::fs::create_dir_all(plugin.join(".claude-plugin")).unwrap();
        std::fs::write(
            plugin.join(".claude-plugin").join("plugin.json"),
            r#"{"name":"hoshin","version":"1.1.0"}"#,
        )
        .unwrap();
        let mut plugins = std::collections::BTreeMap::new();
        plugins.insert("hoshin".to_string(), spec::PluginConfig::default());
        let spec = RunSpec {
            workdir: dir.to_string_lossy().into_owned(),
            plugins,
            given: Some(spec::Given {
                required_plugins: vec!["hoshin".into()],
                ..spec::Given::default()
            }),
            ..RunSpec::default()
        };
        let resolved = preview_run(spec);
        let _ = std::fs::remove_dir_all(&dir);
        let item = resolved
            .items
            .iter()
            .find(|i| i.kind == given::ItemKind::Plugin && i.name == "hoshin")
            .expect("the hoshin plugin is listed");
        assert!(
            matches!(item.lock, Some(LockReason::Required { .. })),
            "{:?}",
            item.lock
        );
    }
}
