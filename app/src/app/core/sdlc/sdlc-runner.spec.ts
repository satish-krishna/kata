import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { RunSpec } from '@bindings/RunSpec';
import type { Leftovers } from '@bindings/Leftovers';
import type { WorkspaceEntry } from '@bindings/WorkspaceEntry';
import type { ChangeStart } from '@bindings/ChangeStart';
import type { Readiness } from '@bindings/Readiness';
import type { StartRefusal } from '@bindings/StartRefusal';
import type { KataEvent, RunState } from '../../lib/events';
import { seedCatalog, seedSpec } from '../../lib/mock';
import { LockStore } from '../lock/lock.store';
import { RunStore } from '../run/run.store';
import { ToastStore } from '../toast/toast.store';
import { KataTransport } from '../transport/kata-transport';
import { changeRunKey } from '../run/change-run.store';
import { SdlcRunner, type RunTarget } from './sdlc-runner';

const SNAPSHOT = { folder: '/ws/commerce-docs', head: 'abc', dirty: {} };
const WS = (master: string) => ({ kind: 'workspace' as const, master });
const EMPTY: Leftovers = { new_commits: [], discardable: [], touched_dirty: [], created: [], product_repos_changed: [], product_repos_unchecked: [] };
const WORKSPACE: WorkspaceEntry = { id: 'acme', name: 'acme', folder: '/ws', last_opened: 1, layout: 'workspace' };
const TARGET: RunTarget = {
  workspaceId: 'acme',
  target: WS('/ws/commerce-docs'),
  link: { system: 'commerce', change: '2026-10-12-photos', stage: 'spec' },
};
const transcript = (path: string): KataEvent => ({ type: 'log', level: 'info', message: `transcript: ${path}` }) as KataEvent;

type FakeSnapshot = { state: RunState; events: KataEvent[]; summary: null; asks: []; permissions: []; exit?: number | null };

class FakeTransport {
  calls: string[] = [];
  leftovers: Leftovers = EMPTY;
  exited = true;
  scan: unknown = null;
  sdlcSnapshot = vi.fn(async (..._a: unknown[]) => { this.calls.push('snapshot'); return SNAPSHOT; });
  sdlcWaitRunExit = vi.fn(async (..._a: unknown[]) => { this.calls.push('wait'); return this.exited; });
  sdlcScan = vi.fn(async (..._a: unknown[]) => { this.calls.push('scan'); return this.scan; });
  sdlcLeftovers = vi.fn(async () => { this.calls.push('leftovers'); return this.leftovers; });
  sdlcDiscard = vi.fn(async (..._a: unknown[]) => { this.calls.push('discard'); });
  sdlcLinkRun = vi.fn(async (..._a: unknown[]) => { this.calls.push('link'); });
  started: ChangeStart = { outcome: 'started', change: '2026-10-18-flag-prices', branch: 'change/2026-10-18-flag-prices', copy: '/ws/.hoshin/copies/2026-10-18-flag-prices' };
  sdlcChangeName = vi.fn(async (..._a: unknown[]) => { this.calls.push('name'); return '2026-10-18-flag-prices'; });
  sdlcStartChange = vi.fn(async (..._a: unknown[]) => { this.calls.push('start'); return this.started; });
  /** The changes the plugin lists right now. */
  listed: string[] = [];
  sdlcState = vi.fn(async (..._a: unknown[]) => ({ changes: this.listed.map((change) => ({ state: { change } })) }));
  /** The change the triage run's own record names as started, as the backend reads it. */
  triaged: string | null = null;
  sdlcTriageChange = vi.fn(async (..._a: unknown[]) => this.triaged);
  sdlcChangeState = vi.fn(async (..._a: unknown[]) => ({ state: { track: 'full' } }));
  sdlcSettings = vi.fn(async () => ({ mode: null, remember: false, permission_mode: 'bypass' as const }));
  catalog = vi.fn(async (..._a: unknown[]) => seedCatalog);
  readiness: Readiness = { kind: 'ready', plugin: { dir: '/plugins/hoshin', version: '0.9.0', layouts: [1, 2] }, gh: 'present' };
  sdlcPluginReadiness = vi.fn(async (..._a: unknown[]) => { this.calls.push('readiness'); return this.readiness; });
  sdlcBuildHeads = vi.fn(async (..._a: unknown[]) => ({ 'commerce-core': 'c0ffee' }));
  sdlcRunChange = vi.fn(async (..._a: unknown[]) => '41');
}

function setup(agent: (spec: RunSpec) => Promise<RunState> | RunState = () => 'success') {
  const fake = new FakeTransport();
  const events = signal<KataEvent[]>([]);
  const summary = signal<{ result?: string | null } | null>(null);
  const active = signal<unknown>(null);
  const lock = {
    active,
    runAgent: vi.fn(async (_title: string, spec: RunSpec, via?: (s: RunSpec) => Promise<string>) => {
      fake.calls.push('agent');
      // The lock starts the run the way the runner asked: a change's run goes through its launch.
      if (via) await via(spec);
      return agent(spec);
    }),
    dismissed: vi.fn(async () => {
      fake.calls.push('dismissed');
    }),
    addRun: vi.fn((..._a: unknown[]) => { fake.calls.push('addRun'); }),
  };
  const snaps = new Map<string, WritableSignal<FakeSnapshot>>();
  const snap = (id: string): WritableSignal<FakeSnapshot> => {
    let s = snaps.get(id);
    if (!s) snaps.set(id, (s = signal<FakeSnapshot>({ state: 'running', events: [], summary: null, asks: [], permissions: [] })));
    return s;
  };
  let started = 0;
  const startRun = vi.fn(async (..._a: unknown[]) => { fake.calls.push('startRun'); return `r${++started}`; });
  const state = signal('idle');
  const toasts = { error: vi.fn(), success: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: KataTransport, useValue: fake },
      { provide: LockStore, useValue: lock },
      { provide: RunStore, useValue: { events, summary, state, lastRunId: () => '1', startRun, snapshot: snap } },
      { provide: ToastStore, useValue: toasts },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  return { runner: TestBed.inject(SdlcRunner), fake, lock, toasts, events, summary, active, navigate, state, startRun, snap };
}

describe('SdlcRunner.run for a change that exists', () => {
  const ref = { workspace: '/ws', system: 'commerce', change: '2026-10-12-photos' };

  it('launches a spec run through sdlcRunChange, not through run_spec', async () => {
    const { runner, lock, fake } = setup();
    const spec: RunSpec = { ...seedSpec(), name: 'sdlc-commerce-photos-spec', task: 'Use the hoshin spec skill.' };
    spec.permissions = { mode: 'auto', allow: [], deny: [], ask: [], unmatched: 'ask' };
    spec.leash = { ...spec.leash, timeout_secs: 7200 };
    spec.given = { hooks: [], skills: ['brainstorming'], plugins: [], instructions: [], tool_servers: [], required_plugins: ['hoshin'] };
    await runner.run('Starting spec', spec, TARGET, { ref, kind: 'spec' });
    const via = lock.runAgent.mock.calls[0][2] as ((s: RunSpec) => Promise<string>) | undefined;
    expect(via).toBeTypeOf('function');
    expect(await via!(spec)).toBe('41');
    expect(fake.sdlcRunChange).toHaveBeenCalledWith(ref, 'spec', {
      name: 'sdlc-commerce-photos-spec',
      task: 'Use the hoshin spec skill.',
      permissionMode: 'auto',
      timeoutSecs: 7200,
      bare: false,
      given: spec.given,
    });
  });

  it('a run of no change goes the old way', async () => {
    const { runner, lock } = setup();
    await runner.run('Running setup', seedSpec(), TARGET);
    expect(lock.runAgent.mock.calls[0]).toHaveLength(2);
  });
});

describe('SdlcRunner.run', () => {
  it('snapshots before the agent run and toasts the result on success', async () => {
    const ctx = setup(() => { ctx.summary.set({ result: 'Wrote intent.md' }); return 'success'; });
    const out = await ctx.runner.run('Running setup', seedSpec(), { ...TARGET, label: 'Setup' });
    expect(ctx.fake.calls).toEqual(['snapshot', 'agent', 'wait', 'dismissed']);
    expect(ctx.fake.sdlcWaitRunExit).toHaveBeenCalledWith('1', 15000);
    expect(out.state).toBe('success');
    expect(ctx.toasts.success).toHaveBeenCalledWith('Setup finished · Wrote intent.md');
    expect(ctx.runner.leftovers()).toBeNull();
  });

  it('falls back to "done" when the run has no result text', async () => {
    const { runner, toasts } = setup();
    await runner.run('Running context', seedSpec(), TARGET);
    expect(toasts.success).toHaveBeenCalledWith('Running context finished · done');
  });

  it('truncates a long result', async () => {
    const ctx = setup(() => { ctx.summary.set({ result: 'x'.repeat(300) }); return 'success'; });
    await ctx.runner.run('Running context', seedSpec(), TARGET);
    const text = ctx.toasts.success.mock.calls[0][0] as string;
    expect(text.length).toBeLessThan(200);
    expect(text.endsWith('…')).toBe(true);
  });

  it('refuses a second lock with a clear toast and starts nothing', async () => {
    const { runner, fake, lock, toasts, active } = setup();
    active.set({ kind: 'run', title: 'busy' });
    const out = await runner.run('Running setup', seedSpec(), TARGET);
    expect(out.state).toBe('error');
    expect(toasts.error).toHaveBeenCalledWith('Another task is already running.');
    expect(fake.sdlcSnapshot).not.toHaveBeenCalled();
    expect(lock.runAgent).not.toHaveBeenCalled();
  });

  it('links the run once the transcript id appears, and only once', async () => {
    const ctx = setup(async () => {
      ctx.events.set([transcript('/home/u/.kata/runs/sdlc-commerce-context-20261018T000000Z.jsonl')]);
      TestBed.tick();
      ctx.events.update((e) => [...e, { type: 'turn', n: 1 } as KataEvent]);
      TestBed.tick();
      return 'success' as const;
    });
    await ctx.runner.run('Running context', seedSpec(), TARGET);
    expect(ctx.fake.sdlcLinkRun).toHaveBeenCalledTimes(1);
    expect(ctx.fake.sdlcLinkRun).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace_id: 'acme', system: 'commerce', change: '2026-10-12-photos', stage: 'spec',
        run_id: 'sdlc-commerce-context-20261018T000000Z',
      }),
    );
  });

  it('does not read leftovers after a success', async () => {
    const { runner, fake } = setup();
    await runner.run('Running context', seedSpec(), TARGET);
    expect(fake.sdlcLeftovers).not.toHaveBeenCalled();
  });

  it('reads leftovers after a cancel, opens the dialog and names the counts in an error toast', async () => {
    const { runner, fake, toasts } = setup(() => 'warning');
    fake.leftovers = { ...EMPTY, new_commits: ['docs: a'], discardable: ['intent.md', 'x.txt'] };
    await runner.run('Running setup', seedSpec(), TARGET);
    expect(fake.calls).toEqual(['snapshot', 'agent', 'wait', 'leftovers', 'dismissed']);
    expect(fake.sdlcLeftovers).toHaveBeenCalledWith(WS('/ws/commerce-docs'), SNAPSHOT);
    expect(runner.leftovers()?.[0].data.discardable).toEqual(['intent.md', 'x.txt']);
    expect(toasts.error).toHaveBeenCalledWith('Running setup stopped · 1 commit landed, 2 files left uncommitted');
  });

  it('touches nothing while the engine is still stopping after a cancel', async () => {
    const { runner, fake, toasts } = setup(() => 'warning');
    fake.exited = false;
    fake.leftovers = { ...EMPTY, discardable: ['x.txt'] };
    await runner.run('Running setup', seedSpec(), TARGET);
    expect(fake.sdlcLeftovers).not.toHaveBeenCalled();
    expect(runner.leftovers()).toBeNull();
    expect(toasts.error).toHaveBeenCalledWith('The engine is still stopping. Nothing was cleaned up.');
    expect(toasts.error).toHaveBeenCalledTimes(1);
  });

  it('treats a failed wait as an engine that is still stopping', async () => {
    const { runner, fake, toasts } = setup(() => 'error');
    fake.sdlcWaitRunExit.mockRejectedValueOnce(new Error('no backend'));
    await runner.run('Running setup', seedSpec(), TARGET);
    expect(fake.sdlcLeftovers).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalledWith('The engine is still stopping. Nothing was cleaned up.');
  });

  it('opens the dialog when only a product repo could not be checked', async () => {
    const { runner, fake } = setup(() => 'error');
    fake.leftovers = { ...EMPTY, product_repos_unchecked: ['commerce-core'] };
    await runner.run('Running setup', seedSpec(), TARGET);
    expect(runner.leftovers()?.[0].data.product_repos_unchecked).toEqual(['commerce-core']);
  });

  it('toasts a failure without a dialog when nothing was left behind', async () => {
    const { runner, toasts } = setup(() => 'error');
    await runner.run('Running setup', seedSpec(), TARGET);
    expect(runner.leftovers()).toBeNull();
    expect(toasts.error).toHaveBeenCalledWith('Running setup failed · 0 commits landed, 0 files left uncommitted');
  });

  it('returns only once the operator has closed the session view, after the toast', async () => {
    const ctx = setup(() => 'success');
    let close!: () => void;
    ctx.lock.dismissed.mockImplementationOnce(() => new Promise<void>((r) => (close = r)));
    let done = false;
    const p = ctx.runner.run('Reading context', seedSpec(), TARGET).then(() => (done = true));
    await vi.waitFor(() => expect(ctx.lock.dismissed).toHaveBeenCalled());
    expect(ctx.toasts.success).toHaveBeenCalled();
    expect(done).toBe(false);
    close();
    await p;
    expect(done).toBe(true);
  });

  it('is settling from the end of the run until its after-run work is done', async () => {
    const ctx = setup(() => 'warning');
    let exit!: (v: boolean) => void;
    ctx.fake.sdlcWaitRunExit.mockImplementationOnce(() => new Promise<boolean>((r) => (exit = r)));
    let close!: () => void;
    ctx.lock.dismissed.mockImplementationOnce(() => new Promise<void>((r) => (close = r)));
    expect(ctx.runner.settling()).toBe(false);
    const p = ctx.runner.run('Reading context', seedSpec(), TARGET);
    await vi.waitFor(() => expect(ctx.fake.sdlcWaitRunExit).toHaveBeenCalled());
    expect(ctx.runner.settling()).toBe(true);
    exit(true);
    await vi.waitFor(() => expect(ctx.lock.dismissed).toHaveBeenCalled());
    expect(ctx.runner.settling()).toBe(false);
    close();
    await p;
  });

  it('waits for the close even when the engine is still stopping', async () => {
    const { runner, fake, lock } = setup(() => 'warning');
    fake.sdlcWaitRunExit.mockResolvedValueOnce(false);
    await runner.run('Reading context', seedSpec(), TARGET);
    expect(lock.dismissed).toHaveBeenCalled();
  });

  it("names the run's own result in the failure toast", async () => {
    const ctx = setup(() => { ctx.summary.set({ result: 'Not logged in · Please run /login' }); return 'error'; });
    await ctx.runner.run('Running setup', seedSpec(), TARGET);
    expect(ctx.toasts.error).toHaveBeenCalledWith(
      'Running setup failed · Not logged in · Please run /login · 0 commits landed, 0 files left uncommitted',
    );
  });

  it('names the engine error when the run ended without a result', async () => {
    const ctx = setup(() => {
      ctx.events.set([{ type: 'log', level: 'error', message: 'claude not found on PATH' }]);
      return 'error';
    });
    await ctx.runner.run('Running setup', seedSpec(), { ...TARGET, target: null, link: null });
    expect(ctx.toasts.error).toHaveBeenCalledWith(
      'Running setup failed · claude not found on PATH · there was no master repo to compare against',
    );
  });

  it('skips the snapshot and the leftover report when no master repo exists yet', async () => {
    const { runner, fake, toasts } = setup(() => 'error');
    await runner.run('Running setup', seedSpec(), { ...TARGET, target: null, link: null });
    expect(fake.sdlcSnapshot).not.toHaveBeenCalled();
    expect(fake.sdlcLeftovers).not.toHaveBeenCalled();
    expect(runner.leftovers()).toBeNull();
    expect(toasts.error).toHaveBeenCalledWith('Running setup failed · there was no master repo to compare against');
  });

  it('first setup snapshots every repo and reports leftovers against the master it created', async () => {
    const { runner, fake, toasts } = setup(() => 'warning');
    const before = { a: { folder: '/ws/a-intent', head: 'a1', dirty: {} }, b: { folder: '/ws/a-core', head: 'b1', dirty: {} } };
    fake.sdlcSnapshot.mockImplementation(async (...a: unknown[]) => {
      fake.calls.push('snapshot');
      return (a[0] as { master: string }).master === '/ws/a-intent' ? before.a : before.b;
    });
    fake.scan = { folder: '/ws', repos: ['a-intent', 'a-core'], master: { kind: 'one', repo: 'a-intent', committed: false }, master_folder: '/ws/a-intent', marker: null, marker_error: null, no_repositories: false, setup_offered: true, add_offer: { kind: 'setup' } };
    fake.leftovers = { ...EMPTY, discardable: ['.hoshin.json'] };
    await runner.run('Running setup', seedSpec(), {
      ...TARGET, target: null, link: null, firstSetup: { folder: '/ws', repos: ['a-intent', 'a-core'] },
    });
    expect(fake.sdlcSnapshot.mock.calls.map((c) => c[0])).toEqual([WS('/ws/a-intent'), WS('/ws/a-core')]);
    expect(fake.calls).toEqual(['snapshot', 'snapshot', 'agent', 'wait', 'scan', 'leftovers', 'dismissed']);
    expect(fake.sdlcScan).toHaveBeenCalledWith('/ws');
    expect(fake.sdlcLeftovers).toHaveBeenCalledWith(WS('/ws/a-intent'), before.a);
    expect(runner.leftovers()?.[0].data.discardable).toEqual(['.hoshin.json']);
    expect(toasts.error).toHaveBeenCalledWith('Running setup stopped · 0 commits landed, 1 file left uncommitted');
  });

  it('first setup that created no master keeps the plain toast', async () => {
    const { runner, fake, toasts } = setup(() => 'error');
    fake.scan = { folder: '/ws', repos: ['a-intent', 'a-core'], master: { kind: 'none' }, master_folder: null, marker: null, marker_error: null, no_repositories: false, setup_offered: true, add_offer: { kind: 'setup' } };
    await runner.run('Running setup', seedSpec(), {
      ...TARGET, target: null, link: null, firstSetup: { folder: '/ws', repos: ['a-intent', 'a-core'] },
    });
    expect(fake.sdlcLeftovers).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalledWith('Running setup failed · there was no master repo to compare against');
  });

  it('a first setup that succeeds does not rescan', async () => {
    const { runner, fake } = setup();
    await runner.run('Running setup', seedSpec(), {
      ...TARGET, target: null, link: null, firstSetup: { folder: '/ws', repos: ['a-intent'] },
    });
    expect(fake.sdlcScan).not.toHaveBeenCalled();
  });

  it('discard sends the chosen paths with the snapshot and clears the dialog', async () => {
    const { runner, fake } = setup(() => 'error');
    fake.leftovers = { ...EMPTY, discardable: ['a.md', 'b.md'] };
    await runner.run('Running setup', seedSpec(), TARGET);
    await runner.discard('commerce-docs', ['b.md']);
    expect(fake.sdlcDiscard).toHaveBeenCalledWith(WS('/ws/commerce-docs'), SNAPSHOT, ['b.md']);
    expect(runner.leftovers()).toBeNull();
  });

  it('close clears the dialog without discarding', async () => {
    const { runner, fake } = setup(() => 'error');
    fake.leftovers = { ...EMPTY, new_commits: ['c'] };
    await runner.run('Running setup', seedSpec(), TARGET);
    runner.closeLeftovers();
    expect(runner.leftovers()).toBeNull();
    expect(fake.sdlcDiscard).not.toHaveBeenCalled();
  });
});

describe('SdlcRunner.newChange', () => {
  const target = { workspace: WORKSPACE, master: '/ws/commerce-docs' };
  const CHANGE = '2026-10-18-flag-prices';
  const REF = { workspace: '/ws', system: 'commerce', change: CHANGE };
  it('starts the change through the plugin, then runs intent inside it and opens it', async () => {
    const { runner, fake, navigate } = setup();
    const outcome = await runner.newChange(target, 'commerce', 'flag prices', 'full');
    expect(fake.calls.filter((c) => c !== 'link')).toEqual(['name', 'start', 'snapshot', 'agent', 'wait', 'dismissed']);
    expect(fake.sdlcStartChange).toHaveBeenCalledWith('/ws', 'commerce', 'flag prices', 'feat', '');
    expect(fake.sdlcRunChange).toHaveBeenCalledWith(REF, 'intent', expect.objectContaining({ name: 'sdlc-commerce-2026-10-18-flag-prices-intent' }));
    expect(outcome).toEqual({ kind: 'opened', change: CHANGE, branch: `change/${CHANGE}` });
    expect(navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', CHANGE]);
  });

  it('new_change_snapshot_is_taken_in_the_new_copy', async () => {
    const { runner, fake } = setup();
    await runner.newChange(target, 'commerce', 'flag prices', 'full');
    expect(fake.calls.indexOf('snapshot')).toBeGreaterThan(fake.calls.indexOf('start'));
    expect(fake.sdlcSnapshot).toHaveBeenCalledWith({ kind: 'change', ...REF });
  });

  it('a stopped first intent run is measured and discarded in the new copy', async () => {
    const { runner, fake } = setup(() => 'warning');
    fake.leftovers = { ...EMPTY, discardable: ['intent.md'] };
    const done = runner.newChange(target, 'commerce', 'idea', 'full');
    await vi.waitFor(() => expect(runner.leftovers()).not.toBeNull());
    expect(fake.sdlcLeftovers).toHaveBeenCalledWith({ kind: 'change', ...REF }, SNAPSHOT);
    await runner.discard('commerce-docs', ['intent.md']);
    expect(fake.sdlcDiscard).toHaveBeenCalledWith({ kind: 'change', ...REF }, SNAPSHOT, ['intent.md']);
    await done;
  });

  it('the intent run names the change folder and carries the idea', async () => {
    const { runner, fake } = setup();
    await runner.newChange(target, 'commerce', 'flag prices', 'full');
    const form = fake.sdlcRunChange.mock.calls[0][2] as { task: string };
    expect(form.task).toContain(`on change folder ${CHANGE}`);
    expect(form.task).toContain('The idea: flag prices');
    expect(form.task).toContain('already started');
  });

  it('passes the picked type and scope to the plugin and the scope to the intent task (R4.2)', async () => {
    const { runner, fake } = setup();
    await runner.newChange(target, 'commerce', 'flag prices', 'full', undefined, { workType: 'refactor', scope: 'PROJ-123' });
    expect(fake.sdlcStartChange).toHaveBeenCalledWith('/ws', 'commerce', 'flag prices', 'refactor', 'PROJ-123');
    const task: string = (fake.sdlcRunChange.mock.calls[0][2] as { task: string }).task;
    expect(task).toContain('scope:PROJ-123');
    expect(task.endsWith('scope:PROJ-123')).toBe(true);
  });

  it('passes the picked scope to the triage task (R4.2)', async () => {
    const { runner, fake, lock } = setup();
    fake.scan = { folder: '/ws', repos: [], master: { kind: 'one', repo: 'commerce-docs', committed: true }, master_folder: null, marker: null, marker_error: null, no_repositories: true, setup_offered: true, add_offer: { kind: 'blocked', reason: 'no repos' } };
    await runner.newChange(target, 'commerce', 'flag prices', 'decide', undefined, { workType: 'fix', scope: 'PROJ-123' });
    const task: string = lock.runAgent.mock.calls[0][1].task;
    expect(task).toContain('The change: flag prices scope:PROJ-123\nThe person');
    expect(task.charAt(task.indexOf('scope:PROJ-123') + 'scope:PROJ-123'.length)).toMatch(/^\s$/);
  });

  it('adds no scope to the task without a naming setting (R2.1)', async () => {
    const { runner, fake } = setup();
    await runner.newChange(target, 'commerce', 'flag prices', 'full');
    expect((fake.sdlcRunChange.mock.calls[0][2] as { task: string }).task).not.toContain('scope:');
  });

  it('starts again with the branch name the engineer gave', async () => {
    const { runner, fake } = setup();
    await runner.newChange(target, 'commerce', 'flag prices', 'full', undefined, undefined, 'feat/flag-prices');
    expect(fake.sdlcStartChange).toHaveBeenCalledWith('/ws', 'commerce', 'flag prices', 'feat', '', 'feat/flag-prices');
  });

  it('links the new change to the run', async () => {
    // The intent run is the change's own run, so its transcript is in that run's events.
    const ctx = setup(async () => {
      ctx.snap('41').update((v) => ({ ...v, events: [transcript('/k/runs/sdlc-commerce-new-intent-1.jsonl')] }));
      TestBed.tick();
      return 'success' as const;
    });
    await ctx.runner.newChange(target, 'commerce', 'idea', 'full');
    expect(ctx.fake.sdlcLinkRun).toHaveBeenCalledWith(
      expect.objectContaining({ workspace_id: 'acme', system: 'commerce', change: CHANGE, stage: 'intent', run_id: 'sdlc-commerce-new-intent-1' }),
    );
  });

  it('opens the change even when the run is cancelled: the change exists', async () => {
    const { runner, navigate } = setup(() => 'warning');
    const outcome = await runner.newChange(target, 'commerce', 'idea', 'full');
    expect(outcome).toMatchObject({ kind: 'opened', change: CHANGE });
    expect(navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', CHANGE]);
  });

  it('opens nothing while the engine is still stopping', async () => {
    const { runner, fake, toasts, navigate } = setup(() => 'warning');
    fake.exited = false;
    const outcome = await runner.newChange(target, 'commerce', 'idea', 'full');
    expect(outcome).toEqual({ kind: 'stopped' });
    expect(fake.sdlcLeftovers).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalledWith('The engine is still stopping. Nothing was cleaned up.');
    expect(toasts.error).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows what a failed run left behind and opens the change once the dialog is closed', async () => {
    const { runner, fake, navigate } = setup(() => 'warning');
    fake.leftovers = { ...EMPTY, discardable: ['scratch.txt'] };
    const done = runner.newChange(target, 'commerce', 'idea', 'full');
    await vi.waitFor(() => expect(runner.leftovers()).not.toBeNull());
    expect(navigate).not.toHaveBeenCalled();
    await runner.discard('commerce-docs', ['scratch.txt']);
    expect(await done).toMatchObject({ kind: 'opened', change: CHANGE });
    expect(navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', CHANGE]);
  });

  it('starts nothing while a run is active', async () => {
    const { runner, fake, toasts, state, lock } = setup();
    state.set('running');
    await runner.newChange(target, 'commerce', 'idea', 'full');
    expect(fake.sdlcStartChange).not.toHaveBeenCalled();
    expect(lock.runAgent).not.toHaveBeenCalled();
    expect(toasts.error).toHaveBeenCalledWith('Another task is already running.');
  });

  it('makes nothing when the preview is cancelled', async () => {
    const { runner, fake, lock, navigate } = setup();
    const confirm = vi.fn(async (_spec: RunSpec) => null);
    const outcome = await runner.newChange(target, 'commerce', 'idea', 'full', confirm);
    expect(outcome).toEqual({ kind: 'stopped' });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0].task).toContain('idea');
    expect(confirm.mock.calls[0][0].task).toContain(CHANGE);
    expect(fake.sdlcStartChange).not.toHaveBeenCalled();
    expect(lock.runAgent).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('runs the confirmed spec, after the preview and before the plugin starts the change', async () => {
    const { runner, fake, lock } = setup();
    const confirm = vi.fn(async (spec: RunSpec) => {
      fake.calls.push('preview');
      return { ...spec, name: 'confirmed' };
    });
    await runner.newChange(target, 'commerce', 'idea', 'full', confirm);
    expect(fake.calls.slice(0, 3)).toEqual(['name', 'preview', 'start']);
    expect((lock.runAgent.mock.calls[0][1] as RunSpec).name).toBe('confirmed');
  });

  it('the run is told the change name the plugin gave when it differs from the previewed one', async () => {
    const { runner, fake, lock } = setup();
    fake.started = { outcome: 'started', change: '2026-10-19-flag-prices', branch: 'change/2026-10-19-flag-prices', copy: '/ws/.hoshin/copies/2026-10-19-flag-prices' };
    await runner.newChange(target, 'commerce', 'idea', 'full', async (spec) => spec);
    const spec = lock.runAgent.mock.calls[0][1] as RunSpec;
    expect(spec.task).toContain('2026-10-19-flag-prices');
    expect(spec.task).not.toContain(CHANGE);
  });

  describe('a refusal by the plugin (R2.2)', () => {
    const refused = (kind: StartRefusal, problems: string[]): ChangeStart => ({ outcome: 'refused', kind, problems });

    it.each([
      ['the branch name is already taken', 'branchTaken', 'branch'],
      ['the branch name is invalid', 'branchInvalid', 'branch'],
      ['the scope is not accepted', 'scope', 'scope'],
    ] as const)("%s: nothing is run, and the engineer is asked again with the plugin's reason as it is", async (_row, kind, ask) => {
      const { runner, fake, lock, navigate, toasts } = setup();
      const problems = ['feat/x is taken in master by the branch feat/x'];
      fake.started = refused(kind, problems);
      const outcome = await runner.newChange(target, 'commerce', 'flag prices', 'full');
      expect(outcome).toEqual({ kind: 'retry', ask, problems });
      expect(lock.runAgent).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
      expect(toasts.error).not.toHaveBeenCalled();
    });

    it.each([
      ['with the workflow\'s answer', ['the plugin ran out of room']],
      ['without an answer', []],
    ])('a start stopped %s is handed back to the caller, which says it was stopped; no toast', async (_row, answer) => {
      const { runner, fake, lock, navigate, toasts } = setup();
      fake.started = { outcome: 'stopped', answer };
      const outcome = await runner.newChange(target, 'commerce', 'flag prices', 'full');
      expect(outcome).toEqual({ kind: 'startStopped', answer });
      expect(toasts.info).not.toHaveBeenCalled();
      expect(lock.runAgent).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
    });

    it("the team's naming setting is broken: the plugin's reason is shown and nothing is asked for", async () => {
      const { runner, fake, lock, toasts } = setup();
      const problems = ['the team naming on the base branch: a naming setting needs both a branch pattern and a pull request title pattern'];
      fake.started = refused('naming', problems);
      const outcome = await runner.newChange(target, 'commerce', 'flag prices', 'full');
      expect(outcome).toEqual({ kind: 'stopped' });
      expect(toasts.error).toHaveBeenCalledWith(problems[0]);
      expect(lock.runAgent).not.toHaveBeenCalled();
    });

    it("a team hook that failed on starting is shown with its output and what the plugin made, and nothing runs (F10)", async () => {
      const { runner, fake, lock, toasts } = setup();
      fake.started = { outcome: 'failed', problems: ['hook gate failed with exit code 1'], hook: { id: 'gate', onFailure: 'stop', output: 'gate says no\n' }, made: [] };
      expect(await runner.newChange(target, 'commerce', 'flag prices', 'full')).toEqual({ kind: 'stopped' });
      expect(toasts.error).toHaveBeenCalledWith("The team's hook gate failed.\ngate says no\nhook gate failed with exit code 1");
      expect(lock.runAgent).not.toHaveBeenCalled();
    });

    it("a start the machine could not run says so, with the hook's output (F3)", async () => {
      const { runner, fake, lock, toasts } = setup();
      fake.started = { outcome: 'couldNotRun', reason: 'hook gate could not run', hook: { id: 'gate', onFailure: 'stop', output: 'cannot start gate: ENOENT' } };
      expect(await runner.newChange(target, 'commerce', 'flag prices', 'full')).toEqual({ kind: 'stopped' });
      expect(toasts.error).toHaveBeenCalledWith("This machine could not run the plugin's start: hook gate could not run\ncannot start gate: ENOENT");
      expect(lock.runAgent).not.toHaveBeenCalled();
    });

    it('any other refusal is shown as it is', async () => {
      const { runner, fake, lock, toasts } = setup();
      fake.started = refused('other', ['the master repository has no base branch', 'second problem']);
      expect(await runner.newChange(target, 'commerce', 'flag prices', 'full')).toEqual({ kind: 'stopped' });
      expect(toasts.error).toHaveBeenCalledWith('the master repository has no base branch\nsecond problem');
      expect(lock.runAgent).not.toHaveBeenCalled();
    });

    it('a plugin that could not run is reported and starts nothing', async () => {
      const { runner, fake, lock, toasts } = setup();
      fake.sdlcStartChange.mockRejectedValueOnce('the hoshin program could not run: exit 2');
      expect(await runner.newChange(target, 'commerce', 'flag prices', 'full')).toEqual({ kind: 'stopped' });
      expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining('could not run'));
      expect(lock.runAgent).not.toHaveBeenCalled();
    });
  });
});

describe('SdlcRunner.newChange track', () => {
  const target = { workspace: WORKSPACE, master: '/ws/commerce-docs' };
  const SCAN = {
    folder: '/ws',
    repos: ['commerce-docs', 'commerce-core'],
    master: { kind: 'one', repo: 'commerce-docs', committed: true },
    marker: { version: 1, systems: { commerce: { repos: ['commerce-core'] } } },
    master_folder: null,
    marker_error: null, no_repositories: false, setup_offered: true, add_offer: { kind: 'add' },
  };
  /** A triage whose skill starts the change itself (the plugin's `change start --type fix`) while the run goes on. */
  const withTranscript = (creates: string | null) => {
    const ctx = setup(async () => {
      ctx.events.set([transcript('/k/runs/sdlc-commerce-triage-1.jsonl')]);
      TestBed.tick();
      if (creates !== null) ctx.fake.listed = [...ctx.fake.listed, creates];
      ctx.fake.triaged = creates;
      return 'success' as const;
    });
    ctx.fake.scan = SCAN;
    return ctx;
  };

  it('full runs the intent skill, under the sdlc permission posture, and opens the change', async () => {
    const { runner, lock, navigate } = setup();
    const outcome = await runner.newChange(target, 'commerce', 'flag prices', 'full');
    const spec = lock.runAgent.mock.calls[0][1] as RunSpec;
    expect(spec.task.startsWith('Use the hoshin intent skill')).toBe(true);
    expect(outcome).toEqual({ kind: 'opened', change: '2026-10-18-flag-prices', branch: 'change/2026-10-18-flag-prices' });
    expect(navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', '2026-10-18-flag-prices']);
  });

  it('decide runs the start skill in auto mode, held to the change documents, and starts no change itself', async () => {
    const { runner, fake, lock, toasts } = setup();
    fake.scan = SCAN;
    await runner.newChange(target, 'commerce', 'flag prices', 'decide');
    const spec = lock.runAgent.mock.calls[0][1] as RunSpec;
    expect(spec.task.startsWith('Use the hoshin start skill')).toBe(true);
    expect(spec.task).toContain('flag prices');
    expect(spec.permissions.mode).toBe('auto');
    expect(spec.permissions.deny?.length).toBeGreaterThan(0);
    expect(spec.interactive.enabled).toBe(true);
    expect(fake.sdlcStartChange).not.toHaveBeenCalled();
    expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/^Triage finished/));
  });

  it('decide previews the restricted spec and runs the one the engineer confirmed', async () => {
    const { runner, fake, lock } = setup();
    fake.scan = SCAN;
    const confirm = vi.fn(async (spec: RunSpec) => ({ ...spec, name: 'confirmed' }));
    await runner.newChange(target, 'commerce', 'flag prices', 'decide', confirm);
    expect(confirm.mock.calls[0][0].permissions.mode).toBe('auto');
    expect((lock.runAgent.mock.calls[0][1] as RunSpec).name).toBe('confirmed');
  });

  it.each([
    ['a fix folder', '2026-10-18-fix-login'],
    ['an intent folder', '2026-10-18-price-flag'],
  ])('decide that ended with %s links the triage run, opens the change and returns opened', async (_label, change) => {
    const ctx = withTranscript(change);
    const outcome = await ctx.runner.newChange(target, 'commerce', 'idea', 'decide');
    expect(outcome).toEqual({ kind: 'opened', change, branch: null });
    expect(ctx.fake.sdlcLinkRun).toHaveBeenCalledWith(
      expect.objectContaining({ workspace_id: 'acme', system: 'commerce', change, stage: 'start', run_id: 'sdlc-commerce-triage-1' }),
    );
    expect(ctx.navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', change]);
  });

  it('decide opens the change the triage added, not one that was already there', async () => {
    const ctx = withTranscript('2026-10-18-fix-login');
    ctx.fake.listed = ['2026-10-01-older'];
    const outcome = await ctx.runner.newChange(target, 'commerce', 'idea', 'decide');
    expect(outcome).toMatchObject({ kind: 'opened', change: '2026-10-18-fix-login' });
  });

  it('decide opens the change its own triage started, not another change that appeared while it ran (F6)', async () => {
    const ctx = setup(async () => {
      ctx.events.set([transcript('/k/runs/sdlc-commerce-triage-1.jsonl')]);
      TestBed.tick();
      // Another change's intent run writes its intent.md while the triage goes on, so the list shows it too, first.
      ctx.fake.listed = [...ctx.fake.listed, '2026-10-18-other-intent', '2026-10-18-fix-login'];
      ctx.fake.triaged = '2026-10-18-fix-login';
      return 'success' as const;
    });
    ctx.fake.scan = SCAN;
    const outcome = await ctx.runner.newChange(target, 'commerce', 'idea', 'decide');
    expect(outcome).toEqual({ kind: 'opened', change: '2026-10-18-fix-login', branch: null });
    expect(ctx.fake.sdlcLinkRun).toHaveBeenCalledWith(expect.objectContaining({ change: '2026-10-18-fix-login', stage: 'start', run_id: 'sdlc-commerce-triage-1' }));
    expect(ctx.fake.sdlcLinkRun).not.toHaveBeenCalledWith(expect.objectContaining({ change: '2026-10-18-other-intent' }));
    expect(ctx.navigate).toHaveBeenCalledWith(['/sdlc', 'commerce', '2026-10-18-fix-login']);
  });

  it('decide that created no change says nothing and goes nowhere', async () => {
    const ctx = withTranscript(null);
    const outcome = await ctx.runner.newChange(target, 'commerce', 'flag prices', 'decide');
    expect(outcome).toEqual({ kind: 'none', idea: 'flag prices', runId: 'sdlc-commerce-triage-1' });
    expect(ctx.fake.sdlcLinkRun).not.toHaveBeenCalled();
    expect(ctx.navigate).not.toHaveBeenCalled();
    expect(ctx.toasts.info).not.toHaveBeenCalled();
  });

  it('decide while a task is running is refused, with the toast, and starts nothing', async () => {
    const { runner, fake, toasts, state, lock } = setup();
    fake.scan = SCAN;
    state.set('running');
    const outcome = await runner.newChange(target, 'commerce', 'idea', 'decide');
    expect(outcome).toEqual({ kind: 'refused' });
    expect(toasts.error).toHaveBeenCalledWith('Another task is already running.');
    expect(fake.sdlcStartChange).not.toHaveBeenCalled();
    expect(lock.runAgent).not.toHaveBeenCalled();
  });

  it('full while a task is running is refused too', async () => {
    const { runner, state } = setup();
    state.set('running');
    expect(await runner.newChange(target, 'commerce', 'idea', 'full')).toEqual({ kind: 'refused' });
  });
});

describe('SdlcRunner leftovers', () => {
  it('part 1 runs still report master leftovers as one entry', async () => {
    const { runner, fake } = setup(() => 'warning');
    fake.leftovers = { ...EMPTY, new_commits: ['docs: a'], discardable: ['x.txt'] };
    await runner.run('Running setup', seedSpec(), TARGET);
    expect(runner.leftovers()).toEqual([{ repo: 'commerce-docs', path: '/ws/commerce-docs', target: WS('/ws/commerce-docs'), snapshot: SNAPSHOT, data: fake.leftovers }]);
  });
});

describe('SdlcRunner discards where the change lives', () => {
  const ref = { workspace: '/ws', system: 'commerce', change: '2026-10-12-photos' };
  const inCopy = { workspaceId: 'acme', target: { kind: 'change' as const, ...ref }, link: null };

  it('a run of a change is measured in the change, not in a checkout', async () => {
    const { runner, fake } = setup(() => 'error');
    fake.leftovers = { ...EMPTY, discardable: ['spec.md'] };
    await runner.run('Starting spec', seedSpec(), inCopy, { ref, kind: 'spec' });
    expect(fake.sdlcSnapshot).toHaveBeenCalledWith({ kind: 'change', ...ref });
    expect(fake.sdlcLeftovers).toHaveBeenCalledWith({ kind: 'change', ...ref }, SNAPSHOT);
  });

  it('discard_refusal_keeps_the_leftovers', async () => {
    const { runner, fake, toasts } = setup(() => 'error');
    fake.leftovers = { ...EMPTY, discardable: ['spec.md'] };
    await runner.run('Starting spec', seedSpec(), inCopy, { ref, kind: 'spec' });
    fake.sdlcDiscard.mockRejectedValueOnce(new Error('Nothing discarded: the change copy is gone'));
    expect(await runner.discard('commerce-docs', ['spec.md'], changeRunKey(ref))).toBe(false);
    expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining('Nothing discarded: the change copy is gone'));
    expect(runner.leftoversOn(changeRunKey(ref))?.[0].data.discardable).toEqual(['spec.md']);
  });
});

describe('SdlcRunner leftovers are held per change run (F4)', () => {
  const refA = { workspace: '/ws', system: 'commerce', change: '2026-10-12-photos' };
  const refB = { workspace: '/ws', system: 'commerce', change: '2026-10-14-prices' };
  const keyA = changeRunKey(refA);
  const keyB = changeRunKey(refB);
  const left = (file: string): Leftovers => ({ ...EMPTY, discardable: [file] });
  const files = (shown: { data: Leftovers }[] | null) => shown?.flatMap((l) => l.data.discardable) ?? null;

  it("change A's failed run shows its leftovers on A's page only, and B's Close is not blocked by it", async () => {
    const { runner, fake } = setup(() => 'error');
    fake.leftovers = left('a.md');
    await runner.run('Starting spec', seedSpec(), TARGET, { ref: refA, kind: 'spec' });
    expect(files(runner.leftoversOn(keyA))).toEqual(['a.md']);
    expect(runner.leftoversOn(keyB)).toBeNull();
    expect(runner.leftovers()).toBeNull();
    expect(runner.settlingOn(keyB)).toBe(false);
  });

  it("a second change's failure keeps the first one's leftovers, each on its own change, and none is lost", async () => {
    const { runner, fake } = setup(() => 'error');
    fake.leftovers = left('a.md');
    await runner.run('Starting spec', seedSpec(), TARGET, { ref: refA, kind: 'spec' });
    fake.leftovers = left('b.md');
    await runner.run('Starting spec', seedSpec(), TARGET, { ref: refB, kind: 'spec' });
    expect(files(runner.leftoversOn(keyA))).toEqual(['a.md']);
    expect(files(runner.leftoversOn(keyB))).toEqual(['b.md']);
    // Discarding on A discards A's file against A's own snapshot, and B's stay offered.
    expect(await runner.discardAll([{ repo: 'commerce-docs', paths: ['a.md'] }], keyA)).toBe(true);
    expect(fake.sdlcDiscard).toHaveBeenCalledWith(WS('/ws/commerce-docs'), SNAPSHOT, ['a.md']);
    expect(runner.leftoversOn(keyA)).toBeNull();
    expect(files(runner.leftoversOn(keyB))).toEqual(['b.md']);
    runner.closeLeftovers(keyB);
    expect(runner.leftoversOn(keyB)).toBeNull();
  });

  it('two failed runs of no change are offered one after the other, the second never replacing the first', async () => {
    const { runner, fake } = setup(() => 'error');
    fake.leftovers = left('first.md');
    await runner.run('Running setup', seedSpec(), TARGET);
    fake.leftovers = left('second.md');
    await runner.run('Running setup', seedSpec(), TARGET);
    expect(files(runner.leftovers())).toEqual(['first.md']);
    runner.closeLeftovers();
    expect(files(runner.leftovers())).toEqual(['second.md']);
  });
});

describe("SdlcRunner shows a run's leftovers and settling only where it was started (F27)", () => {
  const target = { workspace: WORKSPACE, master: '/ws/commerce-docs' };
  const SCAN = {
    folder: '/ws',
    repos: ['commerce-docs', 'commerce-core'],
    master: { kind: 'one', repo: 'commerce-docs', committed: true },
    marker: { version: 1, systems: { commerce: { repos: ['commerce-core'] } } },
    master_folder: null,
    marker_error: null, no_repositories: false, setup_offered: true, add_offer: { kind: 'add' },
  };
  const keyA = changeRunKey({ workspace: '/ws', system: 'commerce', change: '2026-10-12-photos' });

  it("a new change's intent run settling on the home does not block Close on another change's page", async () => {
    const ctx = setup(() => 'warning');
    let exit!: (v: boolean) => void;
    ctx.fake.sdlcWaitRunExit.mockImplementationOnce(() => new Promise<boolean>((r) => (exit = r)));
    const p = ctx.runner.newChange(target, 'commerce', 'flag prices', 'full');
    await vi.waitFor(() => expect(ctx.fake.sdlcWaitRunExit).toHaveBeenCalled());
    // The home started it: it settles there, and nowhere else.
    expect(ctx.runner.settling()).toBe(true);
    expect(ctx.runner.settlingOn(keyA)).toBe(false);
    exit(true);
    await p;
  });

  it("a triage settling on the home does not block Close on a change's page", async () => {
    const ctx = setup(() => 'warning');
    ctx.fake.scan = SCAN;
    let exit!: (v: boolean) => void;
    ctx.fake.sdlcWaitRunExit.mockImplementationOnce(() => new Promise<boolean>((r) => (exit = r)));
    const p = ctx.runner.newChange(target, 'commerce', 'idea', 'decide');
    await vi.waitFor(() => expect(ctx.fake.sdlcWaitRunExit).toHaveBeenCalled());
    expect(ctx.runner.settling()).toBe(true);
    expect(ctx.runner.settlingOn(keyA)).toBe(false);
    exit(true);
    await p;
  });

  it("a failed triage's leftovers show on the home, where it was started, and not on a change's page", async () => {
    const ctx = setup(() => 'error');
    ctx.fake.scan = SCAN;
    ctx.fake.leftovers = { ...EMPTY, discardable: ['triage.md'] };
    const p = ctx.runner.newChange(target, 'commerce', 'idea', 'decide');
    await vi.waitFor(() => expect(ctx.runner.leftovers()).not.toBeNull());
    expect(ctx.runner.leftovers()?.flatMap((l) => l.data.discardable)).toEqual(['triage.md']);
    expect(ctx.runner.leftoversOn(keyA)).toBeNull();
    // A change page's discard or close never reaches the home's batch.
    expect(await ctx.runner.discardAll([{ repo: 'commerce-docs', paths: ['triage.md'] }], keyA)).toBe(true);
    ctx.runner.closeLeftovers(keyA);
    expect(ctx.fake.sdlcDiscard).not.toHaveBeenCalled();
    expect(ctx.runner.leftovers()).not.toBeNull();
    ctx.runner.closeLeftovers();
    await p;
  });
});

describe('SdlcRunner settles per run (F32)', () => {
  const target = { workspace: WORKSPACE, master: '/ws/commerce-docs' };
  // The change the plugin starts for the idea; its intent run belongs to it although the home started it.
  const refC = { workspace: '/ws', system: 'commerce', change: '2026-10-18-flag-prices' };

  it("a second run of change C cannot start while C's intent run settles, and starts once it has", async () => {
    const ctx = setup(() => 'warning');
    let exit!: (v: boolean) => void;
    ctx.fake.sdlcWaitRunExit.mockImplementationOnce(() => new Promise<boolean>((r) => (exit = r)));
    const started = ctx.runner.newChange(target, 'commerce', 'flag prices', 'full');
    await vi.waitFor(() => expect(ctx.fake.sdlcWaitRunExit).toHaveBeenCalled());
    // C's session view was closed (the stand-in lock keeps none), so only the intent run's settling can refuse the second run.
    const out = await ctx.runner.run('Starting spec', seedSpec(), TARGET, { ref: refC, kind: 'spec' });
    expect(out.state).toBe('error');
    expect(ctx.toasts.error).toHaveBeenCalledWith('Another task is already running.');
    expect(ctx.lock.runAgent).toHaveBeenCalledTimes(1);
    exit(true);
    await started;
    await ctx.runner.run('Starting spec', seedSpec(), TARGET, { ref: refC, kind: 'spec' });
    expect(ctx.lock.runAgent).toHaveBeenCalledTimes(2);
  });
});
