import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinDiff } from '@bindings/HoshinDiff';
import type { HoshinKnowledge } from '@bindings/HoshinKnowledge';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { RunSpec } from '@bindings/RunSpec';
import type { CatalogEntry } from '@bindings/CatalogEntry';
import type { Preset } from '@bindings/Preset';
import type { KataListing } from '@bindings/KataListing';
import type { Settings } from '@bindings/Settings';
import type { Resolved } from '@bindings/Resolved';
import type { HistoryEntry } from '@bindings/HistoryEntry';
import type { CloseOutcome } from '@bindings/CloseOutcome';
import type { Versions } from '@bindings/Versions';
import { ChangesMock } from '../../lib/changes-mock';
import type { KataEvent, RunRecord, RunDetail } from '../../lib/events';
import { seedCatalog, validateLocal, previewFixture, runScriptHead, runScriptMid, runScriptTail, PENDING_PERMISSION, mockVersions, type ScriptStep } from '../../lib/mock';
import { history, runDetailFixture, katasFixture, presetsFixture } from '../../lib/library';
import type { ZoomStep } from '../../lib/zoom-keys';
import { KataTransport, NO_BACKEND } from './kata-transport';
import type { BrandLoad } from '@bindings/BrandLoad';
import type { Theme } from '@bindings/Theme';
import { mockBrand } from '../../lib/brand-mock';
import type { Ticket } from '@bindings/Ticket';
import type { TicketMove } from '@bindings/TicketMove';
import type { TicketSettings } from '@bindings/TicketSettings';
import type { TicketStatus } from '@bindings/TicketStatus';
import type { TrackerKind } from '@bindings/TrackerKind';
import type { TrackerSetup } from '@bindings/TrackerSetup';

/** How long the scripted agent takes to read a message the operator sent. */
const MESSAGE_READ_MS = 600;

/** The `?demo=` value of the address in a plain browser, or null; this class never runs under Tauri. */
const demoParam = (): string | null => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('demo'));

/** One scripted run in flight: what to play after an answer or a decision, and what finishing it does. */
interface ScriptedRun {
  mid: ScriptStep[];
  timers: ReturnType<typeof setTimeout>[];
  /** The run is paused on an ask or a permission the operator has not settled. */
  awaiting?: boolean;
  /** The run has reached a terminal event or been cancelled. */
  ended?: boolean;
}

/** The answer of a read, or its rejection, as a promise. A module function, so it is not a member of the transport. */
function settled<T>(read: () => T): Promise<T> {
  try {
    return Promise.resolve(read());
  } catch (e) {
    return Promise.reject(e);
  }
}

/** Browser stand-in: fixtures plus scripted runs (head, ask, mid, permission,
 *  tail), unblocked by submitAnswer / submitDecision. Several runs play at once,
 *  each tagged with its own id. */
export class MockTransport extends KataTransport {
  /** Every screen listening for events: several runs play at once, each with its own listener. */
  private readonly listeners = new Set<(runId: string, ev: KataEvent, seq?: number) => void>();
  private readonly runs = new Map<string, ScriptedRun>();
  private nextRun = 0;
  /** The repository mode's fixture repository. */
  private readonly changes = new ChangesMock();
  /** The theme the engineer last picked in this browser session; null until they pick one. */
  private theme: Theme | null = null;
  private settings: Settings = { mode: 'workbench', remember: true, tickets: { enabled: true, jiraEmail: 'dev@shop.test' } };
  /** Everything each run said, in order, for a screen opened late. */
  private readonly histories = new Map<string, HistoryEntry[]>();

  private emit(runId: string, ev: KataEvent): void {
    const seen = this.histories.get(runId) ?? [];
    this.histories.set(runId, [...seen, { seq: seen.length, event: ev }]);
    for (const listen of [...this.listeners]) listen(runId, ev, seen.length);
  }

  private play(runId: string, segment: ScriptStep[]): void {
    const run = this.runs.get(runId) ?? this.adopt(runId);
    let acc = 0;
    for (const step of segment) {
      acc += step.delay;
      run.timers.push(setTimeout(() => {
        if (step.ev.type === 'ask.requested' || step.ev.type === 'permission.requested') run.awaiting = true;
        const terminal = step.ev.type === 'run.completed' || step.ev.type === 'run.error' || step.ev.type === 'run.cancelled';
        this.emit(runId, step.ev);
        if (terminal) run.ended = true;
      }, acc));
    }
  }

  /** A run id nobody started here (a test driving an answer cold) plays the Workbench script. */
  private adopt(runId: string): ScriptedRun {
    const run: ScriptedRun = { mid: runScriptMid, timers: [] };
    this.runs.set(runId, run);
    return run;
  }

  catalog(workdir: string | null): Promise<CatalogEntry[]> {
    void workdir;
    return Promise.resolve(seedCatalog);
  }
  listRuns(): Promise<RunRecord[]> { return Promise.resolve([...history]); }
  loadRun(id: string): Promise<RunDetail> { return Promise.resolve(runDetailFixture(id)); }
  loadSpec(_path: string): Promise<RunSpec> { return Promise.reject(new Error(NO_BACKEND)); }
  saveSpec(_path: string, _spec: RunSpec): Promise<void> { return Promise.reject(new Error(NO_BACKEND)); }
  validateSpec(spec: RunSpec): Promise<string[]> { return Promise.resolve(validateLocal(spec)); }
  previewRun(spec: RunSpec): Promise<Resolved> { return Promise.resolve(previewFixture(spec)); }
  listKatas(): Promise<KataListing> { return Promise.resolve({ katas: katasFixture, failures: [] }); }
  loadKata(name: string): Promise<RunSpec> { return Promise.resolve(katasFixture.find((k) => k.name === name) ?? katasFixture[0]); }
  saveKata(_spec: RunSpec): Promise<void> { return Promise.resolve(); }
  listPresets(): Promise<Preset[]> { return Promise.resolve(presetsFixture); }
  savePreset(_name: string, _body: string): Promise<void> { return Promise.resolve(); }
  exportBundle(_spec: RunSpec, _out: string): Promise<void> { return Promise.reject(new Error(NO_BACKEND)); }
  sdlcSettings(): Promise<Settings> { return Promise.resolve({ ...this.settings }); }
  sdlcSaveSettings(settings: Settings): Promise<void> { this.settings = { ...settings }; return Promise.resolve(); }

  openUrl(url: string): Promise<void> { window.open(url, '_blank', 'noopener,noreferrer'); return Promise.resolve(); }
  /** A plain browser has no window to zoom. */
  zoom(_step: ZoomStep): Promise<number> { return Promise.resolve(1); }
  appVersions(): Promise<Versions> { return Promise.resolve(mockVersions(demoParam())); }
  brand(): Promise<BrandLoad> { return Promise.resolve(mockBrand(demoParam(), this.theme)); }
  setTheme(theme: Theme): Promise<void> {
    this.theme = theme;
    return Promise.resolve();
  }
  copyText(text: string): Promise<void> { return navigator.clipboard.writeText(text); }
  pickDirectory(): Promise<string | null> { return Promise.resolve(null); }
  pickOpenSpec(): Promise<string | null> { return Promise.resolve(null); }
  pickSaveSpec(): Promise<string | null> { return Promise.resolve(null); }

  async onRunEvent(cb: (runId: string, ev: KataEvent, seq?: number) => void): Promise<() => void> {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }
  /** Every run plays the Workbench's scripted run; the group a Workbench host passes changes nothing here. */
  async runSpec(spec: RunSpec, group?: string): Promise<string> {
    void spec;
    void group;
    const id = String(++this.nextRun);
    this.runs.set(id, { mid: runScriptMid, timers: [] });
    this.play(id, runScriptHead);
    return id;
  }
  async onCloseAsked(cb: (ask: CloseOutcome) => void): Promise<() => void> {
    // `?demo=close` (browser only) asks the close question once the app shell listens, so the browser checks can see the dialog.
    if (demoParam() === 'close') queueMicrotask(() => cb({ type: 'ask', running: [{ what: 'a run in /work/shop' }] }));
    return () => undefined;
  }
  async sdlcRunHistory(runId: string): Promise<HistoryEntry[]> { return [...(this.histories.get(runId) ?? [])]; }
  async sdlcCloseAnswer(confirm: boolean): Promise<void> { void confirm; }
  async cancelRun(runId: string): Promise<void> {
    const run = this.runs.get(runId);
    if (!run) return;
    run.timers.forEach(clearTimeout);
    run.timers = [];
    run.ended = true;
  }
  async submitAnswer(runId: string, id: string, answers: string[][]): Promise<void> {
    this.emit(runId, { type: 'ask.answered', id, answers });
    const run = this.runs.get(runId) ?? this.adopt(runId);
    run.awaiting = false;
    this.play(runId, run.mid);
  }
  /** The scripted run answers the way the engine does: refused while it waits on the operator, silent once it has ended, otherwise sent and, a moment later, read. */
  async sendMessage(runId: string, id: string, text: string): Promise<void> {
    const run = this.runs.get(runId) ?? this.adopt(runId);
    if (run.ended) return;
    if (run.awaiting) {
      this.emit(runId, { type: 'message.refused', id, reason: 'waiting-on-operator', text });
      return;
    }
    this.emit(runId, { type: 'message.sent', id, text, sent_at: Date.now() });
    run.timers.push(setTimeout(() => {
      if (!run.ended) this.emit(runId, { type: 'message.read', id, read_at: Date.now() });
    }, MESSAGE_READ_MS));
  }
  async submitDecision(runId: string, id: string, allow: boolean, message: string | null): Promise<void> {
    this.emit(runId, { type: 'permission.decided', id, ...PENDING_PERMISSION, allow, decided_by: 'operator', message: message ?? undefined });
    const run = this.runs.get(runId);
    if (run) run.awaiting = false;
    this.play(runId, runScriptTail);
  }

  changesReady(_workdir: string | null): Promise<HoshinReadiness> { return Promise.resolve(this.changes.ready()); }
  changesRepo(folder: string): Promise<HoshinRepoView> { return Promise.resolve(this.changes.repo(folder)); }
  changesShow(_folder: string, _system: string, change: string): Promise<HoshinChangeView> { return settled(() => this.changes.show(change)); }
  changesContext(folder: string): Promise<HoshinKnowledge[]> { return settled(() => this.changes.context(folder)); }
  changesDiff(_folder: string, _system: string, change: string): Promise<HoshinDiff> { return settled(() => this.changes.diff(change)); }
  changesSet(_folder: string, _system: string, change: string, action: HoshinAction): Promise<HoshinChangeView> {
    return settled(() => this.changes.set(change, action));
  }
  changesDelete(folder: string, _system: string, change: string): Promise<HoshinRepoView> { return settled(() => this.changes.delete(change, folder)); }
  changesCheck(_folder: string, _system: string, change: string): Promise<HoshinCheck[]> { return settled(() => this.changes.check(change)); }
  changesRunSpec(folder: string, request: HoshinRunRequest): Promise<RunSpec> {
    return settled(() => this.changes.runSpec(request, folder, this.settings.tickets.enabled));
  }
  ticketStatus(folder: string): Promise<TicketStatus> { return Promise.resolve(this.changes.ticketStatus(folder, this.settings.tickets.enabled)); }
  ticketShow(_folder: string, _system: string, key: string): Promise<Ticket> { return settled(() => this.changes.ticket(key, this.settings.tickets.enabled)); }
  ticketMoves(_folder: string, _system: string, key: string): Promise<TicketMove[]> {
    return settled(() => this.changes.moves(key, this.settings.tickets.enabled));
  }
  ticketMove(_folder: string, _system: string, key: string, id: string): Promise<Ticket> {
    return settled(() => this.changes.move(key, id, this.settings.tickets.enabled));
  }
  ticketWhoami(_folder: string, _system: string): Promise<string> { return Promise.resolve('Alex Example'); }
  ticketSaveSettings(settings: TicketSettings): Promise<Settings> {
    this.settings = { ...this.settings, tickets: { ...settings } };
    return Promise.resolve({ ...this.settings });
  }
  ticketSaveToken(_tracker: TrackerKind, _host: string, _token: string): Promise<void> { return Promise.resolve(); }
  ticketSaveSetup(folder: string, system: string, setup: TrackerSetup): Promise<TicketStatus> {
    return settled(() => this.changes.saveSetup(folder, system, setup, this.settings.tickets.enabled));
  }
}
