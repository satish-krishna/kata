import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import { ChangesMock } from '../../lib/changes-mock';
import type { RepoBoard } from '@bindings/RepoBoard';
import type { ReviewStanding } from '@bindings/ReviewStanding';
import type { Stop } from '@bindings/Stop';
import type { Readiness } from '@bindings/Readiness';
import type { RunSpec } from '@bindings/RunSpec';
import type { CatalogEntry } from '@bindings/CatalogEntry';
import type { Preset } from '@bindings/Preset';
import type { KataListing } from '@bindings/KataListing';
import type { Layout } from '@bindings/Layout';
import type { Settings } from '@bindings/Settings';
import type { WorkspaceChoice } from '@bindings/WorkspaceChoice';
import type { WorkspaceEntry } from '@bindings/WorkspaceEntry';
import type { WorkspaceScan } from '@bindings/WorkspaceScan';
import type { ContextState } from '@bindings/ContextState';
import type { InstructionsState } from '@bindings/InstructionsState';
import type { ChangeInfo } from '../../lib/sdlc-mock-types';
import type { ChangeView } from '@bindings/ChangeView';
import type { WorkspaceView } from '@bindings/WorkspaceView';
import type { BranchInfo } from '@bindings/BranchInfo';
import type { AppRows } from '@bindings/AppRows';
import type { BuildScope } from '@bindings/BuildScope';
import type { Snapshot } from '@bindings/Snapshot';
import type { SnapshotTarget } from '@bindings/SnapshotTarget';
import type { DocumentRead } from '@bindings/DocumentRead';
import type { OpenedChange } from '@bindings/OpenedChange';
import type { OpenNotice } from '@bindings/OpenNotice';
import type { ParsedRead } from '@bindings/ParsedRead';
import type { Leftovers } from '@bindings/Leftovers';
import type { ChangeStart } from '@bindings/ChangeStart';
import type { AcceptOutcome } from '@bindings/AcceptOutcome';
import type { ChangeDocument } from '@bindings/ChangeDocument';
import type { RejectOutcome } from '@bindings/RejectOutcome';
import type { CopyRemoval } from '@bindings/CopyRemoval';
import type { RemoveOutcome } from '@bindings/RemoveOutcome';
import type { RunLink } from '@bindings/RunLink';
import type { TaskLink } from '@bindings/TaskLink';
import type { BuildStatus } from '@bindings/BuildStatus';
import type { MigratePlan } from '@bindings/MigratePlan';
import type { MigrationOffer } from '@bindings/MigrationOffer';
import type { RedRecord } from '@bindings/RedRecord';
import type { ReviewRecord } from '@bindings/ReviewRecord';
import type { ChangeRepo } from '@bindings/ChangeRepo';
import type { Part } from '@bindings/Part';
import type { CommitFiles } from '@bindings/CommitFiles';
import type { DiffListing } from '@bindings/DiffListing';
import type { FilePair } from '@bindings/FilePair';
import type { BaseInfo } from '@bindings/BaseInfo';
import type { BaseCheck } from '@bindings/BaseCheck';
import type { RepoCheckView } from '@bindings/RepoCheckView';
import type { BaselineApproved } from '@bindings/BaselineApproved';
import type { RerunOutcome } from '@bindings/RerunOutcome';
import type { StartChecks } from '@bindings/StartChecks';
import type { OldChecksNotice } from '@bindings/OldChecksNotice';
import type { RenameOutcome } from '@bindings/RenameOutcome';
import type { DeclareView } from '@bindings/DeclareView';
import type { RunningStep } from '@bindings/RunningStep';
import type { StepEvent } from '@bindings/StepEvent';
import type { StepKind } from '@bindings/StepKind';
import type { StepProgress } from '@bindings/StepProgress';
import type { PullRequestsView } from '@bindings/PullRequestsView';
import type { Resolved } from '@bindings/Resolved';
import type { KataEvent, RunRecord, RunDetail } from '../../lib/events';
import { seedCatalog, seedSpec, validateLocal, previewFixture, runScriptHead, runScriptMid, runScriptTail, PENDING_PERMISSION, mockVersions, type ScriptStep } from '../../lib/mock';
import { history, runDetailFixture, katasFixture, presetsFixture } from '../../lib/library';
import type { OpenRun } from '@bindings/OpenRun';
import type { Opens } from '@bindings/Opens';
import type { RunningEntry } from '@bindings/RunningEntry';
import type { RunRef } from '@bindings/RunRef';
import { MOCK_BUILD_CHANGE, MOCK_DONE_CHANGE, MOCK_LEGACY_FOLDER, mockLegacyOffer, mockLocalOffer, mockMigrationPlan, MOCK_LAYOUTS, MOCK_MASTER, MOCK_NOT_SWITCHABLE, MOCK_PLUGIN_VERSION, MOCK_SINGLE_FOLDER, MOCK_SINGLE_WORKSPACE, MOCK_SDLC_CATALOG, MOCK_SETUP_FOLDER, MOCK_WORKSPACE_FOLDER, MockBuildHost, mockBoard, mockChangeKey, mockDefaultPicks, mockStanding, mockReviewView, mockRoundOffer, mockRoundPlan, SdlcMock, TRIAGE_LIGHT, buildRunScript, reviewRunScript, roundRunScript, sdlcSetupScript, sdlcSpecScript, sdlcTriageScript } from '../../lib/sdlc-mock';
import type { ZoomStep } from '../../lib/zoom-keys';
import type { AppTurn } from '@bindings/AppTurn';
import type { BuildState } from '@bindings/BuildState';
import type { RoundOffer } from '@bindings/RoundOffer';
import type { RoundPicks } from '@bindings/RoundPicks';
import type { RoundPlan } from '@bindings/RoundPlan';
import type { BuildEvent } from '@bindings/BuildEvent';
import type { StartForm } from '@bindings/StartForm';
import type { HistoryEntry } from '@bindings/HistoryEntry';
import type { ChangeKey } from '@bindings/ChangeKey';
import type { ChangeRef } from '@bindings/ChangeRef';
import type { CloseOutcome } from '@bindings/CloseOutcome';
import type { HeldRepo } from '@bindings/HeldRepo';
import type { RunForm } from '@bindings/RunForm';
import type { Versions } from '@bindings/Versions';
import type { RunningStrip } from '@bindings/RunningStrip';
import type { BuildRunRef } from '@bindings/BuildRunRef';
import type { HomeList } from '@bindings/HomeList';
import type { HomeOpen } from '@bindings/HomeOpen';
import type { HomeChecked } from '@bindings/HomeChecked';
import type { Refresh } from '@bindings/Refresh';
import type { BuildPreviewKind } from '@bindings/BuildPreviewKind';
import type { BuildSection } from '@bindings/BuildSection';
import type { ReviewView } from '@bindings/ReviewView';
import type { StartOutcome } from '@bindings/StartOutcome';
import type { DocumentKind } from '../../lib/build-host';
import { KataTransport, NO_BACKEND, type NamingState, type ReviewStandingInput } from './kata-transport';

/** How long the first scan of the demo setup folder takes, long enough to see the checking steps. */
const SETUP_SCAN_MS = 1800;

/** How long the scripted agent takes to read a message the operator sent. */
const MESSAGE_READ_MS = 600;

/** The `?demo=` value of the address in a plain browser, or null; this class never runs under Tauri. */
const demoParam = (): string | null => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('demo'));
/** The `earlier=<n>` of the address: how many earlier sessions `?demo=sessions` has; 0 without it. */
const earlierParam = (): number => (typeof location === 'undefined' ? 0 : Math.max(0, Number(new URLSearchParams(location.search).get('earlier')) || 0));

/** One scripted run in flight: what to play after an answer or a decision, and what finishing it does. */
interface ScriptedRun {
  kind: 'workbench' | 'sdlc-spec' | 'sdlc-setup' | 'sdlc-triage' | 'build';
  mid: ScriptStep[];
  timers: ReturnType<typeof setTimeout>[];
  onDone: (() => void) | null;
  /** The run is paused on an ask or a permission the operator has not settled. */
  awaiting?: boolean;
  /** The run has reached a terminal event or been cancelled. */
  ended?: boolean;
  /** Called once, when the run ends in any way: a build host carries on from it. */
  onEnd?: () => void;
  /** The text of the question the run waits on, for the running changes. */
  question?: string;
  /** The label a scripted triage was answered with. */
  answer?: string;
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
  /** Every run store listening for events: a build starts several runs, each with its own listener. */
  private readonly listeners = new Set<(runId: string, ev: KataEvent, seq?: number) => void>();
  /** Everything listening for what publishing is doing. */
  private readonly stepListeners = new Set<(event: StepEvent) => void>();
  /** Everything listening for the end of a long step. */
  private readonly stepEndListeners = new Set<(change: ChangeKey) => void>();
  /** The long steps held by `?demo=steps-hold`, by change name, each with what stops it. */
  private readonly heldSteps = new Map<string, { step: RunningStep; stop: () => void }>();
  private readonly runs = new Map<string, ScriptedRun>();
  /** The change of each document run started through `sdlcRunChange`, by run id; a run that has ended no longer holds the checkout. */
  private readonly changeRunsLive = new Map<string, string>();
  /** The change each scripted run started through the plugin, by `<system>/<transcript>`, from its `change start` answer. */
  private readonly triageStarted = new Map<string, string>();
  private nextRun = 0;
  /** `?demo=build-long` (browser only) widens the build demo to three repositories, seventeen tasks, many files and findings, so every area of the build page overflows at 1280 by 800. */
  /** The repository mode's fixture repository. */
  private readonly changes = new ChangesMock();
  private readonly sdlc = new SdlcMock(demoParam() === 'build-long', demoParam(), earlierParam());
  private setupScanned = false;
  /** Set once the legacy fixture folder is migrated; from then on it opens like any workspace. */
  private migrated = false;
  /** The build layout a browser session has saved; a fresh session starts with none. */
  private buildLayout: Record<string, unknown> = {};

  /** Everything each run said, in order, for a session opened late. */
  private readonly histories = new Map<string, HistoryEntry[]>();
  private readonly buildListeners = new Set<(event: BuildEvent) => void>();
  private readonly runningListeners = new Set<(strip: RunningStrip) => void>();
  private readonly closeListeners = new Set<(ask: CloseOutcome) => void>();
  /** The scripted builds: several changes at once, each holding the repositories it works in. */
  private readonly host = new MockBuildHost({
    launch: (change, repo, onEnd, instructions) => this.launchBuildRun(change, repo, onEnd, instructions),
    cancel: (runId) => void this.cancelRun(runId),
    status: (change) => (this.sdlc.hasBuildLog(change.change) ? this.sdlc.buildStatus(change.change) : null),
    announce: (event) => {
      for (const listen of [...this.buildListeners]) listen(event);
      this.announceRunning();
    },
    now: () => Date.now(),
    repos: (change) => this.sdlc.buildRepos(change.change),
    oneAtATime: () => this.sdlc.oneAtATime(),
  });

  private emit(runId: string, ev: KataEvent): void {
    const seen = this.histories.get(runId) ?? [];
    this.histories.set(runId, [...seen, { seq: seen.length, event: ev }]);
    for (const listen of [...this.listeners]) listen(runId, ev, seen.length);
    if (ev.type === 'tool.result' && ev.output) this.noteStarted(runId, ev.output);
    if (ev.type === 'ask.requested' || ev.type === 'ask.answered' || ev.type === 'permission.requested' || ev.type === 'permission.decided') this.announceRunning();
  }

  /** A run's tool printed the plugin's `change start` answer: remember the change it started under the run's transcript, as the backend reads it from the run's record. */
  private noteStarted(runId: string, output: string): void {
    let answer: { event?: string; system?: string; change?: string; outcome?: string } | null;
    try {
      answer = JSON.parse(output) as typeof answer;
    } catch {
      return;
    }
    if (typeof answer !== 'object' || answer === null || answer.event !== 'change.start' || answer.outcome !== 'passed' || !answer.system || !answer.change) return;
    const log = (this.histories.get(runId) ?? []).map((h) => h.event).find((e) => e.type === 'log' && e.message.startsWith('transcript: '));
    const stem = log?.type === 'log' ? (log.message.split(/[\\/]/).pop() ?? '').replace(/\.[^.]*$/, '') : '';
    if (stem !== '') this.triageStarted.set(`${answer.system}/${stem}`, answer.change);
  }

  private finish(run: ScriptedRun): void {
    run.ended = true;
    const onEnd = run.onEnd;
    run.onEnd = undefined;
    onEnd?.();
  }

  private launchBuildRun(change: ChangeRef, repo: string, onEnd: () => void, instructions?: string): string {
    const name = repo === 'review' ? `sdlc-build-${change.change}-review` : `sdlc-build-${repo}`;
    const task = instructions === undefined ? seedSpec().task : `Use the hoshin build skill.\n\nInstructions from the engineer for this run:\n${instructions}`;
    const spec: RunSpec = { ...seedSpec(), name, task, workdir: `${MOCK_WORKSPACE_FOLDER}/${repo}` };
    const id = String(++this.nextRun);
    const { run, head } = this.begin(spec, `build:${change.system}/${change.change}`);
    run.onEnd = onEnd;
    this.runs.set(id, run);
    this.play(id, head);
    return id;
  }

  /** The running changes as the backend would report them, from the scripted builds. */
  private strip(): RunningStrip {
    const entries = this.host.views().map((v): RunningEntry => {
      const asking = v.going.filter((g) => this.runs.get(g.runId)?.awaiting);
      const waiting: RunRef[] = asking.map((g) => ({ run: Number(g.runId), kind: g.repo === 'review' ? 'review' : 'build', repo: g.repo === 'review' ? null : g.repo }));
      const open = (g: { runId: string; repo: string }, waits: boolean): OpenRun => ({ run: Number(g.runId), kind: g.repo === 'review' ? 'review' : 'build', repo: g.repo === 'review' ? null : g.repo, waiting: waits });
      // What the backend says picking the entry opens: the one waiting session, else a list of the runs, else the change.
      const opens: Opens = asking.length === 1 ? { kind: 'session', run: open(asking[0], true) } : asking.length > 1 ? { kind: 'list', runs: asking.map((g) => open(g, true)) } : v.going.length > 0 ? { kind: 'list', runs: v.going.map((g) => open(g, false)) } : { kind: 'change' };
      const base = { change: v.change, since: v.changedMs, waiting, opens, workspaceId: this.sdlc.getWorkspaces()[0]?.id ?? null };
      if (asking.length > 0) return { ...base, state: 'needsAnswer', text: this.runs.get(asking[0].runId)?.question ?? 'A question is waiting.', run: Number(asking[0].runId) };
      if (v.going.length > 0) return { ...base, state: 'working', stage: v.going[0].repo === 'review' ? 'review' : 'build', repo: v.going[0].repo === 'review' ? null : v.going[0].repo, run: Number(v.going[0].runId) };
      if (v.reviewWaiting.length > 0) return { ...base, state: 'reviewWaiting', holder: v.reviewWaiting[0].holder };
      if (v.heldStart.length > 0) return { ...base, state: 'held', holder: v.heldStart[0].holder };
      return { ...base, state: 'finished' };
    });
    const count = (state: RunningEntry['state']): number => entries.filter((e) => e.state === state).length;
    return { shown: entries.slice(0, 3), all: entries, counts: { running: count('working'), needsYou: count('needsAnswer') + count('needsPermission') + count('stopped'), waiting: count('held') + count('reviewWaiting'), finished: count('finished') } };
  }

  private announceRunning(): void {
    if (this.runningListeners.size === 0) return;
    const strip = this.strip();
    for (const listen of [...this.runningListeners]) listen(strip);
  }

  private play(runId: string, segment: ScriptStep[]): void {
    const run = this.runs.get(runId) ?? this.adopt(runId);
    let acc = 0;
    for (const step of segment) {
      acc += step.delay;
      run.timers.push(setTimeout(() => {
        if (step.ev.type === 'run.completed') run.onDone?.();
        if (step.ev.type === 'ask.requested' || step.ev.type === 'permission.requested') run.awaiting = true;
        const terminal = step.ev.type === 'run.completed' || step.ev.type === 'run.error' || step.ev.type === 'run.cancelled';
        if (step.ev.type === 'ask.requested') run.question = step.ev.questions[0]?.question;
        this.emit(runId, step.ev);
        if (terminal) this.finish(run);
      }, acc));
    }
  }

  /** A run id nobody started here (a test driving an answer cold) plays the Workbench script. */
  private adopt(runId: string): ScriptedRun {
    const run: ScriptedRun = { kind: 'workbench', mid: runScriptMid, timers: [], onDone: null };
    this.runs.set(runId, run);
    return run;
  }

  /** Pick the script for a run by its spec: a build run by its group, an AI-SDLC run by its name, anything else is the Workbench demo. */
  private begin(spec: RunSpec, group: string | undefined): { run: ScriptedRun; head: ScriptStep[] } {
    const make = (kind: ScriptedRun['kind'], mid: ScriptStep[], onDone: (() => void) | null = null): ScriptedRun => ({ kind, mid, timers: [], onDone });
    if (group?.startsWith('build:') || spec.name.startsWith('sdlc-build')) {
      if (spec.name.includes('review')) {
        return { run: make('build', reviewRunScript.mid, () => this.sdlc.recordReview()), head: reviewRunScript.head };
      }
      const repo = spec.workdir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
      const tasks = this.sdlc.readyTasks(repo);
      // A round on a repository with nothing left to build: one scripted run per request, so two repositories' agents start together.
      if (tasks.length === 0 && spec.task.includes('Instructions from the engineer')) {
        const round = roundRunScript(repo);
        return { run: make('build', round.mid), head: round.head };
      }
      // `?demo=sessions`: the repository's session reads the plan and keeps working, so it is still running when the browser check looks.
      if (demoParam() === 'sessions') return { run: make('build', []), head: buildRunScript(repo, [], false).head.slice(0, 4) };
      const script = buildRunScript(repo, tasks, repo === 'customer-portal' && tasks.length > 0 && tasks[0].id === 'T2', repo === 'billing-api' && tasks.length > 0);
      return { run: make('build', script.mid, () => this.sdlc.commitRows(tasks)), head: script.head };
    }
    if (spec.name.endsWith('-triage')) {
      this.sdlc.beginRun();
      const run = make('sdlc-triage', sdlcTriageScript.mid);
      run.onDone = () => { if (run.answer === TRIAGE_LIGHT) this.sdlc.createFix(); };
      return { run, head: sdlcTriageScript.head };
    }
    if (spec.name.startsWith('sdlc-')) {
      const setup = spec.name === 'sdlc-setup';
      this.sdlc.beginRun();
      const script = setup ? sdlcSetupScript : sdlcSpecScript;
      return { run: make(setup ? 'sdlc-setup' : 'sdlc-spec', script.mid, setup ? () => this.sdlc.finishSetup(spec.task.includes('--instructions')) : null), head: script.head };
    }
    return { run: make('workbench', runScriptMid), head: runScriptHead };
  }

  catalog(workdir: string | null): Promise<CatalogEntry[]> {
    return Promise.resolve(workdir === MOCK_WORKSPACE_FOLDER || workdir === MOCK_SINGLE_FOLDER || workdir === MOCK_SINGLE_WORKSPACE || workdir === MOCK_LEGACY_FOLDER ? [...seedCatalog, ...MOCK_SDLC_CATALOG] : seedCatalog);
  }
  listRuns(): Promise<RunRecord[]> { return Promise.resolve([...history, ...this.sdlc.sessionRecords()]); }
  loadRun(id: string): Promise<RunDetail> {
    const earlier = this.sdlc.sessionRecords().find((r) => r.id === id);
    if (earlier !== undefined) return Promise.resolve({ record: earlier, events: [{ type: 'assistant.text', text: 'An earlier session of this repository.' }] });
    const detail = runDetailFixture(id);
    // The scripted review run: its transcript closes with the findings the build view reads.
    if (id.includes('-review-')) return Promise.resolve({ record: { ...detail.record, id }, events: reviewRunScript.head.map((step) => step.ev) });
    return Promise.resolve(detail);
  }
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
  sdlcSettings(): Promise<Settings> { return Promise.resolve(this.sdlc.getSettings()); }
  sdlcSaveSettings(settings: Settings): Promise<void> { this.sdlc.saveSettings(settings); return Promise.resolve(); }
  sdlcWorkspaces(): Promise<WorkspaceEntry[]> { return Promise.resolve(this.sdlc.getWorkspaces()); }
  sdlcOpenWorkspace(id: string): Promise<WorkspaceChoice> {
    try { return Promise.resolve(this.sdlc.openWorkspace(id)); } catch (e) { return Promise.reject(e); }
  }
  sdlcAddWorkspace(name: string, folder: string, layout?: Layout): Promise<WorkspaceChoice> { return Promise.resolve(this.sdlc.addWorkspace(name, folder, layout)); }
  sdlcRemoveWorkspace(id: string): Promise<WorkspaceChoice> { return Promise.resolve(this.sdlc.removeWorkspace(id)); }
  /** Same rule as the backend's `current_workspace`: the highest last_opened, the earliest in the list on a tie. */
  sdlcCurrentWorkspace(): Promise<string | null> {
    return Promise.resolve(this.sdlc.currentWorkspace());
  }
  sdlcScan(folder: string, layout?: Layout): Promise<WorkspaceScan> {
    // The first scan of the demo folder that needs setup is slow, so the "Checking workspace" steps are visible.
    if (folder === MOCK_SETUP_FOLDER && !this.setupScanned) {
      this.setupScanned = true;
      return new Promise((ok) => setTimeout(() => ok(this.sdlc.scan(folder, layout)), SETUP_SCAN_MS));
    }
    // The real scan does not fail for an ai-sdlc folder: it finds no master repository, and the migration offer comes from `sdlcMigration`.
    if (folder === MOCK_LEGACY_FOLDER && !this.migrated) {
      return Promise.resolve({
        folder,
        layout: layout ?? 'workspace',
        repos: [],
        master: { kind: 'none' },
        master_folder: null,
        marker: null,
        marker_error: null,
        no_repositories: true,
        setup_offered: layout !== 'single-repo',
        add_offer: { kind: 'blocked', reason: 'No git repositories found in this folder. Pick a workspace folder or switch to Single repo.' },
      });
    }
    return Promise.resolve(this.sdlc.scan(folder, layout));
  }
  sdlcContextHealth(_folder: string, _master: string, _system: string, repo: string): Promise<ContextState> { return Promise.resolve(this.sdlc.contextHealth(repo)); }
  sdlcReadContext(_master: string, _system: string, repo: string): Promise<string | null> { return Promise.resolve(this.sdlc.readContext(repo)); }
  sdlcInstructions(_folder: string, _masterRepo: string): Promise<InstructionsState> { return Promise.resolve(this.sdlc.instructions()); }
  /** Scripted from the same fixtures the change page reads; the readiness is the one `sdlcPluginReadiness` answers. */
  async sdlcState(folder: string, systems: string[]): Promise<WorkspaceView> {
    return this.sdlc.workspaceView(systems, await this.sdlcPluginReadiness(folder));
  }
  /** Scripted from the same fixtures as `sdlcState`; rejects a change the workspace does not have. */
  async sdlcChangeState(folder: string, _system: string, change: string): Promise<ChangeView> {
    return this.sdlc.changeView(change, await this.sdlcPluginReadiness(folder));
  }
  /** A test or a demo changes what the workspace holds for a change; the next `sdlcChangeState` and `sdlcState` show it. */
  patchChange(change: string, patch: Partial<ChangeInfo>): void { this.sdlc.patch(change, patch); }
  /** Scripted from the home fixtures; `?demo=finished-many` adds a second system and sixty finished changes. */
  async sdlcHomeList(_workspaceId: string, systems: string[]): Promise<HomeList> { return this.sdlc.homeList(systems, await this.sdlcPluginReadiness(null)); }
  async sdlcHomePick(_workspaceId: string, system: string, systems: string[]): Promise<HomeList> { return this.sdlc.homePick(system, systems, await this.sdlcPluginReadiness(null)); }
  async sdlcHomeOpen(folder: string, system: string, shown: string[], trigger: Refresh): Promise<HomeOpen> {
    await this.slowRead();
    return this.sdlc.homeOpen(system, shown, trigger, await this.sdlcPluginReadiness(folder));
  }
  /** `?demo=slow-read`: the stage read of the home takes 4 s; with `&long=1` it takes 11 s, past the 10 s the notice needs for a step with a 3 s usual time. */
  private slowRead(): Promise<void> {
    if (demoParam() !== 'slow-read') return Promise.resolve();
    const long = typeof location !== 'undefined' && new URLSearchParams(location.search).get('long') === '1';
    return new Promise((resolve) => setTimeout(resolve, long ? 11_000 : 4_000));
  }
  async sdlcHomePullRequests(folder: string, system: string, changes: string[]): Promise<HomeChecked> { return this.sdlc.homePullRequests(system, changes, await this.sdlcPluginReadiness(folder)); }
  /** Every demo folder is there. */
  sdlcMissingFolders(_folders: string[]): Promise<string[]> { return Promise.resolve([]); }
  /** The mock places the folder as the backend does: the single-repo demo's repository is its own master, every other folder is a workspace's. */
  sdlcBranches(master: string): Promise<BranchInfo> { return Promise.resolve(this.sdlc.branches(master === MOCK_SINGLE_FOLDER ? 'single-repo' : 'workspace')); }
  sdlcAppRows(_folder: string, _system: string): Promise<AppRows> { return Promise.resolve(this.sdlc.appRows()); }
  /** Everything the change page opens with, from the fixture the change's home picks; rejects for a change the workspace does not list. */
  async sdlcOpenChange(ref: ChangeRef, doc: string): Promise<OpenedChange> {
    const view = await this.sdlcChangeState(ref.workspace, ref.system, ref.change);
    const planned = view.state.documents.plan.exists;
    // Composed of the transport's own reads, so a test that changes what a read answers changes what the change opens with.
    const text = await this.sdlcReadDoc(ref, doc);
    const parsed = await this.parsedOf(ref, doc);
    // As the backend does: a part that cannot be read is left out with its reason, and the open still succeeds.
    const notices: OpenNotice[] = [];
    const failed = (part: OpenNotice['part']) => (e: unknown): null => {
      notices.push({ part, message: e instanceof Error ? e.message : String(e) });
      return null;
    };
    const status = planned ? await this.sdlcBuildStatus(ref).catch(failed('buildStatus')) : null;
    const review = planned ? await this.sdlcReviewRecord(ref).catch(failed('review')) : null;
    return { view, text, parsed, status, review, notices };
  }
  /** The text and the parsed read of one document, composed of the transport's own reads, so a test that changes what a read answers changes what this answers. A parsed read that fails is an error result, as the backend answers. */
  async sdlcReadDocument(ref: ChangeRef, doc: string): Promise<DocumentRead> {
    const text = await this.sdlcReadDoc(ref, doc);
    const parsed = await this.parsedOf(ref, doc);
    return { text, parsed };
  }
  private parsedOf(ref: ChangeRef, doc: string): Promise<ParsedRead | null> {
    if (doc !== 'spec' && doc !== 'plan') return Promise.resolve(null);
    return this.sdlcReadParsed(ref, doc).catch((e): ParsedRead => ({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
  }
  sdlcReadDoc(ref: ChangeRef, doc: string): Promise<string | null> {
    try {
      return Promise.resolve(this.sdlc.readDoc(ref.change, doc));
    } catch (e) {
      return Promise.reject(e);
    }
  }
  sdlcSnapshot(_target: SnapshotTarget): Promise<Snapshot> { return Promise.resolve(this.sdlc.snapshot()); }
  sdlcLeftovers(_target: SnapshotTarget, _before: Snapshot, _build?: BuildScope): Promise<Leftovers> { return Promise.resolve(this.sdlc.leftovers()); }
  sdlcDiscard(_target: SnapshotTarget, _before: Snapshot, paths: string[], _build?: BuildScope): Promise<void> { this.sdlc.discard(paths); return Promise.resolve(); }
  sdlcChangeName(title: string): Promise<string> { return Promise.resolve(this.sdlc.changeName(title)); }
  /** The change the run's own events name as started: the plugin's `change start` answer among its tool results, as the backend reads the run's record. */
  sdlcTriageChange(transcript: string, system: string): Promise<string | null> {
    return Promise.resolve(this.triageStarted.get(`${system}/${transcript}`) ?? null);
  }
  sdlcStartChange(folder: string, system: string, title: string, _workType: string, _scope: string, branch?: string): Promise<ChangeStart> {
    const name = this.sdlc.changeName(title);
    return this.longStep({ workspace: folder, system, change: name }, 'starting', 'Starting the change', () => this.sdlc.startChange(title, branch), { outcome: 'stopped', answer: [] });
  }
  sdlcNaming(_folder: string, _masterRepo: string, _system: string): Promise<NamingState> { return Promise.resolve(this.sdlc.naming()); }
  sdlcCheckScope(_folder: string, scope: string): Promise<string[]> { return Promise.resolve(scope.includes(' ') ? ['a scope cannot contain a space'] : []); }
  sdlcRenameBranch(folder: string, _workspaceId: string, system: string, change: string, to: string): Promise<RenameOutcome> {
    return this.longStep({ workspace: folder, system, change }, 'renaming', 'Renaming the change', () => this.sdlc.renameBranch(change, to), { outcome: 'stopped', answer: [] });
  }
  /** Refused, as the backend refuses it, while a change's document run is live. */
  sdlcCheckout(master: string, branch: string): Promise<void> {
    if (master === MOCK_SINGLE_FOLDER) return Promise.reject(MOCK_NOT_SWITCHABLE);
    const busy = [...this.changeRunsLive].find(([id]) => this.runs.get(id)?.ended !== true);
    if (busy !== undefined) return Promise.reject(`The change ${busy[1]} has a run working in ${master}. Switch the branch after the run ends.`);
    this.sdlc.checkout(branch);
    return Promise.resolve();
  }
  sdlcAccept(change: ChangeRef, doc: ChangeDocument): Promise<AcceptOutcome> {
    return this.longStep(change, { accepting: doc }, `Accepting the ${doc}`, () => this.sdlc.accept(change.change, doc), { outcome: 'stopped', accepted: false });
  }
  sdlcCopyRemoval(change: ChangeRef): Promise<CopyRemoval> { return Promise.resolve(this.sdlc.copyRemoval(change.change)); }
  sdlcCopyBranch(change: ChangeRef): Promise<string> { return Promise.resolve(this.sdlc.copyBranch(change.change)); }
  sdlcRemoveCopy(change: ChangeRef): Promise<RemoveOutcome> {
    return this.longStep(change, 'removingCopy', "Removing the change's copy", () => this.sdlc.removeCopy(change.change), { outcome: 'stopped', kept: [] });
  }
  sdlcOpenCopyFolder(change: ChangeRef): Promise<void> {
    try {
      this.sdlc.openCopyFolder(change.change);
      return Promise.resolve();
    } catch (e) {
      return Promise.reject(e);
    }
  }
  sdlcReject(change: ChangeRef): Promise<RejectOutcome> {
    return this.longStep(change, { rejecting: 'intent' }, 'Rejecting the intent', () => this.sdlc.reject(change.change), { outcome: 'stopped', rejected: false });
  }
  sdlcRunLinks(): Promise<RunLink[]> { return Promise.resolve(this.sdlc.runLinks()); }
  sdlcLinkRun(link: RunLink): Promise<void> { this.sdlc.linkRun(link); return Promise.resolve(); }
  sdlcTaskLinks(): Promise<TaskLink[]> { return Promise.resolve(this.sdlc.taskLinks()); }
  /** The scripted run has no process to wait for. */
  sdlcWaitRunExit(_runId: string, _timeoutMs: number): Promise<boolean> { return Promise.resolve(true); }
  sdlcBuildStatus(ref: ChangeRef): Promise<BuildStatus> { return settled(() => this.sdlc.buildStatus(ref.change)); }
  /** T2 of the build demo and of the finished change has a recorded test that passed before the production code, with 20 lines of output; any other task has no record on this machine. */
  sdlcRedRecord(ref: ChangeRef, _repo: string, task: string): Promise<RedRecord> {
    if ((ref.change !== MOCK_BUILD_CHANGE && ref.change !== MOCK_DONE_CHANGE) || task !== 'T2') {
      return Promise.resolve({ observed: false, reason: `no red recorded for ${task} on this machine`, stored: null });
    }
    const cases = ['opens the file dialog', 'lists the picked photos', 'keeps the order of the picked photos', 'shows a thumbnail for each photo', 'removes a photo', 'refuses a file that is not an image', 'refuses an eleventh photo', 'says how many photos are left', 'disables Add at ten photos', 'keeps the photos when the form is saved'];
    const output = ['> customer-portal@2.8.0 test', '> vitest run photo-picker', '', ' RUN  v3.2.4 D:/Work/acme-commerce/customer-portal', '', ...cases.map((c) => ` ✓ photo picker > ${c}`), '', ' Test Files  1 passed (1)', '      Tests  10 passed (10)', '   Start at  10:42:07', '   Duration  1.84s'].join('\n');
    return Promise.resolve({ observed: false, reason: 'the test passed at 3f2a9c1, before the production code', stored: { commit: '3f2a9c1e0b7d3c5a8e6f1b2d4c7a9e0f3b5d8c1a', outcome: 'passed', output } });
  }
  sdlcBuildBoard(repos: string[], status: BuildStatus, going: string[], stopped: { [repo: string]: Stop | undefined }, appTurn?: AppTurn | null): Promise<RepoBoard[]> { return Promise.resolve(mockBoard(repos, status, going, stopped, appTurn ?? null)); }
  /** Asked for every folder the home opens, as the backend is; only the legacy fixture folder has anything to migrate. */
  sdlcMigration(folder: string): Promise<MigrationOffer | null> {
    if (folder === MOCK_LEGACY_FOLDER && !this.migrated) return Promise.resolve(mockLegacyOffer());
    // `?demo=migrate-local`: the demo workspace opens, with a refused offer for this machine's files.
    if (folder === MOCK_WORKSPACE_FOLDER && demoParam() === 'migrate-local') return Promise.resolve(mockLocalOffer());
    return Promise.resolve(null);
  }
  sdlcMigrate(folder: string): Promise<MigratePlan> {
    if (folder === MOCK_LEGACY_FOLDER) { this.migrated = true; return Promise.resolve(mockMigrationPlan(true)); }
    return Promise.reject(new Error('this folder has nothing to migrate'));
  }
  sdlcReviewStanding(input: ReviewStandingInput): Promise<ReviewStanding> { return Promise.resolve(mockStanding(input)); }
  /** The fixture's parsed read; only the transport's own reads call it. */
  sdlcReadParsed(ref: ChangeRef, doc: string): Promise<ParsedRead | null> { return settled(() => this.sdlc.readParsed(ref.change, doc)); }
  sdlcReviewRecord(ref: ChangeRef): Promise<ReviewRecord | null> { return settled(() => { this.sdlc.homeOf(ref.change); return this.sdlc.reviewRecord(); }); }
  sdlcBuildHeads(ref: ChangeRef, repos: string[]): Promise<Record<string, string>> { return settled(() => { this.sdlc.homeOf(ref.change); return this.sdlc.heads(repos); }); }
  sdlcPluginReadiness(_workdir: string | null): Promise<Readiness> {
    return Promise.resolve({ kind: 'ready', plugin: { dir: '~/.claude/plugins/hoshin', version: MOCK_PLUGIN_VERSION, layouts: MOCK_LAYOUTS }, gh: 'present' });
  }
  sdlcChangeRepos(ref: ChangeRef): Promise<ChangeRepo[]> { return settled(() => this.sdlc.changeRepos(ref.workspace, ref.change)); }
  sdlcMissingChangeBranches(ref: ChangeRef): Promise<string[]> { return settled(() => { this.sdlc.homeOf(ref.change); return []; }); }
  sdlcDiffFiles(_repoPath: string, part: Part): Promise<DiffListing> { return Promise.resolve(this.sdlc.diffFiles(part)); }
  sdlcCommitFiles(repoPath: string): Promise<CommitFiles[]> { return Promise.resolve(this.sdlc.commitFiles(repoPath)); }
  sdlcDiffPair(_repoPath: string, _part: Part, path: string): Promise<FilePair> { return Promise.resolve(this.sdlc.diffPair(path)); }
  sdlcDiffBase(_repoPath: string): Promise<BaseInfo> { return Promise.resolve(this.sdlc.diffBase()); }
  sdlcOldChecks(_folder: string, systems: string[]): Promise<OldChecksNotice[]> { return Promise.resolve(this.sdlc.oldChecks(systems)); }
  sdlcOldChecksSeen(systems: string[]): Promise<void> { this.sdlc.oldChecksSeen(systems); return Promise.resolve(); }
  /** The checks on the base of the demo change's repository: passed, failed, then one that is running, or cut off under `?demo=checks-cutoff`, then the rest. `?demo=checks-elsewhere` shows them running in another session; with no demo none has run. */
  sdlcStartChecks(_change: ChangeRef): Promise<StartChecks[]> {
    const at = (secs: number) => new Date(Date.now() - secs * 1000).toISOString();
    const check = (name: string, state: BaseCheck['state'], startedAgo: number | null, endedAgo: number | null): BaseCheck => ({
      check: name, state, exitCode: state === 'passed' ? 0 : state === 'failed' ? 1 : null, output: '', lineCount: 0, canAccept: false, accepted: false,
      startedAt: startedAgo === null ? null : at(startedAgo), endedAt: endedAgo === null ? null : at(endedAgo),
    });
    const demo = demoParam();
    if (demo === 'checks-base' || demo === 'checks-base-moved' || demo === 'checks-base-many') return Promise.resolve([this.baseFailure(demo === 'checks-base-many' ? 9 : 1, check)]);
    if (demo === 'checks-finish' && !this.finishRerun) return Promise.resolve([this.finishFailure()]);
    const cut = demo === 'checks-cutoff';
    const elsewhere = demo === 'checks-elsewhere';
    if (!cut && !elsewhere) {
      const none = ['app-lint', 'rust-fmt', 'app-unit'].map((name) => check(name, 'notRun', null, null));
      return Promise.resolve([{ repo: 'kata', shown: { kind: 'startable' }, base: '3c504eb', checks: none, passed: 0, setupHint: false, startHeld: null, finish: null, elsewhere: false, listed: null, outside: null }]);
    }
    const checks = [
      check('app-lint', 'passed', 300, 256),
      check('rust-fmt', 'passed', 256, 250),
      check('app-unit', cut ? 'cutOff' : 'running', 95, null),
      check('rust-clippy', 'notRun', null, null),
      check('rust-test', 'notRun', null, null),
    ];
    return Promise.resolve([{ repo: 'kata', shown: { kind: 'startable' }, base: '3c504eb', checks, passed: 2, setupHint: false, startHeld: null, finish: null, elsewhere: !cut, listed: cut ? 'cutOff' : 'elsewhere', outside: null }]);
  }
  /** The checks the engineer accepted in this session, so `?demo=checks-base` marks them and settles the start. */
  private readonly acceptedChecks = new Set<string>();
  /** The workflow records the acceptance at the base commit; the demo base `?demo=checks-base-moved` refuses it as a moved base would. */
  sdlcAcceptBaseCheck(_change: ChangeRef, _repo: string, check: string): Promise<BaselineApproved> {
    if (demoParam() === 'checks-base-moved') return Promise.resolve({ approved: null, problems: ['The base moved since the checks ran: the check was not accepted.'] });
    this.acceptedChecks.add(check);
    return Promise.resolve({ approved: { hook: check, base: '3c504eb' }, problems: [] });
  }
  /** Whether the engineer ran the finish checks again in this session; `?demo=checks-finish` then shows the repository finished. */
  private finishRerun = false;
  /** Running the checks of the finish again passes, so the repository counts as finished; the base results are not touched. */
  sdlcRerunFinishChecks(_change: ChangeRef, _repo: string): Promise<RerunOutcome> {
    this.finishRerun = true;
    return Promise.resolve({ kind: 'passed' });
  }
  /** A repository whose build finished and whose check `app-speed` failed at finish, as `?demo=checks-finish` shows it. */
  private finishFailure(): StartChecks {
    const output = "running 1 test\nspeed_targets: every open change's name took 1.2s (limit 1 s)\ntest result: FAILED. 0 passed; 1 failed";
    // The last run on the base passed, so a rerun at finish has a stale base list the page must not show while it runs.
    const base = ['app-speed', 'app-lint', 'rust-fmt'].map((name): BaseCheck => ({ check: name, state: 'passed', exitCode: 0, output: '', lineCount: 0, canAccept: false, accepted: false, startedAt: null, endedAt: null }));
    return { repo: 'kata', shown: { kind: 'startable' }, base: '3c504eb', checks: base, passed: base.length, setupHint: false, startHeld: null, finish: { check: 'app-speed', base: 'passed', output, passed: 11, next: 'sentBackNotFixed', canAccept: false }, elsewhere: false, listed: null, outside: null };
  }
  /** A start that stopped on the base: `failing` checks fail without saying what failed, three others passed; accepted ones are marked and settle the start. */
  private baseFailure(failing: number, check: (name: string, state: BaseCheck['state'], startedAgo: number | null, endedAgo: number | null) => BaseCheck): StartChecks {
    const failed = Array.from({ length: failing }, (_, i) => (failing === 1 ? 'app-speed' : `app-check-${i + 1}`));
    const checks = [
      ...failed.map((name) => {
        const accepted = this.acceptedChecks.has(name);
        return { ...check(name, 'failed', 300, 290), exitCode: 101, output: `running 1 test
speed_targets: every open change's name took 1.2s (limit 1 s)
test result: FAILED. 0 passed; 1 failed`, lineCount: 3, canAccept: !accepted, accepted };
      }),
      ...['app-lint', 'rust-fmt', 'app-unit'].map((name) => check(name, 'passed', 200, 190)),
    ];
    const left = failed.some((name) => !this.acceptedChecks.has(name));
    return { repo: 'kata', shown: { kind: left ? 'baseFailure' : 'allAccepted' }, base: '3c504eb', checks, passed: 3, setupHint: failing >= 3, startHeld: left ? 'Accept or fix the failing checks first' : null, finish: null, elsewhere: false, listed: null, outside: null };
  }
  sdlcChecksView(change: ChangeRef): Promise<RepoCheckView[]> { return Promise.resolve(this.sdlc.checksView(change.change)); }
  /** The plugin's answer to declaring the change done, with the steps it reports on the way; `?demo=done-refused`, `done-partial`, `done-cannot`, `done-gh` and `done-warnings` give each of the other answers. */
  async sdlcDeclareDone(change: ChangeRef): Promise<DeclareView> {
    if (demoParam() === 'steps-hold') {
      return this.longStep(change, 'declaringDone', 'Declaring the change done', () => this.sdlc.declareDone(change.change).view, { kind: 'stopped', pullRequests: [] });
    }
    const { view, steps } = this.sdlc.declareDone(change.change);
    for (const progress of steps) this.announceStep(change, 'declaringDone', progress);
    this.endStep(change);
    return view;
  }

  /** Tell the listeners that the change's step is over. */
  private endStep(change: ChangeRef): void {
    const key = mockChangeKey(change);
    for (const listen of [...this.stepEndListeners]) listen(key);
  }

  private announceStep(change: ChangeRef, kind: StepKind, progress: StepProgress): void {
    const key = mockChangeKey(change);
    for (const listen of [...this.stepListeners]) listen({ change: key, kind, progress });
  }

  /**
   * Report a long step and answer its call. Under `?demo=steps-hold` (browser only) the call stays pending until `stopStep` answers it with
   * `stopped`, so a spec or a browser check can press Stop; otherwise it answers at once.
   */
  private longStep<T>(change: ChangeRef, kind: StepKind, doing: string, run: () => T, stopped: T): Promise<T> {
    const progress: StepProgress = { kind: 'verifying', label: doing, repo: null, check: null, phase: 'other' };
    this.announceStep(change, kind, progress);
    if (demoParam() !== 'steps-hold') return settled(run).finally(() => this.endStep(change));
    return new Promise<T>((resolve) => {
      const step: RunningStep = { change: mockChangeKey(change), kind, doing, progress, liveChecks: [], stopQuestion: null };
      this.heldSteps.set(change.change, { step, stop: () => resolve(stopped) });
    }).finally(() => this.endStep(change));
  }
  /** `?demo=pr-fail` makes the read fail, so the browser checks can see the "Could not check pull requests" note; `?demo=one-pr` keeps only the
   *  first pull request, so they can see the single inline link; `?demo=pr-states` gives each state GitHub can answer with and one it cannot;
   *  `?demo=earlier-declaration` records the pull requests the way an earlier version of Kata did. Browser only; this class never runs under Tauri. */
  async sdlcPullRequestsView(_folder: string, _workspaceId: string, _system: string, change: string, refresh: boolean): Promise<PullRequestsView> {
    const demo = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('demo');
    if (demo === 'pr-fail') throw new Error('the recorded pull requests could not be read');
    const view = this.sdlc.pullRequestsView(change, refresh);
    return demo === 'one-pr' ? { ...view, links: view.links.slice(0, 1) } : view;
  }
  loadBuildLayout(): Promise<unknown> { return Promise.resolve(this.buildLayout); }
  saveBuildLayout(layout: Record<string, unknown>): Promise<void> { this.buildLayout = layout; return Promise.resolve(); }
  openUrl(url: string): Promise<void> { window.open(url, '_blank', 'noopener,noreferrer'); return Promise.resolve(); }
  /** A plain browser has no window to zoom. */
  zoom(_step: ZoomStep): Promise<number> { return Promise.resolve(1); }
  appVersions(): Promise<Versions> { return Promise.resolve(mockVersions(demoParam())); }
  copyText(text: string): Promise<void> { return navigator.clipboard.writeText(text); }
  pickDirectory(): Promise<string | null> { return Promise.resolve(null); }
  pickOpenSpec(): Promise<string | null> { return Promise.resolve(null); }
  pickSaveSpec(): Promise<string | null> { return Promise.resolve(null); }

  async stopStep(change: ChangeRef): Promise<boolean> {
    const held = this.heldSteps.get(change.change);
    if (held === undefined) return false;
    this.heldSteps.delete(change.change);
    held.stop();
    return true;
  }
  async steps(): Promise<RunningStep[]> { return [...this.heldSteps.values()].map((h) => h.step); }
  async onStep(cb: (event: StepEvent) => void): Promise<() => void> {
    this.stepListeners.add(cb);
    return () => { this.stepListeners.delete(cb); };
  }

  async onStepEnd(cb: (change: ChangeKey) => void): Promise<() => void> {
    this.stepEndListeners.add(cb);
    return () => { this.stepEndListeners.delete(cb); };
  }

  async onRunEvent(cb: (runId: string, ev: KataEvent, seq?: number) => void): Promise<() => void> {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  }
  async runSpec(spec: RunSpec, group?: string): Promise<string> {
    const id = String(++this.nextRun);
    const { run, head } = this.begin(spec, group);
    this.runs.set(id, run);
    this.play(id, head);
    return id;
  }
  async onBuildState(cb: (event: BuildEvent) => void): Promise<() => void> {
    this.buildListeners.add(cb);
    return () => { this.buildListeners.delete(cb); };
  }
  async onRunning(cb: (strip: RunningStrip) => void): Promise<() => void> {
    this.runningListeners.add(cb);
    return () => { this.runningListeners.delete(cb); };
  }
  async onCloseAsked(cb: (ask: CloseOutcome) => void): Promise<() => void> {
    this.closeListeners.add(cb);
    // `?demo=close` (browser only) asks the close question once the app shell listens, so the browser checks can see the dialog.
    if (demoParam() === 'close') queueMicrotask(() => cb({ type: 'ask', running: [{ change: 'A', what: 'building in kata' }, { change: 'B', what: 'writing its spec' }] }));
    return () => { this.closeListeners.delete(cb); };
  }
  async sdlcRunHistory(runId: string): Promise<HistoryEntry[]> { return [...(this.histories.get(runId) ?? [])]; }
  async sdlcRunChange(change: ChangeRef, kind: DocumentKind, form: RunForm): Promise<string> {
    void kind;
    const id = await this.runSpec({ ...seedSpec(), name: form.name, task: form.task, workdir: change.workspace });
    this.changeRunsLive.set(id, change.change);
    return id;
  }
  /** `?demo=checks-elsewhere` shows a build another session runs, so a start asks first unless it is told to go on. */
  private maybeElsewhere(evenIfElsewhere: boolean | undefined): boolean {
    return demoParam() === 'checks-elsewhere' && evenIfElsewhere !== true;
  }
  private elsewhereOutcome(): StartOutcome {
    return { kind: 'mayBeRunningElsewhere', repos: ['kata'], since: new Date(Date.now() - 300_000).toISOString(), runningCheck: 'app-unit' };
  }
  async sdlcBuildStart(change: ChangeRef, form: StartForm, evenIfElsewhere?: boolean): Promise<StartOutcome> {
    if (this.maybeElsewhere(evenIfElsewhere)) return this.elsewhereOutcome();
    return this.longStep(change, 'preparingBuild', 'Checking the base', () => this.host.start(change, form), { kind: 'stopped', prepared: [], note: null });
  }
  // The scripted host runs no agent, so the choices a continue or review carries change nothing it shows.
  async sdlcBuildContinue(change: ChangeRef, repo: string, _off?: string[], evenIfElsewhere?: boolean): Promise<StartOutcome> {
    if (this.maybeElsewhere(evenIfElsewhere)) return this.elsewhereOutcome();
    return this.longStep(change, 'preparingBuild', 'Preparing ' + repo, () => this.host.continueRepo(change, repo), { kind: 'stopped', prepared: [], note: null });
  }
  async sdlcBuildState(change: ChangeRef): Promise<BuildState | null> { return this.host.state(change); }
  async sdlcChangeKey(change: ChangeRef): Promise<ChangeKey> { return mockChangeKey(change); }
  async sdlcBuildCancel(change: ChangeRef, repo: string | null): Promise<void> { this.host.cancel(change, repo); }
  async sdlcBuildRuns(change: ChangeRef): Promise<BuildRunRef[]> { return this.host.runs(change); }
  /** The run-spec the backend would compose: a triage or a fix run is always auto, a document run follows the form's permission setting, and the limit and the items are the form's. */
  async sdlcPreviewChangeRun(change: ChangeRef, kind: DocumentKind, form: RunForm): Promise<RunSpec> {
    const base = seedSpec();
    const mode = kind === 'fix' || kind === 'triage' ? 'auto' : form.permissionMode;
    return {
      ...base,
      name: form.name,
      task: form.task,
      workdir: change.workspace,
      permissions: { ...base.permissions, mode },
      leash: { ...base.leash, timeout_secs: form.timeoutSecs, max_turns: null, max_budget_usd: null },
      given: { ...(form.given ?? { hooks: [], skills: [], plugins: [], instructions: [], tool_servers: [] }), required_plugins: ['hoshin'], build: false },
    };
  }
  async sdlcPreviewBuild(change: ChangeRef, which: BuildPreviewKind, repo: string | null, form: StartForm): Promise<BuildSection[]> {
    const status = this.sdlc.buildStatus(change.change);
    const planned = status.repos.length > 0 ? status.repos.map((r) => r.repo) : this.sdlc.buildRepos(change.change);
    const section = (title: string, folder: string | null): BuildSection => ({
      title,
      repo: folder,
      spec: { ...seedSpec(), name: `sdlc-build-${folder ?? 'review'}`, workdir: `${MOCK_WORKSPACE_FOLDER}/${folder ?? MOCK_MASTER}`, leash: { ...seedSpec().leash, timeout_secs: form.timeoutSecs, max_turns: null, max_budget_usd: null } },
    });
    const review = section('Review', null);
    switch (which) {
      case 'start':
      case 'continue-all':
        return [...planned.map((r) => section(r, r)), review];
      case 'continue-one':
        return repo === null || repo === 'review' ? [review] : [section(repo, repo)];
      case 'round':
        return (form.rounds ?? []).map((r) => section(r.repo, r.repo));
      case 'manual-review':
        return [review];
    }
  }
  async sdlcReviewView(change: ChangeRef): Promise<ReviewView> {
    return mockReviewView(this.sdlc.reviewRecord(), this.reviewRepos(change));
  }
  async sdlcReviewStart(change: ChangeRef, _off?: string[]): Promise<StartOutcome> {
    return this.longStep(change, 'preparingReview', 'Checking every repository before the review', () => this.host.reviewStart(change), { kind: 'stopped', prepared: [], note: null });
  }
  async sdlcReviewWaiting(change: ChangeRef): Promise<HeldRepo[]> { return this.host.reviewWaiting(change); }
  /** The repositories a round may go to: the change's own, then the master. */
  private reviewRepos(change: ChangeRef): string[] {
    const apps = this.sdlc.buildStatus(change.change).repos.map((r) => r.repo);
    return this.sdlc.oneAtATime() ? apps : [...apps, MOCK_MASTER];
  }
  async sdlcRoundOffer(change: ChangeRef): Promise<[RoundOffer, RoundPicks]> {
    const offer = mockRoundOffer(this.sdlc.reviewRecord(), this.reviewRepos(change));
    return [offer, mockDefaultPicks(offer)];
  }
  async sdlcRoundPlan(change: ChangeRef, picks: RoundPicks): Promise<RoundPlan> {
    return mockRoundPlan(mockRoundOffer(this.sdlc.reviewRecord(), this.reviewRepos(change)), picks);
  }
  async sdlcRunning(): Promise<RunningStrip> { return this.strip(); }
  async sdlcMarkOpened(change: ChangeRef): Promise<void> { void change; }
  async sdlcCloseAnswer(confirm: boolean): Promise<void> { void confirm; }
  async cancelRun(runId: string): Promise<void> {
    const run = this.runs.get(runId);
    if (!run) return;
    run.timers.forEach(clearTimeout);
    run.timers = [];
    this.finish(run);
    if (run.kind === 'sdlc-spec' || run.kind === 'sdlc-setup' || run.kind === 'sdlc-triage') this.sdlc.cancelRun();
  }
  async submitAnswer(runId: string, id: string, answers: string[][]): Promise<void> {
    this.emit(runId, { type: 'ask.answered', id, answers });
    const run = this.runs.get(runId) ?? this.adopt(runId);
    run.awaiting = false;
    if (run.kind === 'sdlc-triage') {
      run.answer = answers[0]?.[0];
      // Only the light track writes the fix; the other two answers end the run at once.
      this.play(runId, run.answer === TRIAGE_LIGHT ? run.mid : run.mid.slice(-1));
      return;
    }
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
    this.play(runId, run?.kind === 'build' ? run.mid : runScriptTail);
  }

  changesReady(_workdir: string | null): Promise<HoshinReadiness> { return Promise.resolve(this.changes.ready()); }
  changesRepo(_folder: string): Promise<HoshinRepoView> { return Promise.resolve(this.changes.repo()); }
  changesShow(_folder: string, _system: string, change: string): Promise<HoshinChangeView> { return settled(() => this.changes.show(change)); }
  changesSet(_folder: string, _system: string, change: string, action: HoshinAction): Promise<HoshinChangeView> {
    return settled(() => this.changes.set(change, action));
  }
  changesCheck(_folder: string, _system: string, change: string): Promise<HoshinCheck[]> { return settled(() => this.changes.check(change)); }
  changesRunSpec(_folder: string, request: HoshinRunRequest): Promise<RunSpec> { return Promise.resolve(this.changes.runSpec(request)); }
}
