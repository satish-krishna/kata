import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinDiff } from '@bindings/HoshinDiff';
import type { HoshinKnowledge } from '@bindings/HoshinKnowledge';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { JiraSettings } from '@bindings/JiraSettings';
import type { JiraStatus } from '@bindings/JiraStatus';
import type { JiraTicket } from '@bindings/JiraTicket';
import type { JiraTransition } from '@bindings/JiraTransition';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';
import type { Versions } from '@bindings/Versions';
import type { RunSpec } from '@bindings/RunSpec';
import type { CatalogEntry } from '@bindings/CatalogEntry';
import type { Preset } from '@bindings/Preset';
import type { KataListing } from '@bindings/KataListing';
import type { Settings } from '@bindings/Settings';
import type { Resolved } from '@bindings/Resolved';
import type { KataEvent, RunRecord, RunDetail } from '../../lib/events';
import type { ZoomStep } from '../../lib/zoom-keys';
import type { HistoryEntry } from '@bindings/HistoryEntry';
import type { CloseOutcome } from '@bindings/CloseOutcome';
import { KataTransport } from './kata-transport';

/** The Tauri functions the transport needs, injectable so tests need no module mocking. */
export interface TauriIpc {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  listen: <T>(event: string, handler: (e: { payload: T }) => void) => Promise<() => void>;
  open: (opts: Record<string, unknown>) => Promise<unknown>;
  save: (opts: Record<string, unknown>) => Promise<unknown>;
}
const realIpc: TauriIpc = { invoke, listen, open: open as TauriIpc['open'], save: save as TauriIpc['save'] };
const SPEC_FILTERS = [{ name: 'Run-spec', extensions: ['toml', 'json'] }];

export class TauriTransport extends KataTransport {
  constructor(private readonly ipc: TauriIpc = realIpc) { super(); }
  catalog(workdir: string | null) { return this.ipc.invoke<CatalogEntry[]>('catalog', { workdir }); }
  listRuns() { return this.ipc.invoke<RunRecord[]>('list_runs'); }
  loadRun(id: string) { return this.ipc.invoke<RunDetail>('load_run', { id }); }
  loadSpec(path: string) { return this.ipc.invoke<RunSpec>('load_spec', { path }); }
  saveSpec(path: string, spec: RunSpec) { return this.ipc.invoke<void>('save_spec', { path, spec }); }
  validateSpec(spec: RunSpec) { return this.ipc.invoke<string[]>('validate_spec', { spec }); }
  previewRun(spec: RunSpec) { return this.ipc.invoke<Resolved>('preview_run', { spec }); }
  runSpec(spec: RunSpec, group?: string) { return this.ipc.invoke<string>('run_spec', { spec, group }); }
  cancelRun(runId: string) { return this.ipc.invoke<void>('cancel_run', { runId }); }
  submitAnswer(runId: string, id: string, answers: string[][]) { return this.ipc.invoke<void>('submit_answer', { runId, id, answers }); }
  sendMessage(runId: string, id: string, text: string) { return this.ipc.invoke<void>('send_message', { runId, id, text }); }
  submitDecision(runId: string, id: string, allow: boolean, message: string | null) { return this.ipc.invoke<void>('submit_decision', { runId, id, allow, message }); }
  listKatas() { return this.ipc.invoke<KataListing>('list_katas'); }
  loadKata(name: string) { return this.ipc.invoke<RunSpec>('load_kata', { name }); }
  saveKata(spec: RunSpec) { return this.ipc.invoke<void>('save_kata', { spec }); }
  listPresets() { return this.ipc.invoke<Preset[]>('list_presets'); }
  savePreset(name: string, body: string) { return this.ipc.invoke<void>('save_preset', { name, body }); }
  exportBundle(spec: RunSpec, out: string) { return this.ipc.invoke<void>('export_bundle', { spec, out }); }
  sdlcSettings() { return this.ipc.invoke<Settings>('sdlc_settings'); }
  sdlcSaveSettings(settings: Settings) { return this.ipc.invoke<void>('sdlc_save_settings', { settings }); }
  sdlcRunHistory(runId: string) { return this.ipc.invoke<HistoryEntry[]>('sdlc_run_history', { runId }); }
  sdlcCloseAnswer(confirm: boolean) { return this.ipc.invoke<void>('sdlc_close_answer', { confirm }); }
  openUrl(url: string) { return this.ipc.invoke<void>('open_url', { url }); }
  zoom(step: ZoomStep) { return this.ipc.invoke<number>('zoom', { step }); }
  appVersions() { return this.ipc.invoke<Versions>('app_versions'); }
  copyText(text: string) { return navigator.clipboard.writeText(text); }
  pickDirectory() { return this.ipc.open({ directory: true, multiple: false }) as Promise<string | null>; }
  pickOpenSpec() { return this.ipc.open({ multiple: false, filters: SPEC_FILTERS }) as Promise<string | null>; }
  pickSaveSpec() { return this.ipc.save({ filters: SPEC_FILTERS }) as Promise<string | null>; }
  onCloseAsked(cb: (ask: CloseOutcome) => void) {
    return this.ipc.listen<CloseOutcome>('sdlc://close-asked', (e) => cb(e.payload));
  }
  onRunEvent(cb: (runId: string, ev: KataEvent, seq?: number) => void) {
    return this.ipc.listen<{ runId: number; seq: number; event: KataEvent }>('kata://event', (e) => cb(String(e.payload.runId), e.payload.event, e.payload.seq));
  }
  changesReady(workdir: string | null) { return this.ipc.invoke<HoshinReadiness>('changes_ready', { workdir }); }
  changesRepo(folder: string) { return this.ipc.invoke<HoshinRepoView>('changes_repo', { folder }); }
  changesShow(folder: string, system: string, change: string) { return this.ipc.invoke<HoshinChangeView>('changes_show', { folder, system, change }); }
  changesContext(folder: string) { return this.ipc.invoke<HoshinKnowledge[]>('changes_context', { folder }); }
  changesDiff(folder: string, system: string, change: string) { return this.ipc.invoke<HoshinDiff>('changes_diff', { folder, system, change }); }
  changesSet(folder: string, system: string, change: string, action: HoshinAction) {
    return this.ipc.invoke<HoshinChangeView>('changes_set', { folder, system, change, action });
  }
  changesDelete(folder: string, system: string, change: string) { return this.ipc.invoke<HoshinRepoView>('changes_delete', { folder, system, change }); }
  changesCheck(folder: string, system: string, change: string) { return this.ipc.invoke<HoshinCheck[]>('changes_check', { folder, system, change }); }
  changesRunSpec(folder: string, request: HoshinRunRequest) { return this.ipc.invoke<RunSpec>('changes_runspec', { folder, request }); }
  jiraStatus(folder: string) { return this.ipc.invoke<JiraStatus>('jira_status', { folder }); }
  jiraTicket(folder: string, system: string, key: string) { return this.ipc.invoke<JiraTicket>('jira_ticket', { folder, system, key }); }
  jiraTransitions(folder: string, system: string, key: string) { return this.ipc.invoke<JiraTransition[]>('jira_transitions', { folder, system, key }); }
  jiraMove(folder: string, system: string, key: string, transition: string) {
    return this.ipc.invoke<JiraTicket>('jira_move', { folder, system, key, transition });
  }
  jiraWhoami(folder: string, system: string) { return this.ipc.invoke<string>('jira_whoami', { folder, system }); }
  jiraSaveSettings(settings: JiraSettings) { return this.ipc.invoke<Settings>('jira_save_settings', { settings }); }
  jiraSaveToken(host: string, token: string) { return this.ipc.invoke<void>('jira_save_token', { host, token }); }
  jiraSaveSite(folder: string, system: string, host: string, project: string | null) {
    return this.ipc.invoke<JiraStatus>('jira_save_site', { folder, system, host, project });
  }
}
