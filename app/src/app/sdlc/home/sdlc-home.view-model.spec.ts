import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { ChangeState } from '@bindings/ChangeState';
import type { ChangeView } from '@bindings/ChangeView';
import type { SystemView } from '@bindings/SystemView';
import type { WorkspaceView } from '@bindings/WorkspaceView';
import type { Readiness } from '@bindings/Readiness';
import type { HomeList } from '@bindings/HomeList';
import type { HomeOpen } from '@bindings/HomeOpen';
import type { HomeRow } from '@bindings/HomeRow';
import type { HomeChecked } from '@bindings/HomeChecked';
import type { HomeAction } from '@bindings/HomeAction';
import type { ChangeKey } from '@bindings/ChangeKey';
import type { ChangeStart } from '@bindings/ChangeStart';
import type { RemoveOutcome } from '@bindings/RemoveOutcome';
import type { RunningStep } from '@bindings/RunningStep';
import type { StepEvent } from '@bindings/StepEvent';
import type { StepKind } from '@bindings/StepKind';
import type { StepProgress } from '@bindings/StepProgress';
import type { WorkspaceEntry } from '@bindings/WorkspaceEntry';
import type { MigratePlan } from '@bindings/MigratePlan';
import type { MigrationOffer } from '@bindings/MigrationOffer';
import type { RunSpec } from '@bindings/RunSpec';
import type { WorkspaceScan } from '@bindings/WorkspaceScan';
import { toastState } from '@spartan-ng/brain/sonner';
import { ProgressStore } from '../../core/progress/progress.store';
import { PROGRESS_STEPS } from '../../lib/progress-steps';
import { LockStore } from '../../core/lock/lock.store';
import { ChangeRunStore, changeRunKey } from '../../core/run/change-run.store';
import { RunStore } from '../../core/run/run.store';
import { VersionsStore } from '../../core/versions/versions.store';
import { SdlcRunner } from '../../core/sdlc/sdlc-runner';
import { RunPreviewViewModel } from '../../core/given/run-preview.view-model';
import { KataTransport, type NamingState } from '../../core/transport/kata-transport';
import { MockTransport } from '../../core/transport/mock-transport';
import { MOCK_WORKSPACE_FOLDER, MOCK_MASTER, MOCK_SINGLE_FOLDER } from '../../lib/sdlc-mock';
import { seedCatalog, seedSpec } from '../../lib/mock';
import { documentForm } from '../../lib/build-host';
import { SdlcHomeViewModel } from './sdlc-home.view-model';

const NEW_FOLDER = 'D:/Work/new-ws';
const toastText = () => toastState.toasts().map((t) => String(t.title)).join(' | ');
const flush = async () => {
  await new Promise((r) => setTimeout(r, 0));
  TestBed.tick();
};

/** `preview: 'confirm'` (the default) lets the preview confirm every run at once, so a test about something else never meets it; `'real'` leaves it to the test. */
function setup(over: { catalogHasPlugin?: boolean; preview?: 'confirm' | 'real'; home?: 'legacy' | 'listed' } = {}) {
  const transport = new MockTransport();
  // The tests that spy on `sdlcState` are about the legacy list; the open-changes home has its own describe.
  if (over.home !== 'listed') vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue({ kind: 'legacy' });
  if (over.catalogHasPlugin === false) vi.spyOn(transport, 'catalog').mockResolvedValue(seedCatalog);
  TestBed.configureTestingModule({
    providers: [SdlcHomeViewModel, RunPreviewViewModel, { provide: KataTransport, useValue: transport }, provideRouter([])],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const lock = TestBed.inject(LockStore);
  const runAgent = vi.spyOn(lock, 'runAgent').mockResolvedValue('success');
  const runSteps = vi.spyOn(lock, 'runSteps');
  const openWorkspace = vi.spyOn(transport, 'sdlcOpenWorkspace');
  const addWorkspace = vi.spyOn(transport, 'sdlcAddWorkspace');
  const removeWorkspace = vi.spyOn(transport, 'sdlcRemoveWorkspace');
  const saveSettings = vi.spyOn(transport, 'sdlcSaveSettings');
  const preview = TestBed.inject(RunPreviewViewModel);
  if (over.preview !== 'real') vi.spyOn(preview, 'open').mockImplementation(async (req) => req.spec);
  return { vm: TestBed.inject(SdlcHomeViewModel), preview, transport, lock, runAgent, runSteps, navigate, openWorkspace, addWorkspace, removeWorkspace, saveSettings, runner: TestBed.inject(SdlcRunner) };
}

const previewReady = (preview: RunPreviewViewModel) => vi.waitFor(() => expect(preview.isOpen() && !preview.busy()).toBe(true));

const scanOf = (over: Partial<WorkspaceScan>): WorkspaceScan => {
  const base: Omit<WorkspaceScan, 'add_offer'> = {
    folder: NEW_FOLDER,
    layout: 'workspace',
    repos: ['commerce-docs', 'customer-portal'],
    master: { kind: 'one', repo: 'commerce-docs', committed: true },
    marker: { version: 1, systems: { commerce: { repos: ['customer-portal'] } } },
    master_folder: `${NEW_FOLDER}/commerce-docs`,
    marker_error: null, no_repositories: false, setup_offered: true,
    ...over,
  };
  const add_offer: WorkspaceScan['add_offer'] = over.add_offer ?? (
    base.no_repositories ? { kind: 'blocked', reason: 'no repos' }
    : base.marker_error !== null ? { kind: 'blocked', reason: base.marker_error }
    : base.master.kind === 'many' ? { kind: 'blocked', reason: 'many' }
    : base.master.kind === 'one' && base.master.committed && base.marker !== null ? { kind: 'add' }
    : base.setup_offered ? { kind: 'setup' }
    : { kind: 'blocked', reason: 'not set up' }
  );
  return { ...base, add_offer };
};
const specOf = (runAgent: { mock: { calls: unknown[][] } }, n = 0) => runAgent.mock.calls[n][1] as RunSpec;

afterEach(() => toastState.reset());

describe('SdlcHomeViewModel init', () => {
  it('opens the last-used workspace with its changes, branches and context health', async () => {
    const { vm } = setup();
    await vm.init();
    expect(vm.current()?.name).toBe('acme-commerce');
    expect(vm.state()).toBe('ready');
    expect(vm.rows().length).toBe(7);
    expect(vm.branches()?.others.map((o) => o.change)).toEqual(['2026-10-17-product-notes']);
    expect(vm.masterBranch()).toBe('main');
    expect(vm.contexts()['customer-portal']).toEqual({ kind: 'stale', commits: 14 });
    expect(vm.pluginMissing()).toBe(false);
  });

  it('opens the workspace with the newest last_opened when several exist', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcWorkspaces').mockResolvedValue([
      { id: 'old', name: 'old', folder: '/old', last_opened: 5, layout: 'workspace' },
      { id: 'new', name: 'new', folder: '/new', last_opened: 50, layout: 'workspace' },
    ]);
    vi.spyOn(transport, 'sdlcCurrentWorkspace').mockResolvedValue('new');
    await vm.init();
    expect(vm.current()?.id).toBe('new');
  });

  it('opens the workspace the backend names as current, even on a tie a TS sort would break the other way', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcWorkspaces').mockResolvedValue([
      { id: 'first', name: 'first', folder: '/first', last_opened: 0, layout: 'workspace' },
      { id: 'last', name: 'last', folder: '/last', last_opened: 0, layout: 'workspace' },
    ]);
    const ask = vi.spyOn(transport, 'sdlcCurrentWorkspace').mockResolvedValue('last');
    await vm.init();
    expect(ask).toHaveBeenCalled();
    expect(vm.current()?.id).toBe('last');
  });

  it('removing the current workspace moves to what the backend answers', async () => {
    const { vm, transport, removeWorkspace } = setup();
    const list: WorkspaceEntry[] = [
      { id: 'a', name: 'a', folder: '/a', last_opened: 0, layout: 'workspace' },
      { id: 'b', name: 'b', folder: '/b', last_opened: 0, layout: 'workspace' },
      { id: 'c', name: 'c', folder: '/c', last_opened: 0, layout: 'workspace' },
    ];
    vi.spyOn(transport, 'sdlcWorkspaces').mockResolvedValue(list);
    vi.spyOn(transport, 'sdlcCurrentWorkspace').mockResolvedValue('a');
    await vm.init();
    expect(vm.current()?.id).toBe('a');
    removeWorkspace.mockResolvedValue({ workspaces: [list[1], list[2]], current: 'c' });
    await vm.removeWorkspace('a');
    expect(removeWorkspace).toHaveBeenCalledWith('a');
    expect(vm.workspaces().map((w) => w.id)).toEqual(['b', 'c']);
    expect(vm.current()?.id).toBe('c');
  });

  it('is blocked, with every workspace action withheld, when the catalog has no hoshin plugin', async () => {
    const { vm } = setup({ catalogHasPlugin: false });
    await vm.init();
    expect(vm.pluginMissing()).toBe(true);
    expect(vm.state()).toBe('plugin-missing');
    expect(vm.canWork()).toBe(false);
  });

  it('asks for a first workspace when there are none', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcWorkspaces').mockResolvedValue([]);
    vi.spyOn(transport, 'catalog').mockResolvedValue([...seedCatalog, { kind: 'plugin', name: 'hoshin', description: '', source: 'user', path: '', provides: [], mcp_servers: [] }]);
    await vm.init();
    expect(vm.state()).toBe('no-workspaces');
    expect(vm.canWork()).toBe(false);
  });

  it('reports a workspace folder that cannot be read, and flags it in the switcher', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcScan').mockRejectedValue('no such folder');
    await vm.init();
    expect(vm.state()).toBe('folder-missing');
    expect(vm.scanError()).toContain('no such folder');
    expect(vm.missing()).toEqual(['acme-commerce']);
  });

  it('reports a workspace without a master repo', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcScan').mockResolvedValue(scanOf({ master: { kind: 'none' }, marker: null }));
    await vm.init();
    expect(vm.state()).toBe('master-gone');
  });

  it('lists every master when more than one repo holds the marker', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcScan').mockResolvedValue(scanOf({ master: { kind: 'many', repos: ['a-intent', 'b-intent'] } }));
    await vm.init();
    expect(vm.state()).toBe('many-masters');
    expect(vm.masters()).toEqual(['a-intent', 'b-intent']);
  });

  it('reports a master whose marker is not committed as not set up', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcScan').mockResolvedValue(scanOf({ master: { kind: 'one', repo: 'commerce-docs', committed: false } }));
    await vm.init();
    expect(vm.state()).toBe('not-set-up');
  });

  it('shows the last run time per change from the run links', async () => {
    const { vm, transport } = setup();
    await transport.sdlcLinkRun({ workspace_id: 'acme-commerce', system: 'commerce', change: '2026-10-12-product-photo-upload', stage: 'spec', run_id: 'r', started_at: 1792281600 });
    await vm.init();
    expect(vm.lastRuns()['commerce/2026-10-12-product-photo-upload']).toBe(1792281600);
  });
});

describe('SdlcHomeViewModel add workspace', () => {
  it('opens the dialog first, scans the picked folder with the chosen layout, and saves it on confirm', async () => {
    const { vm, transport, runAgent, addWorkspace } = setup();
    const pick = vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    const scan = vi.spyOn(transport, 'sdlcScan');
    await vm.init();
    scan.mockClear();

    await vm.addWorkspace();
    expect(vm.addOpen()).toBe(true);
    expect(vm.addLayout()).toBe('workspace');
    expect(vm.addFolder()).toBeNull();
    expect(pick).not.toHaveBeenCalled();

    await vm.pickAddFolder();
    expect(scan).toHaveBeenCalledWith(NEW_FOLDER, 'workspace');
    expect(runAgent).not.toHaveBeenCalled();
    expect(vm.candidate()?.folder).toBe(NEW_FOLDER);
    expect(addWorkspace).not.toHaveBeenCalled();

    await vm.confirmAddWorkspace();
    expect(addWorkspace).toHaveBeenCalledWith('new-ws', NEW_FOLDER, 'workspace');
    expect(vm.workspaces().find((w) => w.folder === NEW_FOLDER)).toMatchObject({ name: 'new-ws', layout: 'workspace' });
    expect(vm.workspaces().find((w) => w.folder === NEW_FOLDER)).not.toHaveProperty('base_branch');
    expect(vm.current()?.folder).toBe(NEW_FOLDER);
    expect(vm.addOpen()).toBe(false);
    expect(vm.candidate()).toBeNull();
    expect(runAgent).not.toHaveBeenCalled();
  });

  it('re-scans immediately when switching layout in the dialog and saves the chosen layout', async () => {
    const { vm, transport, addWorkspace } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(MOCK_SINGLE_FOLDER);
    const scan = vi.spyOn(transport, 'sdlcScan');
    await vm.init();
    scan.mockClear();

    await vm.addWorkspace();
    await vm.pickAddFolder();
    expect(scan).toHaveBeenLastCalledWith(MOCK_SINGLE_FOLDER, 'workspace');
    expect(vm.candidate()?.scan.add_offer.kind).toBe('blocked');

    await vm.setAddLayout('single-repo');
    expect(vm.addLayout()).toBe('single-repo');
    expect(scan).toHaveBeenLastCalledWith(MOCK_SINGLE_FOLDER, 'single-repo');
    expect(vm.candidate()?.scan.layout).toBe('single-repo');
    expect(vm.candidate()?.scan.add_offer.kind).toBe('add');

    await vm.confirmAddWorkspace();
    expect(addWorkspace).toHaveBeenCalledWith('kata', MOCK_SINGLE_FOLDER, 'single-repo');
    expect(vm.workspaces().find((w) => w.folder === MOCK_SINGLE_FOLDER)).toMatchObject({ layout: 'single-repo' });
  });

  it('allows selecting Single repo before browsing for a folder', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(MOCK_SINGLE_FOLDER);
    const scan = vi.spyOn(transport, 'sdlcScan');
    await vm.init();
    scan.mockClear();

    await vm.addWorkspace();
    await vm.setAddLayout('single-repo');
    expect(scan).not.toHaveBeenCalled();
    await vm.pickAddFolder();
    expect(scan).toHaveBeenCalledWith(MOCK_SINGLE_FOLDER, 'single-repo');
    expect(vm.candidate()?.scan.layout).toBe('single-repo');
    expect(vm.candidate()?.scan.add_offer.kind).toBe('add');
  });

  it('ignores a stale folder picker result if the dialog was closed while browsing', async () => {
    const { vm, transport } = setup();
    let resolvePick!: (v: string | null) => void;
    vi.spyOn(transport, 'pickDirectory').mockImplementation(() => new Promise((r) => { resolvePick = r; }));
    const scan = vi.spyOn(transport, 'sdlcScan');
    await vm.init();
    scan.mockClear();

    await vm.addWorkspace();
    const pending = vm.pickAddFolder();
    vm.cancelAddWorkspace();
    resolvePick(NEW_FOLDER);
    await pending;

    expect(scan).not.toHaveBeenCalled();
    expect(vm.addOpen()).toBe(false);
    expect(vm.candidate()).toBeNull();
  });

  it('does not auto-start setup on scan; Run setup starts one sdlc-setup run, then reopens the dialog with the rescanned workspace', async () => {
    const { vm, transport, runAgent } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    const scan = vi.spyOn(transport, 'sdlcScan');
    scan.mockResolvedValueOnce(scanOf({ master: { kind: 'none' }, marker: null }));
    await vm.addWorkspace();
    await vm.pickAddFolder();
    expect(runAgent).not.toHaveBeenCalled();
    expect(vm.addOpen()).toBe(true);
    expect(vm.candidate()?.scan.add_offer.kind).toBe('setup');

    await vm.setupAddWorkspace();
    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(specOf(runAgent).name).toBe('sdlc-setup');
    expect(runAgent.mock.calls[0][0]).toBe('Running setup');
    expect(vm.addOpen()).toBe(true);
    expect(vm.candidate()?.folder).toBe(NEW_FOLDER);
  });

  it('opens the leftover dialog and adds nothing when setup is cancelled', async () => {
    const { vm, transport, runAgent, addWorkspace } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    vi.spyOn(transport, 'sdlcLeftovers').mockResolvedValue({ new_commits: [], discardable: ['.hoshin.json'], touched_dirty: [], created: [], product_repos_changed: [], product_repos_unchecked: [] });
    runAgent.mockResolvedValue('warning');
    await vm.init();
    vi.spyOn(transport, 'sdlcScan').mockResolvedValueOnce(
      scanOf({ master: { kind: 'one', repo: 'commerce-docs', committed: false }, marker: null }),
    );
    await vm.addWorkspace();
    await vm.pickAddFolder();
    await vm.setupAddWorkspace();
    expect(vm.leftovers()?.[0].data.discardable).toEqual(['.hoshin.json']);
    expect(vm.addOpen()).toBe(false);
    expect(vm.candidate()).toBeNull();
    expect(addWorkspace).not.toHaveBeenCalled();
  });

  it('reports leftovers in the master a cancelled first setup created, against its pre-run snapshot', async () => {
    const { vm, transport, runAgent } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    runAgent.mockResolvedValue('warning');
    await vm.init();
    const snap = vi.spyOn(transport, 'sdlcSnapshot');
    const left = vi.spyOn(transport, 'sdlcLeftovers').mockResolvedValue({
      new_commits: [], discardable: ['.hoshin.json'], touched_dirty: [], created: [], product_repos_changed: [], product_repos_unchecked: [],
    });
    vi.spyOn(transport, 'sdlcScan')
      .mockResolvedValueOnce(scanOf({ master: { kind: 'none' }, master_folder: null, marker: null }))
      .mockResolvedValueOnce(scanOf({ master: { kind: 'one', repo: 'commerce-docs', committed: false }, marker: null }));
    await vm.addWorkspace();
    await vm.pickAddFolder();
    await vm.setupAddWorkspace();
    expect(snap.mock.calls.map((c) => c[0])).toEqual([
      { kind: 'workspace', master: `${NEW_FOLDER}/commerce-docs` },
      { kind: 'workspace', master: `${NEW_FOLDER}/customer-portal` },
    ]);
    expect(left).toHaveBeenCalledWith({ kind: 'workspace', master: `${NEW_FOLDER}/commerce-docs` }, expect.anything());
    expect(vm.leftovers()?.[0].data.discardable).toEqual(['.hoshin.json']);
    expect(vm.candidate()).toBeNull();
  });

  it('reports a scan failure inside the dialog instead of throwing', async () => {
    const { vm, transport, addWorkspace } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    vi.spyOn(transport, 'sdlcScan').mockRejectedValueOnce('permission denied');
    await vm.addWorkspace();
    await vm.pickAddFolder();
    expect(vm.addOpen()).toBe(true);
    expect(vm.addScanError()).toBe('permission denied');
    expect(vm.candidate()).toBeNull();
    expect(addWorkspace).not.toHaveBeenCalled();
  });

  it('reports a failed context read after setup instead of rejecting', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    vi.spyOn(transport, 'sdlcScan').mockResolvedValueOnce(scanOf({ master: { kind: 'none' }, marker: null }));
    vi.spyOn(transport, 'sdlcContextHealth').mockRejectedValue('git exploded');
    await vm.addWorkspace();
    await vm.pickAddFolder();
    await expect(vm.setupAddWorkspace()).resolves.toBeUndefined();
    expect(toastText()).toContain('git exploded');
    expect(vm.candidate()).toBeNull();
  });

  it('explains a folder with no repos instead of running anything', async () => {
    const { vm, transport, runAgent } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    vi.spyOn(transport, 'sdlcScan').mockResolvedValueOnce(scanOf({ repos: [], no_repositories: true, master: { kind: 'none' }, marker: null }));
    await vm.addWorkspace();
    await vm.pickAddFolder();
    expect(runAgent).not.toHaveBeenCalled();
    expect(vm.candidate()?.scan.repos).toEqual([]);
  });

  it('does not run setup for an uncommitted single-repo repository, and shows the dialog', async () => {
    const { vm, transport, runAgent } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    const scan = scanOf({ layout: 'single-repo', repos: [], no_repositories: false, setup_offered: false, master: { kind: 'one', repo: 'kata', committed: false }, master_folder: NEW_FOLDER, marker: { version: 1, systems: { kata: { repos: [] } } } });
    vi.spyOn(transport, 'sdlcScan').mockResolvedValueOnce(scan);
    await vm.addWorkspace();
    await vm.setAddLayout('single-repo');
    await vm.pickAddFolder();
    expect(runAgent).not.toHaveBeenCalled();
    expect(vm.candidate()?.scan).toEqual(scan);
  });

  it('lists the markers instead of running setup when two repos hold one', async () => {
    const { vm, transport, runAgent } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    vi.spyOn(transport, 'sdlcScan').mockResolvedValueOnce(scanOf({ master: { kind: 'many', repos: ['a', 'b'] } }));
    await vm.addWorkspace();
    await vm.pickAddFolder();
    expect(runAgent).not.toHaveBeenCalled();
    expect(vm.candidate()?.scan.master).toEqual({ kind: 'many', repos: ['a', 'b'] });
  });

  it('keeps the dialog open when the folder picker is dismissed', async () => {
    const { vm, transport } = setup();
    const scan = vi.spyOn(transport, 'sdlcScan');
    await vm.init();
    scan.mockClear();
    await vm.addWorkspace();
    await vm.pickAddFolder();
    expect(scan).not.toHaveBeenCalled();
    expect(vm.addOpen()).toBe(true);
    expect(vm.candidate()).toBeNull();
  });

  it('selects the existing entry instead of adding a folder that is already listed', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(MOCK_WORKSPACE_FOLDER);
    const scan = vi.spyOn(transport, 'sdlcScan');
    await vm.init();
    scan.mockClear();
    await vm.addWorkspace();
    await vm.pickAddFolder();
    expect(vm.addOpen()).toBe(false);
    expect(toastText()).toContain('already in the list');
  });

  it('treats a listed folder as already listed despite slashes, a trailing separator and case', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcWorkspaces').mockResolvedValue([
      { id: 'acme-commerce', name: 'acme-commerce', folder: 'D:\\Work\\acme-commerce\\', last_opened: 1, layout: 'workspace' },
    ]);
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue('d:/work/acme-commerce');
    await vm.init();
    await vm.addWorkspace();
    await vm.pickAddFolder();
    expect(vm.addOpen()).toBe(false);
    expect(toastText()).toContain('already in the list');
  });

  it('drops the candidate and closes the dialog on cancel', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    await vm.addWorkspace();
    await vm.pickAddFolder();
    vm.cancelAddWorkspace();
    expect(vm.addOpen()).toBe(false);
    expect(vm.addFolder()).toBeNull();
    expect(vm.candidate()).toBeNull();
  });
});

describe('SdlcHomeViewModel runs', () => {
  it('runContext starts a run named for the repo system and refreshes afterwards', async () => {
    const { vm, runAgent, transport } = setup();
    await vm.init();
    const health = vi.spyOn(transport, 'sdlcContextHealth');
    await vm.runContext('customer-portal');
    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(specOf(runAgent).name).toBe('sdlc-commerce-context');
    expect(specOf(runAgent).task).toContain('customer-portal');
    expect(health).toHaveBeenCalled();
  });

  it('openContext goes to the context screen of the repo, under its system', async () => {
    const { vm, navigate } = setup();
    await vm.init();
    await vm.openContext('customer-portal');
    expect(navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', 'context', 'customer-portal']);
  });

  it('a context run handed over by the context screen starts once the workspace is read, after the address drops it', async () => {
    const { vm, runAgent, navigate } = setup();
    await vm.init(null, 'customer-portal');
    expect(navigate).toHaveBeenCalledWith(['/sdlc'], { replaceUrl: true });
    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(specOf(runAgent).name).toBe('sdlc-commerce-context');
    expect(specOf(runAgent).task).toContain('customer-portal');
  });

  it('setup and a context run open the preview first; cancel starts nothing', async () => {
    const { vm, runAgent, preview, transport } = setup({ preview: 'real' });
    await vm.init();
    const link = vi.spyOn(transport, 'sdlcLinkRun');
    for (const start of [() => vm.addSystem(), () => vm.runContext('customer-portal')]) {
      const run = start();
      await previewReady(preview);
      expect(runAgent).not.toHaveBeenCalled();
      preview.cancel();
      await run;
      expect(runAgent).not.toHaveBeenCalled();
    }
    expect(link).not.toHaveBeenCalled();
    expect(TestBed.inject(LockStore).active()).toBeNull();

    const confirmed = vm.runContext('customer-portal');
    await previewReady(preview);
    preview.start();
    await confirmed;
    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(specOf(runAgent).name).toBe('sdlc-commerce-context');
  });

  it('first-time setup of a new folder opens the preview first; cancel starts nothing and restores the dialog', async () => {
    const { vm, transport, runAgent, preview } = setup({ preview: 'real' });
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    vi.spyOn(transport, 'sdlcScan').mockResolvedValueOnce(scanOf({ master: { kind: 'none' }, marker: null }));
    await vm.addWorkspace();
    await vm.pickAddFolder();
    const added = vm.setupAddWorkspace();
    await previewReady(preview);
    expect(runAgent).not.toHaveBeenCalled();
    preview.cancel();
    await added;
    expect(runAgent).not.toHaveBeenCalled();
    expect(vm.addOpen()).toBe(true);
    expect(vm.addFolder()).toBe(NEW_FOLDER);
    expect(vm.addLayout()).toBe('workspace');
    expect(vm.candidate()?.folder).toBe(NEW_FOLDER);
  });

  it('a new change previews in the AI-SDLC mode before any branch is made', async () => {
    const { vm, preview, transport } = setup({ preview: 'real' });
    const open = vi.spyOn(preview, 'open');
    const start = vi.spyOn(transport, 'sdlcStartChange');
    await vm.init();
    const run = vm.newChange('commerce', 'flag prices', 'full');
    await previewReady(preview);
    expect(open.mock.calls[0][0]).toMatchObject({ mode: 'sdlc' });
    expect(start).not.toHaveBeenCalled();
    preview.cancel();
    await run;
    expect(start).not.toHaveBeenCalled();
  });

  it('addSystem reruns setup in the workspace', async () => {
    const { vm, runAgent } = setup();
    await vm.init();
    await vm.addSystem();
    expect(specOf(runAgent).name).toBe('sdlc-setup');
    expect(specOf(runAgent).workdir).toBe(MOCK_WORKSPACE_FOLDER);
  });

  it('asks to switch to the base branch first, and only then runs', async () => {
    const { vm, transport, runAgent } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcBranches').mockResolvedValue({ current: 'change/2026-10-12-x', others: [], default_base: 'main', switchable: true, base_refusal: null });
    const checkout = vi.spyOn(transport, 'sdlcCheckout');
    const done = vm.runContext('customer-portal');
    await flush();
    expect(vm.switchPrompt()).toBe(`Switch ${MOCK_MASTER} to main first?`);
    expect(runAgent).not.toHaveBeenCalled();
    vm.answerSwitch(true);
    await done;
    expect(checkout).toHaveBeenCalledWith(`${MOCK_WORKSPACE_FOLDER}/${MOCK_MASTER}`, 'main');
    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(vm.switchPrompt()).toBeNull();
  });

  it('switches to the base the backend resolves, not a stored one', async () => {
    const { vm, transport } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcBranches').mockResolvedValue({ current: 'change/2026-10-12-x', others: [], default_base: 'develop', switchable: true, base_refusal: null });
    const done = vm.runContext('customer-portal');
    await flush();
    expect(vm.switchPrompt()).toBe(`Switch ${MOCK_MASTER} to develop first?`);
    vm.answerSwitch(false);
    await done;
  });

  it('runs nothing when the switch is declined', async () => {
    const { vm, transport, runAgent } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcBranches').mockResolvedValue({ current: 'change/2026-10-12-x', others: [], default_base: 'main', switchable: true, base_refusal: null });
    const checkout = vi.spyOn(transport, 'sdlcCheckout');
    const done = vm.runContext('customer-portal');
    await flush();
    vm.answerSwitch(false);
    await done;
    expect(checkout).not.toHaveBeenCalled();
    expect(runAgent).not.toHaveBeenCalled();
  });

  it('shows git message and runs nothing when the switch is refused', async () => {
    const { vm, transport, runAgent } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcBranches').mockResolvedValue({ current: 'change/2026-10-12-x', others: [], default_base: 'main', switchable: true, base_refusal: null });
    vi.spyOn(transport, 'sdlcCheckout').mockRejectedValue('the master repo has uncommitted changes: a.md');
    const done = vm.runContext('customer-portal');
    await flush();
    vm.answerSwitch(true);
    await done;
    expect(toastText()).toContain('uncommitted changes: a.md');
    expect(runAgent).not.toHaveBeenCalled();
  });

  it('aborts with an error and runs nothing when the branch cannot be read', async () => {
    const { vm, transport, runAgent } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcBranches').mockRejectedValue('not a git repository');
    await vm.runContext('customer-portal');
    expect(toastText()).toContain('not a git repository');
    expect(runAgent).not.toHaveBeenCalled();
  });

  it('aborts context with an error when the master repo is not on a branch', async () => {
    const { vm, transport, runAgent } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcBranches').mockResolvedValue({ current: null, others: [], default_base: 'main', switchable: true, base_refusal: null });
    await vm.runContext('customer-portal');
    expect(toastText()).toContain(`${MOCK_MASTER} is not on a branch`);
    expect(runAgent).not.toHaveBeenCalled();
  });

  it('aborts setup with an error when the master repo is not on a branch', async () => {
    const { vm, transport, runAgent } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcBranches').mockResolvedValue({ current: null, others: [], default_base: 'main', switchable: true, base_refusal: null });
    await vm.addSystem();
    expect(toastText()).toContain('is not on a branch');
    expect(runAgent).not.toHaveBeenCalled();
  });

  it('refuses a second task while one holds the lock', async () => {
    const { vm, lock, runAgent } = setup();
    await vm.init();
    const hold = lock.runSteps('Busy', [{ label: 'x', run: () => new Promise<null>(() => undefined) }]);
    void hold;
    await flush();
    await vm.runContext('customer-portal');
    expect(runAgent).not.toHaveBeenCalled();
    expect(toastText()).toContain('already running');
  });

  it('newChange delegates to the runner with the workspace, master, system and track', async () => {
    const { vm, runner } = setup();
    await vm.init();
    const spy = vi.spyOn(runner, 'newChange').mockResolvedValue({ kind: 'opened', change: '2026-10-18-new-change', branch: 'change/2026-10-18-new-change' });
    await vm.newChange('commerce', 'flag prices', 'decide');
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ workspace: expect.objectContaining({ id: 'acme-commerce' }), master: `${MOCK_WORKSPACE_FOLDER}/${MOCK_MASTER}` }),
      'commerce',
      'flag prices',
      'decide',
      expect.any(Function),
    );
    expect(vm.newChangeOpen()).toBe(false);
  });

  describe('a triage that created no change', () => {
    const none = { kind: 'none', idea: 'flag prices', runId: 'sdlc-commerce-triage-1' } as const;

    it('shows the notice, and describing again reopens the dialog on the idea and the decide track', async () => {
      const { vm, runner } = setup();
      await vm.init();
      vi.spyOn(runner, 'newChange').mockResolvedValue(none);
      await vm.newChange('commerce', 'flag prices', 'decide');
      expect(vm.triageNotice()).toEqual({ idea: 'flag prices', runId: 'sdlc-commerce-triage-1' });
      vm.describeAgain();
      expect(vm.newChangeOpen()).toBe(true);
      expect(vm.newChangeIdea()).toBe('flag prices');
      expect(vm.newChangeTrack()).toBe('decide');
    });

    it('opens the run in the library', async () => {
      const { vm, runner, navigate } = setup();
      await vm.init();
      vi.spyOn(runner, 'newChange').mockResolvedValue(none);
      await vm.newChange('commerce', 'flag prices', 'decide');
      await vm.openRun();
      expect(navigate).toHaveBeenCalledWith(['/library'], { queryParams: { run: 'sdlc-commerce-triage-1' } });
    });

    it('shows no notice when the full pipeline made no change', async () => {
      const { vm, runner } = setup();
      await vm.init();
      vi.spyOn(runner, 'newChange').mockResolvedValue(none);
      await vm.newChange('commerce', 'flag prices', 'full');
      expect(vm.triageNotice()).toBeNull();
    });

    it('clears on the next new change', async () => {
      const { vm, runner } = setup();
      await vm.init();
      const spy = vi.spyOn(runner, 'newChange').mockResolvedValue(none);
      await vm.newChange('commerce', 'flag prices', 'decide');
      spy.mockResolvedValue({ kind: 'opened', change: '2026-10-18-new-change', branch: 'change/2026-10-18-new-change' });
      await vm.newChange('commerce', 'another', 'decide');
      expect(vm.triageNotice()).toBeNull();
    });

    it('clears on a workspace switch', async () => {
      const { vm, runner } = setup();
      await vm.init();
      vi.spyOn(runner, 'newChange').mockResolvedValue(none);
      await vm.newChange('commerce', 'flag prices', 'decide');
      await vm.selectWorkspace(vm.workspaces()[0].id);
      expect(vm.triageNotice()).toBeNull();
    });

    it('a fresh new change starts empty on the decide track', async () => {
      const { vm, runner } = setup();
      await vm.init();
      vi.spyOn(runner, 'newChange').mockResolvedValue(none);
      await vm.newChange('commerce', 'flag prices', 'decide');
      vm.describeAgain();
      vm.closeNewChange();
      vm.openNewChange();
      expect(vm.newChangeIdea()).toBe('');
    });
  });

  it('offers the light track only when the plugin is ready', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcPluginReadiness').mockResolvedValue({ kind: 'blocked', reason: 'pluginTooOld', message: 'The AI-SDLC mode needs hoshin 1.1.0 or later; this machine has 0.9.0.' });
    await vm.init();
    expect(vm.lightTrack()).toBe(false);
    vi.spyOn(transport, 'sdlcPluginReadiness').mockResolvedValue({ kind: 'ready', plugin: { dir: '/p', version: '1.0.0', layouts: [1] }, gh: 'present' });
    await vm.selectWorkspace(vm.workspaces()[0].id);
    expect(vm.lightTrack()).toBe(true);
  });

  it('shows leftovers from the runner and discards through it', async () => {
    const { vm, runner, transport } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcLeftovers').mockResolvedValue({ new_commits: [], discardable: ['a.md'], touched_dirty: [], created: [], product_repos_changed: [], product_repos_unchecked: [] });
    const discard = vi.spyOn(transport, 'sdlcDiscard');
    vi.spyOn(TestBed.inject(LockStore), 'runAgent').mockResolvedValue('error');
    await vm.runContext('customer-portal');
    expect(vm.leftovers()?.[0].data.discardable).toEqual(['a.md']);
    await vm.discardLeftovers([{ repo: vm.leftovers()![0].repo, paths: ['a.md'] }]);
    expect(discard).toHaveBeenCalled();
    expect(vm.leftovers()).toBeNull();
    expect(runner.leftovers()).toBeNull();
  });
});

describe('SdlcHomeViewModel navigation', () => {
  it('openChange navigates to the change page', async () => {
    const { vm, navigate } = setup();
    await vm.init();
    await vm.openChange('commerce', '2026-10-12-product-photo-upload');
    expect(navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', '2026-10-12-product-photo-upload']);
  });

  it('openOtherBranch checks the branch out, then opens the change found there', async () => {
    const { vm, transport, navigate } = setup();
    await vm.init();
    const checkout = vi.spyOn(transport, 'sdlcCheckout');
    // After the checkout the change exists on the branch just checked out, so the plugin's answer lists it.
    vi.spyOn(transport, 'sdlcState').mockResolvedValue(oneSystem({ ...systemViewOf(0), changes: [viewOf('2026-10-17-product-notes', 'Intent · awaiting acceptance', READY)] }));
    await vm.openOtherBranch('2026-10-17-product-notes');
    expect(checkout).toHaveBeenCalledWith(`${MOCK_WORKSPACE_FOLDER}/${MOCK_MASTER}`, 'change/2026-10-17-product-notes');
    expect(navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', '2026-10-17-product-notes']);
  });

  it('checks out the branch the list read, which a record may name other than change/<change>', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcBranches').mockResolvedValue({
      current: 'main',
      default_base: 'main', switchable: true, base_refusal: null,
      others: [
        { branch: 'feat/PROJ-123-password-reset', change: '2026-11-02-password-reset' },
        { branch: 'change/2026-10-17-product-notes', change: '2026-10-17-product-notes' },
      ],
    });
    await vm.init();
    expect(vm.otherBranches()).toEqual(['2026-11-02-password-reset', '2026-10-17-product-notes']);
    const checkout = vi.spyOn(transport, 'sdlcCheckout');
    await vm.openOtherBranch('2026-11-02-password-reset');
    expect(checkout).toHaveBeenCalledWith(`${MOCK_WORKSPACE_FOLDER}/${MOCK_MASTER}`, 'feat/PROJ-123-password-reset');
  });

  it('openOtherBranch is refused while a change works in the master checkout, and the toast names that change (F5)', async () => {
    const { vm, transport, navigate } = setup();
    await vm.init();
    // A change started before copies existed: its spec run works in the master checkout itself.
    await transport.sdlcRunChange({ workspace: MOCK_WORKSPACE_FOLDER, system: 'commerce', change: '2026-10-12-product-photo-upload' }, 'spec', documentForm(seedSpec()));
    await vm.openOtherBranch('2026-10-17-product-notes');
    expect(toastText()).toContain('The change 2026-10-12-product-photo-upload has a run working in');
    expect(navigate).not.toHaveBeenCalled();
    // The branch the run works on is still checked out.
    expect((await transport.sdlcBranches(`${MOCK_WORKSPACE_FOLDER}/${MOCK_MASTER}`)).current).not.toBe('change/2026-10-17-product-notes');
  });

  it('openOtherBranch shows git message on a dirty refusal and stays put', async () => {
    const { vm, transport, navigate } = setup();
    await vm.init();
    vi.spyOn(transport, 'sdlcCheckout').mockRejectedValue('the master repo has uncommitted changes: notes.md');
    await vm.openOtherBranch('2026-10-17-product-notes');
    expect(toastText()).toContain('the master repo has uncommitted changes: notes.md');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('switchMode goes back to the workbench', async () => {
    const { vm, navigate } = setup();
    await vm.init();
    await vm.switchMode();
    expect(navigate).toHaveBeenCalledWith(['/']);
  });
});

describe('SdlcHomeViewModel workspaces and settings', () => {
  it('selecting a workspace asks the backend and never writes last_opened', async () => {
    const { vm, transport, openWorkspace } = setup();
    await vm.init();
    const first = vm.workspaces()[0];
    const second = { id: 'second', name: 'second', folder: '/second', last_opened: 1, layout: 'workspace' as const };
    vm.workspaces.set([first, second]);
    const appVersions = vi.spyOn(transport, 'appVersions');
    openWorkspace.mockResolvedValue({ workspaces: [first, { ...second, last_opened: 99 }], current: 'second' });
    await vm.selectWorkspace('second');
    expect(openWorkspace).toHaveBeenCalledWith('second');
    expect(vm.current()?.id).toBe('second');
    expect(vm.workspaces().find((w) => w.id === 'second')!.last_opened).toBe(99);
    expect(appVersions).toHaveBeenCalledTimes(1);
  });

  it('a failed open keeps the shown workspace', async () => {
    const { vm, transport, openWorkspace } = setup();
    await vm.init();
    const before = vm.workspaces();
    vm.workspaces.set([...before, { id: 'second', name: 'second', folder: '/second', last_opened: 1, layout: 'workspace' }]);
    const shown = vm.workspaces();
    const appVersions = vi.spyOn(transport, 'appVersions');
    openWorkspace.mockRejectedValue(new Error('disk full'));
    await vm.selectWorkspace('second');
    expect(vm.current()?.id).toBe(before[0].id);
    expect(vm.workspaces()).toBe(shown);
    expect(toastText()).toContain('Could not save the workspace list: disk full');
    expect(appVersions).not.toHaveBeenCalled();
  });

  it('a failed removal keeps the shown workspace', async () => {
    const { vm, transport, removeWorkspace } = setup();
    await vm.init();
    const shown = vm.workspaces();
    const current = vm.current()!.id;
    const appVersions = vi.spyOn(transport, 'appVersions');
    removeWorkspace.mockRejectedValue(new Error('disk full'));
    await vm.removeWorkspace(current);
    expect(vm.current()?.id).toBe(current);
    expect(vm.workspaces()).toBe(shown);
    expect(toastText()).toContain('Could not save the workspace list: disk full');
    expect(appVersions).not.toHaveBeenCalled();
  });

  it("adding a workspace takes the backend's id and current", async () => {
    const { vm, transport, addWorkspace } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    const first = vm.workspaces()[0];
    const added = { id: 'backend-chose-this', name: 'new-ws', folder: NEW_FOLDER, last_opened: 77, layout: 'workspace' as const };
    addWorkspace.mockResolvedValue({ workspaces: [first, added], current: added.id });
    await vm.addWorkspace();
    await vm.pickAddFolder();
    await vm.confirmAddWorkspace();
    expect(addWorkspace).toHaveBeenCalledWith('new-ws', NEW_FOLDER, 'workspace');
    expect(vm.workspaces()).toEqual([first, added]);
    expect(vm.current()?.id).toBe('backend-chose-this');
  });

  it('selectWorkspace asks for the versions again after the backend opened it, and the line shows the new answer', async () => {
    const { vm, transport, openWorkspace } = setup();
    await vm.init();
    const versions = TestBed.inject(VersionsStore);
    const answer = await transport.appVersions();
    const appVersions = vi.spyOn(transport, 'appVersions').mockResolvedValue({ ...answer, copy: 'second workspace' });
    const second = { id: 'second', name: 'second', folder: '/second', last_opened: 1, layout: 'workspace' as const };
    vm.workspaces.set([...vm.workspaces(), second]);
    openWorkspace.mockResolvedValue({ workspaces: [...vm.workspaces()], current: 'second' });
    await vm.selectWorkspace('second');
    expect(appVersions).toHaveBeenCalledTimes(1);
    expect(appVersions.mock.invocationCallOrder[0]).toBeGreaterThan(openWorkspace.mock.invocationCallOrder.at(-1)!);
    expect(versions.versions()?.copy).toBe('second workspace');
  });

  it('adding a workspace asks for the versions again after the backend added it', async () => {
    const { vm, transport, addWorkspace } = setup();
    vi.spyOn(transport, 'pickDirectory').mockResolvedValue(NEW_FOLDER);
    await vm.init();
    const appVersions = vi.spyOn(transport, 'appVersions');
    await vm.addWorkspace();
    await vm.pickAddFolder();
    await vm.confirmAddWorkspace();
    expect(appVersions).toHaveBeenCalledTimes(1);
    expect(appVersions.mock.invocationCallOrder[0]).toBeGreaterThan(addWorkspace.mock.invocationCallOrder.at(-1)!);
  });

  it('removing the current workspace asks for the versions again; removing another does not', async () => {
    const { vm, transport } = setup();
    await vm.init();
    const second = (await transport.sdlcAddWorkspace('second', '/second')).workspaces.find((w) => w.id === 'second')!;
    await transport.sdlcOpenWorkspace('acme-commerce');
    vm.workspaces.set([...vm.workspaces(), second]);
    const appVersions = vi.spyOn(transport, 'appVersions');
    await vm.removeWorkspace('second');
    expect(appVersions).not.toHaveBeenCalled();
    await vm.removeWorkspace(vm.current()!.id);
    expect(appVersions).toHaveBeenCalledTimes(1);
  });

  it('removing asks first, forgets only the list entry, and moves to the next workspace', async () => {
    const { vm, removeWorkspace } = setup();
    await vm.init();
    vm.askRemove();
    expect(vm.removePrompt()).toContain('acme-commerce');
    expect(removeWorkspace).not.toHaveBeenCalled();
    await vm.confirmRemove();
    expect(removeWorkspace).toHaveBeenCalledWith('acme-commerce');
    expect(vm.workspaces()).toEqual([]);
    expect(vm.current()).toBeNull();
    expect(vm.removePrompt()).toBeNull();
  });

  it('declining the removal keeps the workspace', async () => {
    const { vm, removeWorkspace } = setup();
    await vm.init();
    vm.askRemove();
    vm.cancelRemove();
    expect(vm.removePrompt()).toBeNull();
    expect(removeWorkspace).not.toHaveBeenCalled();
  });

  it('saving the settings dialog with prompt persists permission_mode prompt', async () => {
    const { vm, saveSettings, transport } = setup();
    await vm.init();
    vm.openSettings();
    await vm.saveSettings({ settings: { ...vm.settings()!, permission_mode: 'prompt' } });
    expect(saveSettings).toHaveBeenCalledWith(expect.objectContaining({ permission_mode: 'prompt' }));
    expect((await transport.sdlcSettings()).permission_mode).toBe('prompt');
    expect(vm.settingsOpen()).toBe(false);
  });

  it('never rewrites the workspaces when the settings are saved: the base branch is not stored', async () => {
    const { vm, openWorkspace, addWorkspace, removeWorkspace } = setup();
    await vm.init();
    await vm.saveSettings({ settings: vm.settings()! });
    for (const write of [openWorkspace, addWorkspace, removeWorkspace]) expect(write).not.toHaveBeenCalled();
    expect(vm.current()).not.toHaveProperty('base_branch', 'develop');
  });
});

describe('SdlcHomeViewModel plan notice (F20)', () => {
  const noticeOf = (vm: SdlcHomeViewModel) => vm.listNotice();
  /** The plugin's answer, with the first change's plan unreadable and the plugin's own reason, if it gave one. */
  const withUnreadablePlan = (transport: MockTransport, reason: string | null = null) => {
    const answer = systemViewOf(2, READY);
    answer.changes[0].offer = { ...answer.changes[0].offer, stage: 'plan-unreadable', label: { step: 'plan', text: 'Plan · could not be read', tone: 'warning' } };
    answer.problems = reason === null ? [] : [reason];
    vi.spyOn(transport, 'sdlcState').mockResolvedValue(oneSystem(answer));
  };

  it('says to install the plugin on the change list when a plan could not be read and the plugin is missing', async () => {
    const { vm, transport } = setup();
    withUnreadablePlan(transport);
    vi.spyOn(transport, 'sdlcPluginReadiness').mockResolvedValue({ kind: 'blocked', reason: 'pluginMissing', message: 'Install the hoshin plugin' });
    await vm.init();
    expect(noticeOf(vm)?.text).toBe('Install the hoshin plugin to read this document');
    expect(noticeOf(vm)?.tone).toBe('warning');
  });

  it('says to update the plugin when it is too old', async () => {
    const { vm, transport } = setup();
    withUnreadablePlan(transport);
    vi.spyOn(transport, 'sdlcPluginReadiness').mockResolvedValue({ kind: 'blocked', reason: 'pluginTooOld', message: 'The AI-SDLC mode needs hoshin 1.1.0 or later; this machine has 0.6.0.' });
    await vm.init();
    expect(noticeOf(vm)?.text).toBe('The AI-SDLC mode needs hoshin 1.1.0 or later; this machine has 0.6.0.');
  });

  it('says a plan could not be read when the plugin is usable but gave no reason', async () => {
    const { vm, transport } = setup();
    withUnreadablePlan(transport);
    await vm.init();
    expect(noticeOf(vm)?.text).toContain('could not be read');
  });

  it("shows the plugin's own reason on the change list instead of blaming Node.js (F26)", async () => {
    const { vm, transport } = setup();
    withUnreadablePlan(transport, 'layout 3 is newer than this program reads');
    await vm.init();
    expect(noticeOf(vm)?.text).toContain('layout 3 is newer than this program reads');
    expect(noticeOf(vm)?.text).not.toContain('Node.js 20');
  });

  it('shows no notice when every plan was read', async () => {
    const { vm } = setup();
    await vm.init();
    expect(noticeOf(vm)).toBeNull();
  });
});

describe('SdlcHomeViewModel workspace instructions', () => {
  const lightReady: Readiness = { kind: 'ready', plugin: { dir: '/p', version: '1.0.0', layouts: [1] }, gh: 'present' };

  it('reads the instructions state only when the plugin supports the light track', async () => {
    const { vm, transport } = setup();
    const read = vi.spyOn(transport, 'sdlcInstructions');
    vi.spyOn(transport, 'sdlcPluginReadiness').mockResolvedValue({ kind: 'blocked', reason: 'pluginTooOld', message: 'The AI-SDLC mode needs hoshin 1.1.0 or later; this machine has 0.9.0.' });
    await vm.init();
    expect(read).not.toHaveBeenCalled();
    expect(vm.instructions()).toBeNull();
    vi.spyOn(transport, 'sdlcPluginReadiness').mockResolvedValue(lightReady);
    await vm.selectWorkspace(vm.workspaces()[0].id);
    expect(read).toHaveBeenCalledTimes(1);
    expect(vm.instructions()).toBe('out-of-date');
  });

  it('refreshes through one setup task after the base-branch check, and reads current afterwards', async () => {
    const { vm, transport, runAgent } = setup();
    vi.spyOn(transport, 'sdlcPluginReadiness').mockResolvedValue(lightReady);
    const mock = transport as unknown as { sdlc: { finishSetup(withInstructions: boolean): void } };
    runAgent.mockImplementation(async (_title: string, spec: RunSpec) => {
      mock.sdlc.finishSetup(spec.task.includes('--instructions'));
      return 'success';
    });
    const branches = vi.spyOn(transport, 'sdlcBranches');
    await vm.init();
    branches.mockClear();
    await vm.refreshInstructions();
    expect(branches).toHaveBeenCalled();
    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(specOf(runAgent).name).toBe('sdlc-setup');
    expect(specOf(runAgent).task).toBe('Use the hoshin setup skill with --instructions.');
    expect(vm.instructions()).toBe('current');
  });

  it('refuses while another task runs', async () => {
    const { vm, transport, lock, runAgent } = setup();
    vi.spyOn(transport, 'sdlcPluginReadiness').mockResolvedValue(lightReady);
    await vm.init();
    void lock.runSteps('Busy', [{ label: 'x', run: () => new Promise<null>(() => undefined) }]);
    await flush();
    await vm.refreshInstructions();
    expect(runAgent).not.toHaveBeenCalled();
    expect(toastText()).toContain('already running');
  });
});


/* --- R1.4: the changes list reads every change in one pass --- */

const gate = { candidate: false, stop: null, accept: [] };
const stateOf = (change: string): ChangeState => ({
  change,
  master: '/m',
  folder: `/m/intent/commerce/${change}`,
  inCopy: false,
  title: null,
  track: 'full',
  documents: {
    intent: { exists: true, inHead: true, headStatus: 'accepted', workingStatus: 'accepted', uncommitted: false, pin: null },
    spec: { exists: false, inHead: false, headStatus: null, workingStatus: null, uncommitted: false, pin: null },
    plan: { exists: false, inHead: false, headStatus: null, workingStatus: null, uncommitted: false, pin: null },
  },
  scenarios: null,
  tasks: null,
  buildLogs: {},
  review: { committed: 0, draft: 'none' },
  fix: null,
  apps: null,
  ready: { spec: gate, plan: gate, build: gate, review: gate, done: gate, reject: gate },
});
const viewOf = (change: string, text: string, readiness: Readiness): ChangeView => ({
  state: stateOf(change),
  offer: { stage: 'spec-ready', label: { step: 'spec', text, tone: 'muted' }, actions: [] },
  live: { runLive: false, buildStopped: false, buildLive: false, stoppedHere: false },
  readiness,
});
const READY: Readiness = { kind: 'ready', plugin: { dir: '/p', version: '1.0.0', layouts: [1, 2] }, gh: 'present' };
const BLOCKED: Readiness = { kind: 'blocked', reason: 'pluginTooOld', message: 'The AI-SDLC mode needs hoshin 1.1.0 or later; this machine has 0.9.0.' };
/** The plugin's answer for a system with `n` changes, each labeled by the plugin with words of its own. */
const systemViewOf = (n: number, readiness: Readiness = READY): SystemView => ({
  system: 'commerce',
  readiness,
  canStartChange: readiness.kind === 'ready',
  startChangeReason: readiness.kind === 'blocked' ? readiness.message : null,
  changes: Array.from({ length: n }, (_, i) => viewOf(`2026-10-${String(10 + i).padStart(2, '0')}-change-${i}`, `The plugin says ${i}`, readiness)),
  problems: [],
});

/** The backend's answer for a workspace of one system: the set may start a change exactly when that system may. */
const oneSystem = (v: SystemView): WorkspaceView => ({ systems: [v], canStartChange: v.canStartChange, startChangeReason: v.startChangeReason });

const second: WorkspaceEntry = { id: 'second', name: 'second', folder: '/second', last_opened: 1, layout: 'workspace' as const };

describe('SdlcHomeViewModel changes list', () => {
  it('names show at once and every stage fills in from one state read (R1.4)', async () => {
    const { vm, transport } = setup();
    const answer = systemViewOf(20);
    const read = vi.spyOn(transport, 'sdlcState').mockResolvedValue(oneSystem(answer));
    // The slow reads never finish: the names must be on screen without them.
    const health = vi.spyOn(transport, 'sdlcContextHealth').mockImplementation(() => new Promise(() => undefined));
    void vm.init();
    await vi.waitFor(() => expect(vm.rows().length).toBe(20));
    expect(health).toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
    expect(vm.rows().map((r) => r.change)).toEqual(answer.changes.map((c) => c.state.change));
    expect(vm.rows().map((r) => r.offer?.label.text)).toEqual(answer.changes.map((c) => c.offer.label.text));
  });

  it('a blocked readiness offers no new change (R10.1)', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcState').mockResolvedValue(oneSystem(systemViewOf(2, BLOCKED)));
    await vm.init();
    await vi.waitFor(() => expect(vm.rows().length).toBe(2));
    expect(vm.canStartChange()).toBe(false);
    expect(vm.startChangeReason()).toBe(BLOCKED.message);
    vm.openNewChange();
    expect(vm.newChangeOpen()).toBe(false);
    expect(toastText()).toContain('1.1.0');
  });

  it('reads every system in one call and shows whether a change may start as the backend decided for the set (F11)', async () => {
    const { vm, transport } = setup();
    // Each system says it may, yet the backend refuses for the set: the page follows the backend, it merges nothing itself.
    const read = vi.spyOn(transport, 'sdlcState').mockResolvedValue({ systems: [systemViewOf(1), { ...systemViewOf(1), system: 'other' }], canStartChange: false, startChangeReason: 'other: refused' });
    await vm.init();
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][1]).toEqual(['commerce']);
    expect(vm.canStartChange()).toBe(false);
    expect(vm.startChangeReason()).toBe('other: refused');
  });

  it('a ready readiness offers a new change (R10.1)', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'sdlcState').mockResolvedValue(oneSystem(systemViewOf(1)));
    await vm.init();
    expect(vm.canStartChange()).toBe(true);
    expect(vm.startChangeReason()).toBeNull();
    vm.openNewChange();
    expect(vm.newChangeOpen()).toBe(true);
  });

  it('reads the context health and the instructions after the change list (R1.1)', async () => {
    const { vm, transport } = setup();
    const state = vi.spyOn(transport, 'sdlcState');
    const health = vi.spyOn(transport, 'sdlcContextHealth');
    const instructions = vi.spyOn(transport, 'sdlcInstructions');
    await vm.init();
    expect(health).toHaveBeenCalled();
    expect(instructions).toHaveBeenCalled();
    expect(state.mock.invocationCallOrder[0]).toBeLessThan(health.mock.invocationCallOrder[0]);
    expect(state.mock.invocationCallOrder[0]).toBeLessThan(instructions.mock.invocationCallOrder[0]);
  });

  it('opens a change and starts a new change while the slow reads are still going (R1.2)', async () => {
    const { vm, transport, navigate, runner } = setup();
    vi.spyOn(transport, 'sdlcContextHealth').mockImplementation(() => new Promise(() => undefined));
    const start = vi.spyOn(runner, 'newChange').mockResolvedValue({ kind: 'opened', change: '2026-10-30-new', branch: 'change/2026-10-30-new' });
    void vm.init();
    await vi.waitFor(() => expect(vm.rows().length).toBeGreaterThan(0));
    expect(vm.state()).toBe('ready');
    await vm.openChange('commerce', '2026-10-12-product-photo-upload');
    expect(navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', '2026-10-12-product-photo-upload']);
    // The reload after the run waits for the slow reads, so the call is not awaited.
    void vm.newChange('commerce', 'flag prices', 'full');
    // The page listens for the step's reports before it starts, so none is lost: the start follows the listener.
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  });

  it('reads only the current workspace; the switcher has no counts (R3.1)', async () => {
    const { vm, transport } = setup();
    const three: WorkspaceEntry[] = [
      { id: 'a', name: 'a', folder: '/a', last_opened: 30, layout: 'workspace' },
      { id: 'b', name: 'b', folder: '/b', last_opened: 20, layout: 'workspace' },
      { id: 'c', name: 'c', folder: '/c', last_opened: 10, layout: 'workspace' },
    ];
    vi.spyOn(transport, 'sdlcWorkspaces').mockResolvedValue(three);
    vi.spyOn(transport, 'sdlcCurrentWorkspace').mockResolvedValue('a');
    const missing = vi.spyOn(transport, 'sdlcMissingFolders').mockResolvedValue(['/c']);
    const scan = vi.spyOn(transport, 'sdlcScan');
    const state = vi.spyOn(transport, 'sdlcState');
    await vm.init();
    expect(scan.mock.calls.map((c) => c[0])).toEqual(['/a']);
    expect(state.mock.calls.every((c) => c[0] === '/a')).toBe(true);
    expect(missing).toHaveBeenCalledWith(['/a', '/b', '/c']);
    expect(vm.missing()).toEqual(['c']);
    expect('counts' in vm).toBe(false);
  });

  it('picking a workspace reads the state for it (R3.2)', async () => {
    const { vm, transport } = setup();
    const state = vi.spyOn(transport, 'sdlcState');
    await vm.init();
    vm.workspaces.set((await transport.sdlcAddWorkspace(second.name, second.folder)).workspaces);
    await vm.selectWorkspace('second');
    expect(state.mock.calls.at(-1)![0]).toBe('/second');
  });

  describe('progress while the plugin is asked', () => {
    afterEach(() => vi.useRealTimers());

    it('a slow state read shows a progress line naming the step', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      const { vm, transport } = setup();
      const state = vi.spyOn(transport, 'sdlcState');
      const line = TestBed.inject(ProgressStore).view('home');
      await vm.init();
      expect(line()).toBeNull();
      let answer: (v: WorkspaceView) => void = () => undefined;
      state.mockImplementation(() => new Promise<WorkspaceView>((ok) => (answer = ok)));
      vm.windowFocused();
      vi.advanceTimersByTime(300);
      expect(line()).toBeNull();
      vi.advanceTimersByTime(200);
      expect(line()?.label).toBe('Reading changes');
      expect(PROGRESS_STEPS['reading-stages'].lines).toContain(line()!.line);
      // The focus asks the list first, so the state read starts a moment later.
      await vi.waitFor(() => expect(state).toHaveBeenCalledTimes(2));
      answer(oneSystem(systemViewOf(1)));
      await vi.waitFor(() => expect(line()).toBeNull());
    });
  });

  describe('reads the state again on each trigger (R5.1)', () => {
    const C = '2026-10-12-product-photo-upload';
    const relabeled = (text: string): WorkspaceView => {
      const answer = systemViewOf(0);
      answer.changes = [viewOf(C, text, READY)];
      return oneSystem(answer);
    };
    const labelOf = (vm: SdlcHomeViewModel) => vm.rows().find((r) => r.change === C)?.label?.text;

    it('the window regaining focus asks the plugin again and the row follows its new answer', async () => {
      const { vm, transport } = setup();
      const state = vi.spyOn(transport, 'sdlcState').mockResolvedValue(relabeled('Plan · ready to start'));
      await vm.init();
      expect(labelOf(vm)).toBe('Plan · ready to start');
      state.mockResolvedValue(relabeled('Plan · superseded'));
      vm.windowFocused();
      await vi.waitFor(() => expect(labelOf(vm)).toBe('Plan · superseded'));
      expect(state).toHaveBeenCalledTimes(2);
    });

    it('a document run that ends reads the state again', async () => {
      const { vm, transport, runner } = setup();
      const state = vi.spyOn(transport, 'sdlcState');
      vi.spyOn(runner, 'newChange').mockResolvedValue({ kind: 'opened', change: C, branch: `change/${C}` });
      await vm.init();
      const reads = state.mock.calls.length;
      await vm.newChange('commerce', 'idea', 'full');
      expect(state.mock.calls.length).toBe(reads + 1);
    });

    it('does nothing while a task holds the page', async () => {
      const { vm, transport, lock } = setup();
      const state = vi.spyOn(transport, 'sdlcState');
      await vm.init();
      void lock.runSteps('Busy', [{ label: 'x', run: () => new Promise<null>(() => undefined) }]);
      await flush();
      const reads = state.mock.calls.length;
      vm.windowFocused();
      expect(state.mock.calls.length).toBe(reads);
    });

    it('an older read that answers after a newer one is ignored', async () => {
      const { vm, transport } = setup();
      const state = vi.spyOn(transport, 'sdlcState').mockResolvedValue(relabeled('Plan · ready to start'));
      await vm.init();
      let release: (v: WorkspaceView) => void = () => undefined;
      state.mockImplementationOnce(() => new Promise<WorkspaceView>((ok) => (release = ok)));
      vm.windowFocused();
      state.mockResolvedValueOnce(relabeled('Plan · superseded'));
      vm.windowFocused();
      await vi.waitFor(() => expect(labelOf(vm)).toBe('Plan · superseded'));
      release(relabeled('Spec · ready to start'));
      await flush();
      expect(labelOf(vm)).toBe('Plan · superseded');
    });

    it('a state read that fails says so and keeps the rows it had', async () => {
      const { vm, transport } = setup();
      const state = vi.spyOn(transport, 'sdlcState');
      await vm.init();
      const before = vm.rows().length;
      state.mockRejectedValue('the program did not run');
      vm.windowFocused();
      await vi.waitFor(() => expect(toastText()).toContain('the program did not run'));
      expect(vm.rows().length).toBe(before);
    });
  });
});

describe('SdlcHomeViewModel naming at the start of a change', () => {
  const ALL = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'];

  async function opened(naming?: NamingState) {
    const ctx = setup();
    if (naming) vi.spyOn(ctx.transport, 'sdlcNaming').mockResolvedValue(naming);
    await ctx.vm.init();
    ctx.vm.openNewChange();
    await vi.waitFor(() => expect(ctx.vm.newChangeNaming()).not.toBeNull());
    return ctx;
  }

  it('the picker offers the eleven types with the route default first (R4.1)', async () => {
    const { vm } = await opened();
    // The dialog opens on the triage route.
    expect(vm.workTypes()).toHaveLength(11);
    expect(vm.workTypes()[0]).toBe('fix');
    expect(vm.workType()).toBe('fix');
    expect([...vm.workTypes()].sort()).toEqual([...ALL].sort());
    vm.pickTrack('full');
    expect(vm.workTypes()[0]).toBe('feat');
    expect(vm.workType()).toBe('feat');
    expect(vm.workTypes()).toHaveLength(11);
  });

  it('keeps a type the engineer picked when the route stays the same (R4.1)', async () => {
    const { vm } = await opened();
    vm.pickWorkType('docs');
    expect(vm.workType()).toBe('docs');
  });

  it('offers the system commit scope as the default, else the system name (R4.1)', async () => {
    const { vm, transport } = await opened();
    expect(vm.scope()).toBe('commerce');
    const scan = await transport.sdlcScan(MOCK_WORKSPACE_FOLDER);
    vi.spyOn(transport, 'sdlcScan').mockResolvedValue({ ...scan, marker: { version: 1, systems: { commerce: { repos: ['customer-portal'], commitScope: 'shop' } } } });
    vm.closeNewChange();
    await vm.selectWorkspace(vm.workspaces()[0].id);
    vm.openNewChange();
    await vi.waitFor(() => expect(vm.scope()).toBe('shop'));
  });

  it('a refusal names the base branch the backend resolves, not a stored one', async () => {
    const { vm, transport } = await opened({ kind: 'error', reason: 'unusable', message: 'no {slug}' });
    vi.spyOn(transport, 'sdlcBranches').mockResolvedValue({ current: 'main', others: [], default_base: 'develop', switchable: true, base_refusal: null });
    await vm.selectWorkspace(vm.workspaces()[0].id);
    vm.openNewChange();
    await vi.waitFor(() => expect(vm.namingError()).toContain('committed to develop;'));
  });

  it('shows no type or scope picker without a naming setting (R2.1)', async () => {
    const { vm, runner } = await opened({ kind: 'none' });
    expect(vm.workTypes()).toEqual([]);
    expect(vm.namingError()).toBeNull();
    expect(vm.namingReady()).toBe(true);
    const spy = vi.spyOn(runner, 'newChange').mockResolvedValue({ kind: 'stopped' });
    await vm.newChange('commerce', 'flag prices', 'full');
    expect(spy).toHaveBeenCalledWith(expect.anything(), 'commerce', 'flag prices', 'full', expect.any(Function));
  });

  it.each([
    ['pluginMissing', 'the hoshin plugin is not installed'],
    ['pluginTooOld', 'the system naming setting needs hoshin plugin 0.14.0 or later'],
    ['unusable', 'the naming setting cannot be used: "ticket" is not a known part of a name'],
    ['unreadable', 'the naming setting cannot be read: .hoshin.json is not committed at the base branch'],
    ['name', 'not a usable branch name: -D'],
  ] as const)('starting a change in a system with a broken setting is refused: %s (R3.2)', async (reason, text) => {
    const { vm, transport } = await opened({ kind: 'error', reason, message: text });
    const start = vi.spyOn(transport, 'sdlcStartChange');
    expect(vm.namingReady()).toBe(false);
    expect(vm.namingError()).toContain(text);
    expect(vm.namingError()).toContain('fix');
    expect(vm.workTypes()).toEqual([]);
    await vm.newChange('commerce', 'flag prices', 'full');
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses a scope with a space and disables start until it is fixed (R5.2)', async () => {
    const { vm } = await opened();
    vm.setScope('PROJ 123');
    await vi.waitFor(() => expect(vm.scopeProblems()).toEqual(['a scope cannot contain a space']));
    expect(vm.namingReady()).toBe(false);
    vm.setScope('PROJ-123');
    await vi.waitFor(() => expect(vm.scopeProblems()).toEqual([]));
    expect(vm.namingReady()).toBe(true);
  });

  it('does not start with an empty scope (R4.1)', async () => {
    const { vm } = await opened();
    vm.setScope('');
    expect(vm.namingReady()).toBe(false);
  });

  it('hands the picked type and scope to the runner (R4.2)', async () => {
    const { vm, runner, transport } = await opened();
    const start = vi.spyOn(transport, 'sdlcStartChange');
    const spy = vi.spyOn(runner, 'newChange').mockResolvedValue({ kind: 'stopped' });
    vm.pickTrack('full');
    vm.pickWorkType('refactor');
    vm.setScope('PROJ-123');
    await vi.waitFor(() => expect(vm.namingReady()).toBe(true));
    await vm.newChange('commerce', 'flag prices', 'full');
    expect(spy).toHaveBeenCalledWith(expect.anything(), 'commerce', 'flag prices', 'full', expect.any(Function), { workType: 'refactor', scope: 'PROJ-123' });
    expect(start).not.toHaveBeenCalled();
  });
});

describe('SdlcHomeViewModel a refused start (R2.2)', () => {
  async function opened() {
    const ctx = setup();
    await ctx.vm.init();
    ctx.vm.openNewChange();
    await vi.waitFor(() => expect(ctx.vm.newChangeNaming()).not.toBeNull());
    ctx.vm.pickTrack('full');
    ctx.vm.pickWorkType('refactor');
    ctx.vm.setScope('PROJ-123');
    await vi.waitFor(() => expect(ctx.vm.namingReady()).toBe(true));
    return ctx;
  }

  it.each([
    ['taken', 'feat/x is taken in master by the branch feat/x'],
    ['invalid', 'feat/x: a branch name cannot contain a space'],
  ])('a %s branch name: the dialog opens again on the same description with the reason and asks for another name', async (_row, problem) => {
    const { vm, runner } = await opened();
    vi.spyOn(runner, 'newChange').mockResolvedValue({ kind: 'retry', ask: 'branch', problems: [problem] });
    await vm.newChange('commerce', 'flag prices', 'full');
    expect(vm.newChangeOpen()).toBe(true);
    expect(vm.newChangeIdea()).toBe('flag prices');
    expect(vm.newChangeTrack()).toBe('full');
    expect(vm.newChangeSystem()).toBe('commerce');
    expect(vm.branchProblems()).toEqual([problem]);
    // What the engineer picked is still picked.
    expect(vm.workType()).toBe('refactor');
    expect(vm.scope()).toBe('PROJ-123');
  });

  it('starts again with the branch name the engineer gave, and asks for no branch once it works', async () => {
    const { vm, runner } = await opened();
    const spy = vi.spyOn(runner, 'newChange').mockResolvedValueOnce({ kind: 'retry', ask: 'branch', problems: ['taken'] }).mockResolvedValue({ kind: 'stopped' });
    await vm.newChange('commerce', 'flag prices', 'full');
    await vm.newChange('commerce', 'flag prices', 'full', 'feat/y');
    expect(spy.mock.calls[1][6]).toBe('feat/y');
    expect(spy.mock.calls[1][5]).toEqual({ workType: 'refactor', scope: 'PROJ-123' });
    expect(vm.newChangeOpen()).toBe(false);
    expect(vm.branchProblems()).toEqual([]);
  });

  it('a scope the plugin refuses: the dialog opens again with the reason on the scope and Start off until it is changed', async () => {
    const { vm, runner } = await opened();
    vi.spyOn(runner, 'newChange').mockResolvedValue({ kind: 'retry', ask: 'scope', problems: ['the scope: a scope cannot contain a space'] });
    await vm.newChange('commerce', 'flag prices', 'full');
    expect(vm.newChangeOpen()).toBe(true);
    expect(vm.scopeProblems()).toEqual(['the scope: a scope cannot contain a space']);
    expect(vm.namingReady()).toBe(false);
    expect(vm.branchProblems()).toEqual([]);
  });

  it('a start that went through leaves the dialog closed', async () => {
    const { vm, runner } = await opened();
    vi.spyOn(runner, 'newChange').mockResolvedValue({ kind: 'opened', change: '2026-10-18-x', branch: 'change/2026-10-18-x' });
    await vm.newChange('commerce', 'flag prices', 'full');
    expect(vm.newChangeOpen()).toBe(false);
  });
});

describe('SdlcHomeViewModel old per-machine checks', () => {
  const demoAt = (demo: string | null) => history.replaceState({}, '', demo ? `/?demo=${demo}` : '/');
  afterEach(() => demoAt(null));

  it('shows the old checks file with its text the first time the system is opened, and converts or commits nothing (R6.1)', async () => {
    demoAt('old-checks');
    const { vm, transport, saveSettings, runAgent } = setup();
    const seen = vi.spyOn(transport, 'sdlcOldChecksSeen');
    await vm.init();
    await flush();
    const [shown] = vm.oldChecks();
    expect(vm.oldChecks().length).toBe(1);
    expect(shown.system).toBe('commerce');
    expect(shown.path).toMatch(/workbench.checks.commerce\.toml$/);
    expect(shown.text).toContain('command');
    // Told once: the backend is asked to remember it, and nothing else is written or run.
    expect(seen).toHaveBeenCalledWith(['commerce']);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(runAgent).not.toHaveBeenCalled();
  });

  it('does not show it again once the engineer has been told, in this session or the next (R6.2)', async () => {
    demoAt('old-checks');
    const { vm, transport } = setup();
    await vm.init();
    await flush();
    expect(vm.oldChecks().length).toBe(1);
    vm.dismissOldChecks('commerce');
    expect(vm.oldChecks()).toEqual([]);
    // Opening the system again: the backend has it as told.
    expect(await transport.sdlcOldChecks('D:/Work/acme-commerce', ['commerce'])).toEqual([]);
    await vm.init();
    await flush();
    expect(vm.oldChecks()).toEqual([]);
  });

  it('shows nothing when there is no old checks file', async () => {
    const { vm, transport } = setup();
    const seen = vi.spyOn(transport, 'sdlcOldChecksSeen');
    await vm.init();
    await flush();
    expect(vm.oldChecks()).toEqual([]);
    expect(seen).not.toHaveBeenCalled();
  });
});

describe("SdlcHomeViewModel: Close waits on the settling of the run on show, tracked per run (F32)", () => {
  const LIVE = ['running', 'awaiting'];
  /** Hold the engine's exit of the next run that waits on it, so its after-run work stays going. */
  const holdExit = (transport: MockTransport) => {
    let exit!: (v: boolean) => void;
    const wait = vi.spyOn(transport, 'sdlcWaitRunExit').mockImplementationOnce(() => new Promise<boolean>((r) => (exit = r)));
    return { wait, release: () => exit(true) };
  };
  /** A new change's intent run, started from the home and cancelled: a change run, which the home never shows, held in its after-run work. */
  const intentSettling = async (transport: MockTransport, runner: SdlcRunner) => {
    const workspace = (await transport.sdlcWorkspaces())[0];
    const held = holdExit(transport);
    void runner.newChange({ workspace, master: MOCK_MASTER }, 'commerce', 'flag prices', 'full');
    const key = changeRunKey({ workspace: workspace.folder, system: 'commerce', change: await transport.sdlcChangeName('flag prices') });
    const runs = TestBed.inject(ChangeRunStore);
    await vi.waitFor(() => expect(runs.session(key)?.runId).toBeTruthy());
    runs.cancel(key);
    await vi.waitFor(() => expect(held.wait).toHaveBeenCalled());
  };
  /** A run of no change that takes the screen, cancelled; it has no master, so it leaves nothing to decide. */
  const lockRun = async (transport: MockTransport, runner: SdlcRunner, settling: boolean) => {
    const lock = TestBed.inject(LockStore);
    void runner.run('Context', { ...seedSpec(), name: 'sdlc-context' }, { workspaceId: 'w', target: null, link: null });
    await vi.waitFor(() => expect(LIVE).toContain(TestBed.inject(RunStore).state()));
    const held = settling ? holdExit(transport) : null;
    lock.cancel();
    await vi.waitFor(() => expect(lock.active()).toMatchObject({ kind: 'run', finished: expect.anything() }));
    if (held) await vi.waitFor(() => expect(held.wait).toHaveBeenCalled());
    else await flush();
  };

  const cases: { name: string; shown: 'lock' | 'none'; settling: boolean; other: boolean; blocked: boolean }[] = [
    { name: 'a lock run on show settling', shown: 'lock', settling: true, other: false, blocked: true },
    { name: "a lock run on show settled, a new change's intent run settling", shown: 'lock', settling: false, other: true, blocked: false },
    { name: "no run on show, a new change's intent run settling", shown: 'none', settling: false, other: true, blocked: false },
  ];

  for (const c of cases) {
    it(`${c.name}: Close ${c.blocked ? 'is' : 'is not'} blocked`, async () => {
      const { vm, transport, runAgent, runner } = setup();
      runAgent.mockRestore();
      // The intent run comes first: a new change cannot start while a run holds the screen.
      if (c.other) await intentSettling(transport, runner);
      if (c.shown === 'lock') await lockRun(transport, runner, c.settling);
      expect(vm.session() === null).toBe(c.shown === 'none');
      expect(vm.closeBlocked()).toBe(c.blocked);
    });
  }
});

const listedOf = (system: string, systems: string[], names: string[], finished: { change: string; finished: 'merged' | 'rejected' }[] = [], finishedCount = finished.length): HomeList => ({
  kind: 'listed',
  system,
  systems,
  open: names.map((change) => ({ change, title: `Title of ${change}` })),
  finished: finished.map((f) => ({ ...f, title: null })),
  finishedCount,
  canStartChange: true,
  startChangeReason: null,
});
const homeRowOf = (change: string, text: string, action: HomeAction = 'workflow'): HomeRow => ({
  view: viewOf(change, text, READY),
  reading: { label: { step: 'spec', text, tone: 'muted' }, action },
});
const openOf = (rows: HomeRow[], over: Partial<HomeOpen> = {}): HomeOpen => ({ rows, check: [], relist: false, problems: [], ...over });
const NAMES = ['2026-11-01-a', '2026-11-03-c', '2026-11-02-b'];

describe('SdlcHomeViewModel open changes', () => {
  it("home opens on the system the backend chose and shows that system's changes only", async () => {
    const { vm, transport } = setup({ home: 'listed' });
    vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('bob', ['bob', 'kata'], ['b1', 'b2']));
    const pick = vi.spyOn(transport, 'sdlcHomePick').mockResolvedValue(listedOf('kata', ['bob', 'kata'], ['k1']));
    vi.spyOn(transport, 'sdlcHomeOpen').mockImplementation(async (_f, system, shown) => openOf(shown.map((n) => homeRowOf(n, `${system} ${n}`))));
    await vm.init();
    expect(vm.shownSystem()).toBe('bob');
    expect(vm.systemChoice()).toEqual(['bob', 'kata']);
    expect(vm.rows().map((r) => `${r.system}/${r.change}`)).toEqual(['bob/b1', 'bob/b2']);
    await vm.showSystem('kata');
    expect(pick.mock.calls[0][0]).toBe(vm.current()!.id);
    expect(pick.mock.calls[0][1]).toBe('kata');
    expect(vm.shownSystem()).toBe('kata');
    expect(vm.rows().map((r) => `${r.system}/${r.change}`)).toEqual(['kata/k1']);
    expect(vm.rows()[0].label?.text).toBe('kata k1');
  });

  it('lists open changes by name and title before their stages arrive', async () => {
    const { vm, transport } = setup({ home: 'listed' });
    vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
    let release!: (a: HomeOpen) => void;
    vi.spyOn(transport, 'sdlcHomeOpen').mockReturnValue(new Promise<HomeOpen>((r) => (release = r)));
    void vm.init();
    await vi.waitFor(() => expect(vm.rows().length).toBe(3));
    expect(vm.rows().map((r) => [r.change, r.title, r.label])).toEqual(NAMES.map((n) => [n, `Title of ${n}`, null]));
    release(openOf([homeRowOf(NAMES[0], 'Spec A', 'open'), homeRowOf(NAMES[1], 'Spec C'), homeRowOf(NAMES[2], 'Spec B', 'remove-copy')]));
    await vi.waitFor(() => expect(vm.rows().map((r) => r.label?.text)).toEqual(['Spec A', 'Spec C', 'Spec B']));
    expect(vm.rows().map((r) => r.action)).toEqual(['open', 'workflow', 'remove-copy']);
  });

  it("keeps the workflow's order of open changes", async () => {
    const { vm, transport } = setup({ home: 'listed' });
    vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
    vi.spyOn(transport, 'sdlcHomeOpen').mockResolvedValue(openOf([homeRowOf(NAMES[2], 'B'), homeRowOf(NAMES[0], 'A'), homeRowOf(NAMES[1], 'C')]));
    await vm.init();
    expect(vm.rows().map((r) => r.change)).toEqual(NAMES);
    expect(vm.rows().map((r) => r.label?.text)).toEqual(['A', 'C', 'B']);
  });

  it('a refresh asks for the open changes only and keeps the rows', async () => {
    const { vm, transport } = setup({ home: 'listed' });
    const list = vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
    const all = (text: string) => NAMES.map((n) => homeRowOf(n, text));
    const open = vi.spyOn(transport, 'sdlcHomeOpen').mockResolvedValue(openOf(all('First')));
    const checked = vi.spyOn(transport, 'sdlcHomePullRequests').mockResolvedValue({ rows: [], problems: [] });
    const state = vi.spyOn(transport, 'sdlcState');
    await vm.init();
    list.mockClear();
    open.mockClear();
    state.mockClear();
    checked.mockClear();
    // The window comes back: only the open read, with `focus`.
    let release!: (a: HomeOpen) => void;
    open.mockReturnValueOnce(new Promise<HomeOpen>((r) => (release = r)));
    vm.windowFocused();
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open.mock.calls[0][3]).toBe('focus');
    expect(vm.rows().length).toBe(3);
    release(openOf(all('Second')));
    await vi.waitFor(() => expect(vm.rows().map((r) => r.label?.text)).toEqual(['Second', 'Second', 'Second']));
    expect(list).not.toHaveBeenCalled();
    expect(state).not.toHaveBeenCalled();
    expect(checked).not.toHaveBeenCalled();
    // An action ended: the scan again, then the open read with `action-ended` and the check it names.
    open.mockClear();
    let releaseOpen!: (a: HomeOpen) => void;
    open.mockReturnValueOnce(new Promise<HomeOpen>((r) => (releaseOpen = r)));
    let releaseChecked!: (a: HomeChecked) => void;
    checked.mockReturnValueOnce(new Promise<HomeChecked>((r) => (releaseChecked = r)));
    void vm.discardLeftovers([]);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open.mock.calls[0][3]).toBe('action-ended');
    expect(list).not.toHaveBeenCalled();
    expect(vm.rows().length).toBe(3);
    releaseOpen(openOf(all('Third'), { check: [NAMES[1]] }));
    await vi.waitFor(() => expect(checked).toHaveBeenCalledTimes(1));
    expect(checked.mock.calls[0][2]).toEqual([NAMES[1]]);
    expect(vm.rows().length).toBe(3);
    releaseChecked({ rows: [homeRowOf(NAMES[1], 'Merged', 'remove-copy')], problems: [] });
    await vi.waitFor(() => expect(vm.rows().map((r) => r.label?.text)).toEqual(['Third', 'Merged', 'Third']));
    expect(vm.rows()[1].action).toBe('remove-copy');
  });

  it('a failed merge check shows nothing and the row keeps its last reading (T13)', async () => {
    const { vm, transport } = setup({ home: 'listed' });
    vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
    const open = vi.spyOn(transport, 'sdlcHomeOpen').mockResolvedValueOnce(openOf(NAMES.map((n) => homeRowOf(n, 'Stage'))));
    const checked = vi.spyOn(transport, 'sdlcHomePullRequests').mockResolvedValue({ rows: [], problems: ['gh could not be asked about the merge'] });
    await vm.init();
    expect(vm.listNotice()).toBeNull();
    open.mockResolvedValueOnce(openOf(NAMES.map((n) => homeRowOf(n, 'Stage')), { check: [NAMES[1]] }));
    vm.windowFocused();
    await vi.waitFor(() => expect(checked).toHaveBeenCalledTimes(1));
    await flush();
    expect(vm.listNotice()).toBeNull();
    expect(vm.rows().map((r) => r.label?.text)).toEqual(['Stage', 'Stage', 'Stage']);
    expect(vm.rows().some((r) => r.failed)).toBe(false);
  });

  it('a change that finishes leaves the open changes and is counted', async () => {
    const { vm, transport } = setup({ home: 'listed' });
    const versions = '2026-11-03-versions';
    const names = ['2026-11-01-a', versions, '2026-11-02-b'];
    const list = vi
      .spyOn(transport, 'sdlcHomeList')
      .mockResolvedValueOnce(listedOf('commerce', ['commerce'], names, [], 0))
      .mockResolvedValueOnce(listedOf('commerce', ['commerce'], [names[0], names[2]], [{ change: versions, finished: 'merged' }], 1));
    const open = vi.spyOn(transport, 'sdlcHomeOpen').mockResolvedValueOnce(openOf(names.map((n) => homeRowOf(n, 'Stage'))));
    await vm.init();
    expect(vm.rows().length).toBe(3);
    expect(vm.finishedCount()).toBe(0);
    open.mockResolvedValueOnce(openOf([homeRowOf(names[0], 'Stage'), homeRowOf(names[2], 'Stage')], { relist: true }));
    vm.windowFocused();
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(vm.rows().map((r) => r.change)).toEqual([names[0], names[2]]));
    expect(vm.finishedCount()).toBe(1);
    expect(vm.finished()).toEqual([{ change: versions, title: null, finished: 'merged' }]);
    expect(vm.rows().every((r) => r.label?.text === 'Stage')).toBe(true);
  });
});

describe('SdlcHomeViewModel failed reads and an older plugin', () => {
  const failures = [
    'the hoshin program could not run: hoshin needs Node.js 22.18 or later',
    'the hoshin program could not run: it did not finish in 60 seconds',
    'the hoshin program refused: change not found',
  ];
  for (const failure of failures) {
    it(`a failed refresh keeps the rows and shows today's message: ${failure}`, async () => {
      const { vm, transport } = setup({ home: 'listed' });
      vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
      const open = vi.spyOn(transport, 'sdlcHomeOpen').mockResolvedValueOnce(openOf(NAMES.map((n) => homeRowOf(n, 'Stage'))));
      await vm.init();
      const before = vm.rows();
      expect(before.length).toBe(3);
      open.mockRejectedValueOnce(new Error(failure));
      vm.windowFocused();
      await vi.waitFor(() => expect(toastText()).toContain(`Could not read the changes: ${failure}`));
      expect(vm.rows()).toEqual(before);
      expect(vm.rows().some((r) => r.failed)).toBe(false);
    });
  }

  for (const failing of ['sdlcBranches', 'sdlcRunLinks'] as const) {
    it(`an action-ended refresh whose ${failing} fails keeps the list and the rows on screen (F5)`, async () => {
      const { vm, transport } = setup({ home: 'listed' });
      vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
      vi.spyOn(transport, 'sdlcHomeOpen').mockResolvedValue(openOf(NAMES.map((n) => homeRowOf(n, 'Stage'))));
      await vm.init();
      const before = vm.rows().map((r) => [r.change, r.title]);
      expect(before.length).toBe(3);
      vi.spyOn(transport, failing).mockRejectedValue(new Error('the read failed'));
      await vm.discardLeftovers([]);
      await flush();
      expect(toastText()).toContain('Could not read the workspace: the read failed');
      expect(vm.rows().map((r) => [r.change, r.title])).toEqual(before);
      expect(vm.shownSystem()).toBe('commerce');
    });
  }

  it('a failed first stage read marks each row unread', async () => {
    const { vm, transport } = setup({ home: 'listed' });
    vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
    vi.spyOn(transport, 'sdlcHomeOpen').mockRejectedValue(new Error('the hoshin program refused: nope'));
    await vm.init();
    expect(vm.rows().map((r) => r.change)).toEqual(NAMES);
    expect(vm.rows().every((r) => r.failed)).toBe(true);
    expect(toastText()).toContain('Could not read the changes: the hoshin program refused: nope');
  });

  it('an older plugin takes today\'s path', async () => {
    const { vm, transport } = setup();
    const state = vi.spyOn(transport, 'sdlcState');
    await vm.init();
    expect(state).toHaveBeenCalledTimes(1);
    expect(state.mock.calls[0][1].length).toBeGreaterThan(0);
    expect(vm.rows().length).toBe(7);
    expect(vm.systemChoice()).toEqual([]);
    expect(vm.finishedCount()).toBe(0);
  });

  it('an update to 1.3.0 is picked up on window focus', async () => {
    const { vm, transport } = setup();
    const list = vi.spyOn(transport, 'sdlcHomeList');
    const state = vi.spyOn(transport, 'sdlcState');
    await vm.init();
    expect(state).toHaveBeenCalledTimes(1);
    list.mockResolvedValue(listedOf('bob', ['bob', 'kata'], ['b1', 'b2']));
    vi.spyOn(transport, 'sdlcHomeOpen').mockImplementation(async (_f, _s, shown) => openOf(shown.map((n) => homeRowOf(n, `Stage ${n}`))));
    vm.windowFocused();
    await vi.waitFor(() => expect(vm.rows().map((r) => `${r.system}/${r.change}`)).toEqual(['bob/b1', 'bob/b2']));
    await vi.waitFor(() => expect(vm.rows().map((r) => r.label?.text)).toEqual(['Stage b1', 'Stage b2']));
    expect(vm.shownSystem()).toBe('bob');
    expect(state).toHaveBeenCalledTimes(1);
  });
});

describe('SdlcHomeViewModel removing a merged change\'s copy', () => {
  async function homeWith(actions: HomeAction[]) {
    const ctx = setup({ home: 'listed' });
    vi.spyOn(ctx.transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
    const open = vi.spyOn(ctx.transport, 'sdlcHomeOpen').mockResolvedValue(openOf(NAMES.map((n, i) => homeRowOf(n, 'Stage', actions[i]))));
    const checked = vi.spyOn(ctx.transport, 'sdlcHomePullRequests').mockResolvedValue({ rows: [], problems: [] });
    await ctx.vm.init();
    open.mockClear();
    open.mockResolvedValue(openOf(NAMES.map((n) => homeRowOf(n, 'Stage')), { check: [NAMES[0]] }));
    return { ...ctx, open, checked };
  }

  it("removing the copy from the home goes through the change page's removal", async () => {
    const { vm, transport, open, checked } = await homeWith(['remove-copy', 'workflow', 'workflow']);
    const remove = vi.spyOn(transport, 'sdlcRemoveCopy').mockResolvedValue({ outcome: 'removed', kept: [] });
    vm.askRemoveCopy(NAMES[0]);
    expect(vm.removeAsked()).toBe(NAMES[0]);
    await vm.confirmRemoveCopy();
    expect(remove).toHaveBeenCalledWith({ workspace: vm.current()!.folder, system: 'commerce', change: NAMES[0] });
    expect(vm.removeAsked()).toBeNull();
    expect(toastText()).toContain('The copy is removed. The change branch and its commits stay in the master repository.');
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][3]).toBe('action-ended');
    expect(checked).toHaveBeenCalledTimes(1);
    expect(checked.mock.calls[0][2]).toEqual([NAMES[0]]);
  });

  it('declining the removal closes the question and removes nothing', async () => {
    const { vm, transport } = await homeWith(['remove-copy', 'workflow', 'workflow']);
    const remove = vi.spyOn(transport, 'sdlcRemoveCopy');
    vm.askRemoveCopy(NAMES[0]);
    vm.declineRemoveCopy();
    expect(vm.removeAsked()).toBeNull();
    await vm.confirmRemoveCopy();
    expect(remove).not.toHaveBeenCalled();
  });

  it('the home only asks about a row that offers removal', async () => {
    const { vm } = await homeWith(['remove-copy', 'workflow', 'open']);
    vm.askRemoveCopy(NAMES[1]);
    expect(vm.removeAsked()).toBeNull();
    vm.askRemoveCopy(NAMES[2]);
    expect(vm.removeAsked()).toBeNull();
  });

  const outcomes: { name: string; answer: () => Promise<RemoveOutcome>; toast: string }[] = [
    { name: 'keep', answer: async () => ({ outcome: 'keep', uncommitted: ['a.txt', 'b.txt'] }), toast: 'The copy holds uncommitted files, so it is kept: a.txt, b.txt' },
    { name: 'refused', answer: async () => ({ outcome: 'refused', problems: ['branch not merged'] }), toast: 'The plugin did not remove the copy: branch not merged' },
    { name: 'couldNotRun', answer: async () => ({ outcome: 'couldNotRun', message: 'no node' }), toast: 'The copy was not removed: the plugin could not run: no node' },
    { name: 'a rejection', answer: async () => Promise.reject(new Error('boom')), toast: 'The copy was not removed: boom' },
  ];
  for (const o of outcomes) {
    it(`each removal outcome is shown: ${o.name}`, async () => {
      const { vm, transport, open } = await homeWith(['remove-copy', 'workflow', 'workflow']);
      vi.spyOn(transport, 'sdlcRemoveCopy').mockImplementation(o.answer);
      vm.askRemoveCopy(NAMES[0]);
      await vm.confirmRemoveCopy();
      expect(toastText()).toContain(o.toast);
      expect(open).toHaveBeenCalledTimes(1);
      expect(open.mock.calls[0][3]).toBe('action-ended');
    });
  }
});

describe('SdlcHomeViewModel single-repo repository', () => {
  const demoAt = (query: string | null) => history.replaceState({}, '', query ? `/?${query}` : '/');
  afterEach(() => demoAt(null));
  /** The address names the demo before the transport is made, the way the browser reaches it. */
  const opened = async (query = 'demo=single-repo', before: (made: ReturnType<typeof setup>) => void = () => undefined) => {
    demoAt(query);
    const made = setup({ home: 'listed' });
    before(made);
    await made.vm.init();
    await flush();
    return made;
  };

  it('a single-repo repository lists its system and its apps', async () => {
    let rows: ReturnType<typeof vi.spyOn> | undefined;
    const { vm } = await opened('demo=single-repo', ({ transport }) => {
      rows = vi.spyOn(transport, 'sdlcAppRows');
    });
    expect(vm.current()?.name).toBe('kata');
    expect(vm.state()).toBe('ready');
    expect(vm.systems()).toEqual(['kata']);
    expect(rows).toHaveBeenCalledWith('D:/kata', 'kata');
    expect(vm.apps()?.map((a) => a.name)).toEqual(['engine', 'workbench']);
    // One row per app and no master row: the table's repository rows stay empty.
    expect(vm.repoRows()).toEqual([]);
    expect(vm.instructions()).toBe('current');
  });

  it('the saved list marks a single-repo repository and not a workspace', async () => {
    const { vm } = await opened();
    expect(vm.workspaces().map((w) => [w.name, w.folder, w.layout])).toEqual([
      ['workspaces', 'D:/workspaces', 'workspace'],
      ['kata', 'D:/kata', 'single-repo'],
    ]);
  });

  it('no switch of the checkout is offered in a single-repo repository (R6.1)', async () => {
    let branches: ReturnType<typeof vi.spyOn> | undefined;
    let checkout: ReturnType<typeof vi.spyOn> | undefined;
    const { vm, runAgent } = await opened('demo=single-repo', ({ transport }) => {
      branches = vi.spyOn(transport, 'sdlcBranches');
      checkout = vi.spyOn(transport, 'sdlcCheckout');
    });
    expect(branches).toHaveBeenCalledWith('D:/kata');
    expect(vm.branches()?.switchable).toBe(false);
    expect(vm.otherBranches()).toEqual([]);
    await vm.openOtherBranch('2026-10-17-product-notes');
    expect(checkout).not.toHaveBeenCalled();
    // Off the base branch the context run is refused with the backend's text, and no switch is offered.
    const text = 'Your checkout is on change/2026-11-12-x. Kata never switches it; check out main yourself and run this again.';
    branches!.mockResolvedValue({ current: 'change/2026-11-12-x', others: [], default_base: 'main', switchable: false, base_refusal: text });
    await vm.runContext('workbench');
    expect(toastText()).toContain(text);
    expect(vm.switchPrompt()).toBeNull();
    expect(checkout).not.toHaveBeenCalled();
    expect(runAgent).not.toHaveBeenCalled();
  });
});

describe('SdlcHomeViewModel master folder', () => {
  const ELSEWHERE = 'E:/elsewhere/the-master';
  /** The scan names the master's folder; the view model never joins the master's name onto the workspace folder. */
  const withMasterFolder = (transport: MockTransport) => {
    const real = transport.sdlcScan.bind(transport);
    vi.spyOn(transport, 'sdlcScan').mockImplementation(async (folder) => ({ ...(await real(folder)), master_folder: ELSEWHERE }));
  };

  it('reads and switches the master at the folder the scan names', async () => {
    const { vm, transport } = setup({ home: 'listed' });
    withMasterFolder(transport);
    const branches = vi.spyOn(transport, 'sdlcBranches');
    await vm.init();
    await flush();
    expect(branches).toHaveBeenCalledWith(ELSEWHERE);
    expect(branches.mock.calls.every(([master]) => master === ELSEWHERE)).toBe(true);
  });
});

describe('New change and copy removal can be stopped', () => {
  const keyOf = (change: string, system = 'commerce'): ChangeKey => ({ workspace: { key: MOCK_WORKSPACE_FOLDER.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase(), name: 'ws' }, system, change });
  const progress = (label: string): StepProgress => ({ kind: 'repository', label, repo: null, check: null, phase: 'other' });

  /** The backend's step reports, pushed by hand, and Stop as a spy. */
  function steps(transport: MockTransport) {
    const listeners = new Set<(e: StepEvent) => void>();
    vi.spyOn(transport, 'onStep').mockImplementation(async (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    });
    const stop = vi.spyOn(transport, 'stopStep').mockResolvedValue(true);
    const push = (change: string, kind: StepKind, label: string, system = 'commerce') => listeners.forEach((cb) => cb({ change: keyOf(change, system), kind, progress: progress(label) }));
    return { stop, push };
  }

  it.each<[string, string[], string]>([
    ['with the workflow\'s answer', ['the plugin ran out of room'], 'Stopped. The start did not finish: the plugin ran out of room'],
    ['without an answer', [], 'Stopped. The start did not finish'],
  ])('starting a new change, stopped %s', async (_name, answer, message) => {
    const { vm, transport } = setup();
    const { stop, push } = steps(transport);
    let release!: (outcome: ChangeStart) => void;
    const start = vi.spyOn(transport, 'sdlcStartChange').mockReturnValue(new Promise<ChangeStart>((resolve) => (release = resolve)));
    await vm.init();
    const name = await transport.sdlcChangeName('flag prices');
    const running = vm.newChange('commerce', 'flag prices', 'full');
    await vi.waitFor(() => expect(start).toHaveBeenCalled());
    push(name, 'starting', 'Making the copy');
    expect(vm.step()).toEqual({ label: 'Making the copy', stop: 'Stop starting the change' });
    push('2026-01-01-other', 'starting', 'Not this change');
    expect(vm.step()?.label).toBe('Making the copy');
    push(name, 'starting', 'Not this system', 'other-system');
    expect(vm.step()?.label).toBe('Making the copy');
    await vm.stopStep();
    expect(stop).toHaveBeenCalledWith({ workspace: vm.current()!.folder, system: 'commerce', change: name });
    release({ outcome: 'stopped', answer });
    await running;
    expect(vm.step()).toBeNull();
    expect(vm.stepStopped()).toBe(message);
    expect(toastText()).toBe('');
  });

  // The real backend sends the step's first label as the step begins, which can be before the change's name
  // has come back from its own call: the page keeps the report and shows it once the name is known.
  it('New change shows the step and Stop from the first step event, even one that comes before the change name', async () => {
    const { vm, transport } = setup();
    const { stop, push } = steps(transport);
    let named!: (change: string) => void;
    // The first call is the page's own, for the step to match; the runner's later call answers at once.
    vi.spyOn(transport, 'sdlcChangeName').mockReturnValueOnce(new Promise<string>((resolve) => (named = resolve)));
    let release!: (outcome: ChangeStart) => void;
    const start = vi.spyOn(transport, 'sdlcStartChange').mockReturnValue(new Promise<ChangeStart>((resolve) => (release = resolve)));
    await vm.init();
    const running = vm.newChange('commerce', 'flag prices', 'full');
    await vi.waitFor(() => expect(start).toHaveBeenCalled());
    push('2026-01-01-flag-prices', 'starting', 'Starting the change');
    expect(vm.step()).toBeNull();
    named('2026-01-01-flag-prices');
    await vi.waitFor(() => expect(vm.step()).toEqual({ label: 'Starting the change', stop: 'Stop starting the change' }));
    await vm.stopStep();
    expect(stop).toHaveBeenCalled();
    release({ outcome: 'stopped', answer: [] });
    await running;
    expect(vm.step()).toBeNull();
  });

  it('a new start clears the stopped note', async () => {
    const { vm, transport } = setup();
    steps(transport);
    const start = vi.spyOn(transport, 'sdlcStartChange').mockResolvedValueOnce({ outcome: 'stopped', answer: [] });
    await vm.init();
    await vm.newChange('commerce', 'flag prices', 'full');
    expect(vm.stepStopped()).toBe('Stopped. The start did not finish');
    start.mockResolvedValueOnce({ outcome: 'refused', kind: 'branchTaken', problems: ['feat/x is taken'] });
    await vm.newChange('commerce', 'flag prices', 'full');
    expect(vm.stepStopped()).toBeNull();
  });

  it.each<[string, string[], string]>([
    ['naming what was kept', ['change/2026-10-12-product-photo-upload'], 'Stopped. The removal did not finish. Kept: change/2026-10-12-product-photo-upload'],
    ['with nothing kept', [], 'Stopped. The removal did not finish'],
  ])('removing a copy, stopped %s', async (_name, kept, message) => {
    const ctx = setup({ home: 'listed' });
    const { vm, transport } = ctx;
    vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
    vi.spyOn(transport, 'sdlcHomeOpen').mockResolvedValue(openOf(NAMES.map((n, i) => homeRowOf(n, 'Stage', i === 0 ? 'remove-copy' : 'workflow'))));
    vi.spyOn(transport, 'sdlcHomePullRequests').mockResolvedValue({ rows: [], problems: [] });
    const { stop, push } = steps(transport);
    let release!: (outcome: RemoveOutcome) => void;
    vi.spyOn(transport, 'sdlcRemoveCopy').mockReturnValue(new Promise<RemoveOutcome>((resolve) => (release = resolve)));
    await vm.init();
    vm.askRemoveCopy(NAMES[0]);
    const running = vm.confirmRemoveCopy();
    // The backend's first report of the step: pushed until the page is listening.
    await vi.waitFor(() => {
      push(NAMES[0], 'removingCopy', "Removing the change's copy");
      expect(vm.step()).toEqual({ label: "Removing the change's copy", stop: 'Stop removing the copy' });
    });
    push(NAMES[0], 'removingCopy', 'Not this system', 'other-system');
    expect(vm.step()?.label).not.toBe('Not this system');
    push(NAMES[0], 'removingCopy', 'Removing the copy folder');
    expect(vm.step()?.label).toBe('Removing the copy folder');
    await vm.stopStep();
    expect(stop).toHaveBeenCalledWith({ workspace: vm.current()!.folder, system: 'commerce', change: NAMES[0] });
    release({ outcome: 'stopped', kept });
    await running;
    expect(vm.step()).toBeNull();
    expect(vm.stepStopped()).toBe(message);
    expect(toastText()).toBe('');
  });

  it('a new removal clears the stopped note', async () => {
    const ctx = setup({ home: 'listed' });
    const { vm, transport } = ctx;
    vi.spyOn(transport, 'sdlcHomeList').mockResolvedValue(listedOf('commerce', ['commerce'], NAMES));
    vi.spyOn(transport, 'sdlcHomeOpen').mockResolvedValue(openOf(NAMES.map((n, i) => homeRowOf(n, 'Stage', i === 0 ? 'remove-copy' : 'workflow'))));
    vi.spyOn(transport, 'sdlcHomePullRequests').mockResolvedValue({ rows: [], problems: [] });
    steps(transport);
    const remove = vi.spyOn(transport, 'sdlcRemoveCopy').mockResolvedValueOnce({ outcome: 'stopped', kept: [] });
    await vm.init();
    vm.askRemoveCopy(NAMES[0]);
    await vm.confirmRemoveCopy();
    expect(vm.stepStopped()).toBe('Stopped. The removal did not finish');
    remove.mockResolvedValueOnce({ outcome: 'removed', kept: [] });
    vm.askRemoveCopy(NAMES[0]);
    await vm.confirmRemoveCopy();
    expect(vm.stepStopped()).toBeNull();
  });
});

describe('a start or a removal the backend runs is the home\'s, whoever started it (F3)', () => {
  const keyOf = (change: string, system = 'commerce'): ChangeKey => ({ workspace: { key: MOCK_WORKSPACE_FOLDER.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase(), name: 'ws' }, system, change });
  const running = (change: string, kind: StepKind, label: string, system = 'commerce'): RunningStep => ({
    change: keyOf(change, system),
    kind,
    doing: 'doing',
    progress: { kind: 'repository', label, repo: null, check: null, phase: 'other' },
    liveChecks: [],
    stopQuestion: null,
  });

  it.each<[string, StepKind, string]>([
    ['a start', 'starting', 'Stop starting the change'],
    ['a removal of a copy', 'removingCopy', 'Stop removing the copy'],
  ])('a home opened while %s runs shows its label and Stop, and Stop stops that change', async (_name, kind, stopName) => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'steps').mockResolvedValue([running('2026-01-01-flag-prices', kind, 'Making the copy')]);
    const stop = vi.spyOn(transport, 'stopStep').mockResolvedValue(true);
    await vm.init();
    await vi.waitFor(() => expect(vm.step()).toEqual({ label: 'Making the copy', stop: stopName }));
    await vm.stopStep();
    expect(stop).toHaveBeenCalledWith({ workspace: vm.current()!.folder, system: 'commerce', change: '2026-01-01-flag-prices' });
  });

  it('a step of a system this workspace does not have, or of a kind the home does not run, is not shown', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'steps').mockResolvedValue([running('a', 'starting', 'Elsewhere', 'other-system'), running('b', { accepting: 'spec' }, 'Accepting the spec')]);
    await vm.init();
    await vi.waitFor(() => expect(vm.current()).not.toBeNull());
    expect(vm.step()).toBeNull();
  });

  it('a step that ends takes its label and Stop away', async () => {
    const { vm, transport } = setup();
    vi.spyOn(transport, 'steps').mockResolvedValue([running('a', 'starting', 'Making the copy')]);
    let ended: (c: ChangeKey) => void = () => undefined;
    vi.spyOn(transport, 'onStepEnd').mockImplementation(async (cb) => {
      ended = cb;
      return () => undefined;
    });
    await vm.init();
    await vi.waitFor(() => expect(vm.step()).not.toBeNull());
    ended(keyOf('a'));
    expect(vm.step()).toBeNull();
  });
});


describe('SdlcHomeViewModel: a new triage clears the pane (R10.1)', () => {
  const EARLIER_SAYS = 'Earlier triage said this';

  it.each<[string, string]>([
    ['triage', 'sdlc-commerce-intent'],
    ['triage', 'sdlc-triage'],
  ])('the pane shows nothing of the earlier %s run once the next run (%s) begins', async (_earlier, next) => {
    const { vm, transport, runAgent, runner } = setup();
    runAgent.mockRestore();
    await vm.init();
    const solo = TestBed.inject(RunStore);
    const emit = (id: string, ev: unknown) => (transport as unknown as { emit(id: string, ev: unknown): void }).emit(id, ev);
    const id = await solo.startRun({ ...seedSpec(), name: 'sdlc-triage' }, undefined, async () => 'earlier-triage');
    emit(id!, { type: 'assistant.text', text: EARLIER_SAYS });
    emit(id!, { type: 'run.completed', exit_code: 0, is_error: false, num_turns: 2, cost_usd: 0.03, duration_ms: 21000, result: EARLIER_SAYS });
    expect(vm.summary()?.result).toBe(EARLIER_SAYS);
    // The earlier run's lock view is closed, as the engineer does before starting the next.
    TestBed.inject(LockStore).close();
    void runner.run('Next run', { ...seedSpec(), name: next }, { workspaceId: 'w', target: null, link: null });
    await vi.waitFor(() => expect(vm.session()).not.toBeNull());
    expect(vm.summary()).toBeNull();
    expect(JSON.stringify(vm.events())).not.toContain(EARLIER_SAYS);
    expect(vm.asks()).toEqual([]);
    expect(vm.messages()).toEqual([]);
    expect(vm.permissions()).toEqual([]);
    expect(vm.given()).toBeNull();
    TestBed.inject(LockStore).cancel();
  });
});

describe('SdlcHomeViewModel migration', () => {
  const plan = (over: Partial<MigratePlan> = {}): MigratePlan => ({
    workspace: NEW_FOLDER,
    master: `${NEW_FOLDER}/commerce-docs`,
    write: false,
    steps: [{ step: 'marker', path: 'a/.ai-sdlc.json', to: 'a/.hoshin.json', status: 'would', detail: null }],
    kept: [],
    manual: [],
    problems: [],
    ...over,
  });
  const offer = (over: Partial<MigrationOffer> = {}): MigrationOffer => ({ plan: plan(), blocks: true, kind: 'setUp', ...over });
  const legacy = async (offered: MigrationOffer | null = offer()) => {
    const s = setup();
    // The real scan does not fail for an ai-sdlc folder: it finds no master repository.
    vi.spyOn(s.transport, 'sdlcScan').mockResolvedValue(scanOf({ master: { kind: 'none' }, marker: null }));
    const ask = vi.spyOn(s.transport, 'sdlcMigration').mockResolvedValue(offered);
    const migrate = vi.spyOn(s.transport, 'sdlcMigrate');
    await s.vm.init();
    return { ...s, ask, migrate };
  };

  it('offers the migration in place of "no master repo" when the scan finds no master and the backend has a plan', async () => {
    const { vm, ask } = await legacy();
    expect(ask).toHaveBeenCalledWith(vm.current()?.folder);
    expect(vm.scanError()).toBeNull();
    expect(vm.state()).toBe('migrate');
    expect(vm.migration()?.steps).toHaveLength(1);
  });

  it('shows no master repo when the scan finds none and there is nothing to migrate', async () => {
    const { vm } = await legacy(null);
    expect(vm.state()).toBe('master-gone');
    expect(vm.migration()).toBeNull();
  });

  it('keeps the home of a workspace that opens when the offer does not block, and shows the banner', async () => {
    const s = setup();
    vi.spyOn(s.transport, 'sdlcMigration').mockResolvedValue(offer({ blocks: false, kind: 'localFiles' }));
    await s.vm.init();
    expect(s.vm.scan()?.master.kind).toBe('one');
    expect(s.vm.state()).not.toBe('migrate');
    expect(s.vm.state()).toBe('ready');
    expect(s.vm.migrationBanner()).toEqual({ title: 'This machine still has ai-sdlc files for this workspace. Finish moving them to hoshin?', refused: false });
  });

  it('keeps the home when a non-blocking offer is refused, and the dialog still lists the problems with Migrate off', async () => {
    const s = setup();
    const refused = plan({ steps: [{ step: 'state', path: 'a/.git/ai-sdlc', to: 'a/.git/hoshin', status: 'refused', detail: 'both exist' }], problems: ['both exist'] });
    vi.spyOn(s.transport, 'sdlcMigration').mockResolvedValue(offer({ plan: refused, blocks: false, kind: 'localFiles' }));
    await s.vm.init();
    expect(s.vm.state()).toBe('ready');
    expect(s.vm.migrationBanner()?.refused).toBe(true);
    s.vm.reviewMigration();
    expect(s.vm.migrationOpen()).toBe(true);
    expect(s.vm.shownMigration()?.problems).toEqual(['both exist']);
    expect(s.vm.canMigrate()).toBe(false);
  });

  it('takes the whole page for an offer that blocks, with no banner, and titles it for the marker', async () => {
    const { vm } = await legacy();
    expect(vm.state()).toBe('migrate');
    expect(vm.migrationBanner()).toBeNull();
    expect(vm.migrationTitle()).toBe('This workspace was set up with ai-sdlc. Migrate it to hoshin?');
  });

  it('has no banner when there is no offer', async () => {
    const s = setup();
    await s.vm.init();
    expect(s.vm.migrationBanner()).toBeNull();
  });

  it('offers the migration over a scan that fails too, and keeps the open error', async () => {
    const s = setup();
    vi.spyOn(s.transport, 'sdlcScan').mockRejectedValue('no marker');
    vi.spyOn(s.transport, 'sdlcMigration').mockResolvedValue(offer());
    await s.vm.init();
    expect(s.vm.state()).toBe('migrate');
    expect(s.vm.scanError()).toContain('no marker');
  });

  it('keeps "no master repo" and shows why the folder could not be checked when the check fails', async () => {
    const s = setup();
    vi.spyOn(s.transport, 'sdlcScan').mockResolvedValue(scanOf({ master: { kind: 'none' }, marker: null }));
    vi.spyOn(s.transport, 'sdlcMigration').mockRejectedValue(new Error('the marker cannot be read'));
    await s.vm.init();
    expect(s.vm.state()).toBe('master-gone');
    expect(s.vm.migrationCheckError()).toBe('the marker cannot be read');
  });

  it('keeps the open error and shows why the folder could not be checked when asking for the plan fails', async () => {
    const s = setup();
    vi.spyOn(s.transport, 'sdlcScan').mockRejectedValue('no marker');
    vi.spyOn(s.transport, 'sdlcMigration').mockRejectedValue(new Error('node is missing'));
    await s.vm.init();
    expect(s.vm.state()).toBe('folder-missing');
    expect(s.vm.scanError()).toContain('no marker');
    expect(s.vm.migrationCheckError()).toBe('node is missing');
  });

  it('has no check error when the program answers with no plan', async () => {
    const { vm } = await legacy(null);
    expect(vm.migrationCheckError()).toBeNull();
  });

  it('does not close while the migration runs', async () => {
    const { vm, migrate } = await legacy();
    let release: (p: MigratePlan) => void = () => undefined;
    migrate.mockReturnValue(new Promise<MigratePlan>((ok) => (release = ok)));
    vm.reviewMigration();
    const running = vm.runMigration();
    expect(vm.migrationBusy()).toBe(true);
    await vm.closeMigration();
    expect(vm.migrationOpen()).toBe(true);
    release(plan({ write: true }));
    await running;
    expect(vm.migrationBusy()).toBe(false);
  });

  it('opens the dialog on review and enables migrating while there are no problems', async () => {
    const { vm } = await legacy();
    expect(vm.migrationOpen()).toBe(false);
    vm.reviewMigration();
    expect(vm.migrationOpen()).toBe(true);
    expect(vm.canMigrate()).toBe(true);
  });

  it('disables migrating when the plan has problems', async () => {
    const { vm, migrate } = await legacy(offer({ plan: plan({ problems: ['a change is mid-build'] }) }));
    vm.reviewMigration();
    expect(vm.canMigrate()).toBe(false);
    await vm.runMigration();
    expect(migrate).not.toHaveBeenCalled();
  });

  it('shows the written steps and the manual list after a successful migration', async () => {
    const { vm, migrate } = await legacy();
    migrate.mockResolvedValue(plan({ write: true, steps: [{ step: 'marker', path: 'a', to: 'b', status: 'done', detail: null }], manual: ['Push the branches.'] }));
    vm.reviewMigration();
    await vm.runMigration();
    expect(vm.migrationDone()).toBe(true);
    expect(vm.shownMigration()?.steps[0].status).toBe('done');
    expect(vm.shownMigration()?.manual).toEqual(['Push the branches.']);
    expect(vm.migrationError()).toBeNull();
  });

  it('shows the refusal of the backend as an error and keeps the plan', async () => {
    const { vm, migrate } = await legacy();
    migrate.mockRejectedValue('A run is working in this workspace.');
    vm.reviewMigration();
    await vm.runMigration();
    expect(vm.migrationError()).toBe('A run is working in this workspace.');
    expect(vm.migrationDone()).toBe(false);
    expect(vm.shownMigration()?.write).toBe(false);
  });

  it('closing after a migration reloads the workspace', async () => {
    const { vm, migrate, transport, ask } = await legacy();
    migrate.mockResolvedValue(plan({ write: true }));
    vm.reviewMigration();
    await vm.runMigration();
    // Migrated: the backend has nothing left to offer when the workspace is read again.
    ask.mockResolvedValue(null);
    const scan = vi.spyOn(transport, 'sdlcScan').mockResolvedValue(scanOf({}));
    await vm.closeMigration();
    expect(vm.migrationOpen()).toBe(false);
    expect(scan).toHaveBeenCalled();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(vm.migration()).toBeNull();
  });

  it('closing without migrating only closes the dialog', async () => {
    const { vm, transport } = await legacy();
    vm.reviewMigration();
    const scan = vi.spyOn(transport, 'sdlcScan').mockClear();
    await vm.closeMigration();
    expect(vm.migrationOpen()).toBe(false);
    expect(scan).not.toHaveBeenCalled();
    expect(vm.state()).toBe('migrate');
  });
});
