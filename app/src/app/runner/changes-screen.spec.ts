import type { TicketSettings } from '@bindings/TicketSettings';
import type { TicketStatus } from '@bindings/TicketStatus';
import type { TrackerSetup } from '@bindings/TrackerSetup';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, type Observable } from 'rxjs';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { RunSpec } from '@bindings/RunSpec';
import { render } from '../../testing/render';
import { ChangesMock, EMPTY_MOCK_ROOT, MOCK_ROOT } from '../lib/changes-mock';
import type { KataEvent } from '../lib/events';
import { previewFixture } from '../lib/mock';
import { provideKataChanges, type KataChangeRef, type KataChangesBackend, type KataTicketBackend } from './changes-backend';
import { KataChangesScreen } from './changes-screen';
import type { KataRunInfo, KataRunnerBackend } from './runner-backend';

/* The change screen against fake backends, every interaction through the DOM: what only this file can catch is the
 * template not calling the ViewModel, or the ViewModel calling the wrong backend method for an offer. */

function fakeChanges() {
  const mock = new ChangesMock();
  return {
    ready: vi.fn(async () => mock.ready()),
    repo: vi.fn(async (folder: string) => mock.repo(folder)),
    show: vi.fn(async (_root: string, _system: string, change: string) => mock.show(change)),
    set: vi.fn(async (_root: string, _system: string, change: string, action: Parameters<KataChangesBackend['set']>[3]) => mock.set(change, action)),
    check: vi.fn(async (_root: string, _system: string, change: string) => mock.check(change)),
    context: vi.fn(async (folder: string) => mock.context(folder)),
    diff: vi.fn(async (_root: string, _system: string, change: string) => mock.diff(change)),
    runSpec: vi.fn(async (root: string, request: HoshinRunRequest) => mock.runSpec(request, root)),
    delete: vi.fn(async (root: string, _system: string, change: string) => mock.delete(change, root)),
  } satisfies KataChangesBackend;
}

function fakeRunner(events: Subject<KataEvent>) {
  const runs: KataRunInfo[] = [];
  const changed = new Subject<void>();
  return {
    list: vi.fn(async () => [...runs]),
    changes: (): Observable<unknown> => changed,
    catalog: vi.fn(async () => []),
    validate: vi.fn(async () => [] as string[]),
    preview: vi.fn(async (spec: RunSpec) => previewFixture(spec)),
    start: vi.fn(async (spec: RunSpec) => {
      const run: KataRunInfo = { id: `r${runs.length + 1}`, name: spec.name, spec, startedAt: '2026-12-06T10:00:00Z', startedBy: null, state: 'running', exitCode: null };
      runs.unshift(run);
      return run;
    }),
    events: vi.fn(() => events.asObservable()),
    answer: vi.fn(async () => undefined),
    decide: vi.fn(async () => undefined),
    say: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
  } satisfies KataRunnerBackend;
}

const button = (c: ParentNode, name: string) =>
  [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.textContent ?? '').trim() === name)!;

/** Every run starts from its preview: wait for it, then press its start. */
async function startFromPreview(runner: ReturnType<typeof fakeRunner>, settle: () => Promise<void>) {
  await vi.waitFor(() => expect(runner.preview).toHaveBeenCalled());
  await settle();
  expect(runner.start).not.toHaveBeenCalled();
  button(document, 'Start run').click();
  await vi.waitFor(() => expect(runner.start).toHaveBeenCalled());
  await settle();
}

async function renderScreen(selected: KataChangeRef | null = null, folder: string | null = MOCK_ROOT) {
  const events = new Subject<KataEvent>();
  const backend = fakeChanges();
  const runner = fakeRunner(events);
  const onChangeSelected = vi.fn();
  const onFolderOpened = vi.fn();
  const r = await render(KataChangesScreen, {}, [
    provideKataChanges({ backend, runner, host: { folder: signal(folder), selected: signal(selected), onChangeSelected, onFolderOpened } }),
  ]);
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await r.fixture.whenStable();
      r.fixture.detectChanges();
    }
  };
  await settle();
  return { ...r, settle, events, backend, runner, onChangeSelected, onFolderOpened };
}

describe('KataChangesScreen', () => {
  beforeEach(() => localStorage.clear());

  it('opens a typed folder and lists its changes with their stages', async () => {
    const { container, settle, backend, onFolderOpened } = await renderScreen(null, null);
    expect(container.querySelector('[data-change-row]')).toBeNull();

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Repository folder"]')!;
    input.value = '/work/shop/src';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    container.querySelector<HTMLButtonElement>('[data-open-folder]')!.click();
    await settle();

    expect(onFolderOpened).toHaveBeenCalledWith('/work/shop/src');
    expect(backend.repo).toHaveBeenCalledWith('/work/shop/src');
    const rows = [...container.querySelectorAll('[data-change-row]')].map((r) => r.textContent ?? '');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('Intent draft');
    expect(rows[1]).toContain('2/2 tasks');
  });

  it('accepts a draft intent through the library, and shows what it offers next', async () => {
    const { container, settle, backend, onChangeSelected } = await renderScreen();
    (container.querySelector('[data-change-row]') as HTMLElement).click();
    await settle();
    expect(onChangeSelected).toHaveBeenCalledWith({ system: 'shop', change: 'keep-basket' });
    expect(container.querySelector('[data-stage]')?.textContent).toContain('Intent draft');

    container.querySelector<HTMLButtonElement>('[data-action="acceptIntent"]')!.click();
    await vi.waitFor(() => expect(backend.set).toHaveBeenCalledWith(MOCK_ROOT, 'shop', 'keep-basket', 'acceptIntent'));
    await settle();
    await vi.waitFor(() => expect(container.querySelector('[data-action="writeSpec"]')).not.toBeNull());
    expect(container.querySelector('[data-stage]')?.textContent).toContain('Ready for spec');
  });

  it('starts a revision only with feedback, and runs the run-spec the library composed', async () => {
    const { container, settle, backend, runner } = await renderScreen({ system: 'shop', change: 'keep-basket' });
    const revise = container.querySelector<HTMLButtonElement>('[data-action="reviseIntent"]')!;
    expect(revise.disabled).toBe(true);

    const note = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note for the next action"]')!;
    note.value = 'Say how long the basket is kept.';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(revise.disabled).toBe(false);
    revise.click();

    await startFromPreview(runner, settle);
    expect(backend.runSpec).toHaveBeenCalledWith(MOCK_ROOT, {
      kind: 'change',
      system: 'shop',
      change: 'keep-basket',
      action: 'reviseIntent',
      note: 'Say how long the basket is kept.',
    });
    expect(vi.mocked(runner.start).mock.calls[0][0].name).toBe('hoshin/shop/keep-basket/reviseIntent');
  });

  it('follows the build run: offers nothing while it works, and reads the log again', async () => {
    const { container, settle, backend, runner, events } = await renderScreen({ system: 'shop', change: 'greet-by-name' });

    button(container, 'Build').click();
    await settle();
    expect(container.querySelectorAll('[data-task]')).toHaveLength(2);

    container.querySelector<HTMLButtonElement>('[data-action="build"]')!.click();
    await startFromPreview(runner, settle);
    await vi.waitFor(() => expect(runner.events).toHaveBeenCalledWith('r1'));
    expect(container.querySelector('[data-action]')).toBeNull();

    const reads = backend.show.mock.calls.length;
    events.next({ type: 'tool.result', id: 't1', is_error: false, output: 'logged T3' } as unknown as KataEvent);
    await vi.waitFor(() => expect(backend.show.mock.calls.length).toBeGreaterThan(reads), { timeout: 2000 });

    events.next({ type: 'run.completed', exit_code: 0 } as unknown as KataEvent);
    await settle();
    await vi.waitFor(() => expect(container.querySelector('[data-action="review"]')).not.toBeNull());
  });

  it('shows the accepted plan on its own tab', async () => {
    const { container, settle } = await renderScreen({ system: 'shop', change: 'greet-by-name' });
    button(container, 'Plan').click();
    await settle();
    expect(container.textContent).toContain('Header reads the visitor');
    expect(container.textContent).not.toContain('No plan yet.');
  });

  it('runs the checks and lists their problems', async () => {
    const { container, settle, backend } = await renderScreen({ system: 'shop', change: 'greet-by-name' });
    container.querySelector<HTMLButtonElement>('[data-pane-checks]')!.click();
    await settle();
    container.querySelector<HTMLButtonElement>('[data-run-checks]')!.click();
    await vi.waitFor(() => expect(backend.check).toHaveBeenCalledWith(MOCK_ROOT, 'shop', 'greet-by-name'));
    await settle();
    expect(container.querySelectorAll('[data-check]')).toHaveLength(3);
    expect(container.textContent).toContain('R1.1 has no passing test result');
  });

  it('starts a new change from its description', async () => {
    const { container, settle, backend, runner } = await renderScreen();
    container.querySelector<HTMLButtonElement>('[data-new-change]')!.click();
    await settle();
    const text = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="What the change is for"]')!;
    text.value = 'Let visitors pick a language.';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    container.querySelector<HTMLButtonElement>('[data-start-new-change]')!.click();
    await startFromPreview(runner, settle);
    expect(backend.runSpec).toHaveBeenCalledWith(MOCK_ROOT, { kind: 'newChange', system: 'shop', description: 'Let visitors pick a language.' });
  });

  it('opens on the step the change is at, with the pipeline marked', async () => {
    const { container } = await renderScreen({ system: 'shop', change: 'greet-by-name' });
    const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')];
    expect(tabs.map((t) => (t.textContent ?? '').replace(/\s+/g, ' ').trim())).toEqual(['Conversation', 'Intent', 'Spec', 'Plan', 'Build', 'Review']);
    expect(tabs.find((t) => t.getAttribute('aria-selected') === 'true')?.textContent).toContain('Review');
    expect(tabs[1].className).toContain('kc-tab--done');
    expect(tabs[5].className).toContain('kc-tab--current');
  });

  it('browses the knowledge base: every file of the context folder, and the policies', async () => {
    const { container, settle, backend } = await renderScreen();
    expect(backend.context).toHaveBeenCalledWith(MOCK_ROOT);
    const files = [...container.querySelectorAll('[data-context-file]')].map((f) => (f.textContent ?? '').trim());
    expect(files).toEqual([
      'overview.md',
      'rules.md',
      'capabilities.md',
      'data-and-concepts.md',
      'integrations.md',
      'constraints-and-gaps.md',
      'workflows.md',
      'screenshots/home.png',
    ]);
    (container.querySelectorAll<HTMLButtonElement>('[data-context-file]')[1]).click();
    await settle();
    expect(container.querySelector('main')?.textContent).toContain('C2 A price shown is the price charged.');
    expect(container.querySelector('[data-freshness]')?.textContent).toContain('4 commits behind');

    container.querySelector<HTMLButtonElement>('[data-policies]')!.click();
    await settle();
    expect(container.querySelector('main')?.textContent).toContain('Pricing');

    container.querySelector<HTMLButtonElement>('[data-context-repo]')!.click();
    await settle();
    expect(container.querySelectorAll('[data-context-file]')).toHaveLength(0);
  });

  it("shows a task's changed files and a finding's line in the one pane", async () => {
    const { container, settle, backend } = await renderScreen({ system: 'shop', change: 'greet-by-name' });
    button(container, 'Build').click();
    await settle();
    container.querySelector<HTMLButtonElement>('button[aria-label="Changed files of T2"]')!.click();
    await vi.waitFor(() => expect(backend.diff).toHaveBeenCalledWith(MOCK_ROOT, 'shop', 'greet-by-name'));
    await settle();
    expect([...container.querySelectorAll('[data-file]')].map((f) => f.textContent)).toEqual([expect.stringContaining('src/header.ts')]);
    expect(container.querySelectorAll('[data-pane]')).toHaveLength(1);

    button(container, 'Review').click();
    await settle();
    container.querySelector<HTMLButtonElement>('button[aria-label="Show src/header.ts:12"]')!.click();
    await settle();
    expect(container.querySelector('.kc-diff__line--hit')?.textContent).toContain('F1: the greeting string');

    container.querySelector<HTMLButtonElement>('[data-pane-expand]')!.click();
    await settle();
    expect(container.querySelector('.kc')?.className).toContain('kc--full');
    container.querySelector<HTMLButtonElement>('[data-pane-move]')!.click();
    await settle();
    expect(container.querySelector('.kc')?.className).toContain('kc--bottom');
    container.querySelector<HTMLButtonElement>('[data-pane-close]')!.click();
    await settle();
    expect(container.querySelector('[data-pane]')).toBeNull();
  });

  it('lists every run in the agent manager and opens one on its change', async () => {
    const { container, settle, runner } = await renderScreen({ system: 'shop', change: 'keep-basket' });
    container.querySelector<HTMLButtonElement>('[data-action="acceptIntent"]')!.click();
    await settle();
    await vi.waitFor(() => expect(container.querySelector('[data-action="writeSpec"]')).not.toBeNull());
    container.querySelector<HTMLButtonElement>('[data-action="writeSpec"]')!.click();
    await startFromPreview(runner, settle);

    container.querySelector<HTMLButtonElement>('[data-agents]')!.click();
    await settle();
    const runs = container.querySelectorAll<HTMLButtonElement>('[data-agent-list] button');
    expect(runs).toHaveLength(1);
    expect(runs[0].textContent).toContain('Save the basket between visits');
    runs[0].click();
    await settle();
    expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Conversation');
    expect(container.querySelector('app-observe-pane')).not.toBeNull();
  });

  it('offers Build context for a new repository with no systems, runs it, and follows its events', async () => {
    const { container, settle, backend, runner, events } = await renderScreen(null, EMPTY_MOCK_ROOT);
    expect(container.querySelector('[data-no-systems]')).not.toBeNull();
    expect(container.querySelector('[data-build-context]')?.textContent).toContain('Build context');
    expect(container.querySelector('[data-build-context-primary]')?.textContent).toContain('Build context');

    container.querySelector<HTMLButtonElement>('[data-build-context-primary]')!.click();
    await settle();
    const input = container.querySelector<HTMLInputElement>('input[aria-label="System name"]')!;
    expect(input.value).toBe('empty');

    input.value = 'payments';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    container.querySelector<HTMLButtonElement>('[data-start-build-context]')!.click();

    await startFromPreview(runner, settle);
    expect(backend.runSpec).toHaveBeenCalledWith(EMPTY_MOCK_ROOT, { kind: 'context', system: 'payments' });
    expect(vi.mocked(runner.start).mock.calls[0][0].name).toBe('hoshin/payments/context');
    await vi.waitFor(() => expect(runner.events).toHaveBeenCalledWith('r1'));
    expect(container.querySelector('app-observe-pane')).not.toBeNull();
    expect(container.querySelector('[data-cancel-run]')).not.toBeNull();

    const repoReads = backend.repo.mock.calls.length;
    events.next({ type: 'run.completed', exit_code: 0 } as unknown as KataEvent);
    await vi.waitFor(() => expect(backend.repo.mock.calls.length).toBeGreaterThan(repoReads));

    container.querySelector<HTMLButtonElement>('[data-agents]')!.click();
    await settle();
    const runBtn = container.querySelector<HTMLButtonElement>('[data-agent-list] button')!;
    expect(runBtn.disabled).toBe(false);
    expect(runBtn.textContent).toContain('hoshin/payments/context');
    runBtn.click();
    await settle();
    expect(container.querySelector('app-observe-pane')).not.toBeNull();
  });

  it('labels the context action Build context when a system has no context yet', async () => {
    const events = new Subject<KataEvent>();
    const backend = fakeChanges();
    backend.repo.mockResolvedValue({
      root: MOCK_ROOT,
      branch: 'main',
      systems: [{ name: 'shop', contexts: [], changes: [] }],
    });
    backend.context.mockResolvedValue([{ system: 'shop', policies: null, repositories: [] }]);
    const runner = fakeRunner(events);
    const r = await render(KataChangesScreen, {}, [
      provideKataChanges({ backend, runner, host: { folder: signal(MOCK_ROOT), selected: signal(null) } }),
    ]);
    for (let i = 0; i < 3; i++) {
      await r.fixture.whenStable();
      r.fixture.detectChanges();
    }

    const ctxBtn = r.container.querySelector<HTMLButtonElement>('[data-context]')!;
    expect(ctxBtn.textContent).toContain('Build context');
    ctxBtn.click();
    await startFromPreview(runner, async () => {
      for (let i = 0; i < 3; i++) {
        await r.fixture.whenStable();
        r.fixture.detectChanges();
      }
    });
    expect(backend.runSpec).toHaveBeenCalledWith(MOCK_ROOT, { kind: 'context', system: 'shop' });
    expect(r.container.querySelector('app-observe-pane')).not.toBeNull();
  });

  it('folds each sidebar section, and expands or collapses them all', async () => {
    const { container, settle } = await renderScreen();
    const folds = () => [...container.querySelectorAll<HTMLButtonElement>('[data-fold]')];
    expect(folds().every((b) => b.getAttribute('aria-expanded') === 'true')).toBe(true);

    const changes = folds().find((b) => (b.textContent ?? '').includes('Changes'))!;
    changes.click();
    await settle();
    expect(container.querySelector('[data-change-row]')).toBeNull();
    expect(container.querySelector('[data-context-file]')).not.toBeNull();

    container.querySelector<HTMLButtonElement>('[data-collapse-all]')!.click();
    await settle();
    expect(folds().every((b) => b.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(container.querySelector('[data-context-file]')).toBeNull();

    container.querySelector<HTMLButtonElement>('[data-expand-all]')!.click();
    await settle();
    expect(folds().every((b) => b.getAttribute('aria-expanded') === 'true')).toBe(true);
    expect(container.querySelectorAll('[data-change-row]')).toHaveLength(3);
    expect(container.querySelector('[data-context-file]')).not.toBeNull();
  });

  it('hides the completed changes and shows them again, keeping the choice', async () => {
    const first = await renderScreen();
    const titles = () => [...first.container.querySelectorAll('[data-change-row]')].map((r) => r.textContent ?? '');
    expect(titles().some((t) => t.includes('Show prices with tax'))).toBe(true);

    first.container.querySelector<HTMLButtonElement>('[data-hide-completed]')!.click();
    await first.settle();
    expect(titles()).toHaveLength(2);
    expect(titles().some((t) => t.includes('Show prices with tax'))).toBe(false);
    expect(first.container.querySelector('[data-show-completed]')?.textContent).toContain('Show 1 completed');
    first.fixture.destroy();
    TestBed.resetTestingModule();

    const again = await renderScreen();
    expect(again.container.querySelectorAll('[data-change-row]')).toHaveLength(2);
    again.container.querySelector<HTMLButtonElement>('[data-show-completed]')!.click();
    await again.settle();
    expect(again.container.querySelectorAll('[data-change-row]')).toHaveLength(3);
  });

  it('deletes only a change whose build has not started, after a confirm', async () => {
    const { container, settle, backend } = await renderScreen({ system: 'shop', change: 'keep-basket' });
    const deletes = [...container.querySelectorAll<HTMLButtonElement>('[data-delete-change]')];
    expect(deletes.map((b) => b.getAttribute('aria-label'))).toEqual(['Delete change Save the basket between visits']);

    deletes[0].click();
    await settle();
    button(document, 'Cancel').click();
    await settle();
    expect(backend.delete).not.toHaveBeenCalled();

    container.querySelector<HTMLButtonElement>('[data-delete-change]')!.click();
    await settle();
    button(document, 'Delete change').click();
    await vi.waitFor(() => expect(backend.delete).toHaveBeenCalledWith(MOCK_ROOT, 'shop', 'keep-basket'));
    await settle();
    await vi.waitFor(() => expect(container.querySelectorAll('[data-change-row]')).toHaveLength(2));
    expect(container.querySelector('[data-delete-change]')).toBeNull();
  });

  it('offers no delete when the host cannot delete', async () => {
    const events = new Subject<KataEvent>();
    const { delete: _gone, ...backend } = fakeChanges();
    const r = await render(KataChangesScreen, {}, [
      provideKataChanges({ backend, runner: fakeRunner(events), host: { folder: signal(MOCK_ROOT), selected: signal(null) } }),
    ]);
    for (let i = 0; i < 3; i++) {
      await r.fixture.whenStable();
      r.fixture.detectChanges();
    }
    expect(r.container.querySelectorAll('[data-change-row]')).toHaveLength(3);
    expect(r.container.querySelector('[data-delete-change]')).toBeNull();
  });
});

describe('KataChangesScreen with Jira', () => {
  beforeEach(() => localStorage.clear());

  async function renderJira(enabled: boolean, selected: KataChangeRef | null = null) {
    const mock = new ChangesMock();
    const jira = {
      status: vi.fn(async (root: string) => mock.ticketStatus(root, enabled)),
      ticket: vi.fn(async (_root: string, _system: string, key: string) => mock.ticket(key, enabled)),
      moves: vi.fn(async (_root: string, _system: string, key: string) => mock.moves(key, enabled)),
      move: vi.fn(async (_root: string, _system: string, key: string, t: string) => mock.move(key, t, enabled)),
    } satisfies KataTicketBackend;
    const backend = { ...fakeChanges(), runSpec: vi.fn(async (root: string, request: HoshinRunRequest) => mock.runSpec(request, root, enabled)), tickets: jira };
    const runner = fakeRunner(new Subject<KataEvent>());
    const openUrl = vi.fn();
    const r = await render(KataChangesScreen, {}, [
      provideKataChanges({ backend, runner, host: { folder: signal(MOCK_ROOT), selected: signal(selected), openUrl } }),
    ]);
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await r.fixture.whenStable();
        r.fixture.detectChanges();
      }
    };
    await settle();
    return { ...r, settle, backend, jira, runner, openUrl };
  }

  it('shows the change page with the ticket, its status and a link [2026-12-10-jira-tickets/R5.2]', async () => {
    const { container, settle, openUrl } = await renderJira(true, { system: 'shop', change: 'greet-by-name' });
    await vi.waitFor(() => expect(container.querySelector('[data-ticket-status]')).not.toBeNull());
    await settle();
    expect(container.querySelector('[data-ticket]')?.textContent).toContain('SHOP-12');
    expect(container.querySelector('[data-ticket-status]')?.textContent).toContain('In Progress');
    container.querySelector<HTMLButtonElement>('[data-open-ticket]')!.click();
    expect(openUrl).toHaveBeenCalledWith('https://shop.atlassian.net/browse/SHOP-12');
  });

  it('lists the moves Jira offers and moves the ticket with the one picked [2026-12-10-jira-tickets/R6.1]', async () => {
    const { container, settle, jira } = await renderJira(true, { system: 'shop', change: 'greet-by-name' });
    await vi.waitFor(() => expect(container.querySelector('[data-move-ticket]')).not.toBeNull());
    container.querySelector<HTMLButtonElement>('[data-move-ticket]')!.click();
    await vi.waitFor(() => expect(container.querySelectorAll('[data-move]').length).toBe(2));
    await settle();
    const moves = [...container.querySelectorAll('[data-move]')].map((b) => b.getAttribute('aria-label'));
    expect(moves).toEqual(['Move to In Review (Start review)', 'Move to Done']);
    container.querySelector<HTMLButtonElement>('[aria-label="Move to In Review (Start review)"]')!.click();
    await vi.waitFor(() => expect(jira.move).toHaveBeenCalledWith(MOCK_ROOT, 'shop', 'SHOP-12', '21'));
    await vi.waitFor(() => expect(container.querySelector('[data-ticket-status]')?.textContent).toContain('In Review'));
    expect(container.querySelector('[data-moves]')).toBeNull();
  });

  it('starts a new change from a ticket the engineer looked up [2026-12-10-jira-tickets/R3.1]', async () => {
    const { container, settle, backend, jira, runner } = await renderJira(true);
    await vi.waitFor(() => expect(jira.status).toHaveBeenCalled());
    container.querySelector<HTMLButtonElement>('[data-new-change]')!.click();
    await settle();
    const start = container.querySelector<HTMLButtonElement>('[data-start-new-change]')!;
    expect(start.disabled).toBe(true);
    const ticket = container.querySelector<HTMLInputElement>('input[aria-label="Ticket"]')!;
    ticket.value = 'shop-7';
    ticket.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    container.querySelector<HTMLButtonElement>('[data-look-up-ticket]')!.click();
    await vi.waitFor(() => expect(container.querySelector('[data-ticket-preview]')?.textContent).toContain('Export orders to CSV'));
    await settle();
    expect(container.querySelector<HTMLButtonElement>('[data-start-new-change]')!.disabled).toBe(false);
    container.querySelector<HTMLButtonElement>('[data-start-new-change]')!.click();
    await vi.waitFor(() =>
      expect(backend.runSpec).toHaveBeenCalledWith(MOCK_ROOT, { kind: 'newChange', system: 'shop', description: '', ticket: 'shop-7' }),
    );
    await vi.waitFor(() => expect(runner.preview).toHaveBeenCalled());
  });

  it('gives a system its Jira site for the first time from the settings [2026-12-10-jira-tickets/R1.4]', async () => {
    const mock = new ChangesMock();
    let status: TicketStatus = { enabled: true, systems: [], unconfigured: ['shop'], problems: [] };
    const jira = {
      status: vi.fn(async () => status),
      ticket: vi.fn(),
      moves: vi.fn(),
      move: vi.fn(),
      settings: vi.fn(async () => ({ enabled: true, jiraEmail: 'dev@shop.test' })),
      saveSettings: vi.fn(async (s: TicketSettings) => s),
      saveToken: vi.fn(async () => undefined),
      saveSetup: vi.fn(async (root: string, system: string, setup: TrackerSetup) => {
        status = mock.saveSetup(root, system, setup, true);
        status = { ...status, systems: status.systems.filter((x) => x.system === system), unconfigured: [] };
        return status;
      }),
    } satisfies KataTicketBackend;
    const backend = { ...fakeChanges(), tickets: jira };
    const r = await render(KataChangesScreen, {}, [
      provideKataChanges({ backend, runner: fakeRunner(new Subject<KataEvent>()), host: { folder: signal(MOCK_ROOT), selected: signal(null) } }),
    ]);
    await vi.waitFor(() => expect(jira.status).toHaveBeenCalled());
    await r.fixture.whenStable();
    r.container.querySelector<HTMLButtonElement>('[data-ticket-settings]')!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-tracker-site]')).not.toBeNull());
    const type = (selector: string, value: string) => {
      const input = document.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    expect(document.querySelector('[data-tracker-site]')?.textContent).toContain('no tracker yet');
    type('[aria-label="Jira site for shop"]', 'https://shop.atlassian.net/');
    type('[aria-label="Project key for shop"]', 'shop');
    type('[aria-label="Token for shop"]', 's3cret');
    document.querySelector<HTMLButtonElement>('[data-ticket-save]')!.click();
    await vi.waitFor(() =>
      expect(jira.saveSetup).toHaveBeenCalledWith(MOCK_ROOT, 'shop', { tracker: 'jira', host: 'https://shop.atlassian.net/', project: 'shop' }),
    );
    await vi.waitFor(() => expect(jira.saveToken).toHaveBeenCalledWith('jira', 'https://shop.atlassian.net', 's3cret'));
  });

  it('shows nothing of Jira while it is switched off [2026-12-10-jira-tickets/R7.2]', async () => {
    const { container, settle, jira } = await renderJira(false, { system: 'shop', change: 'greet-by-name' });
    await vi.waitFor(() => expect(jira.status).toHaveBeenCalled());
    await settle();
    expect(container.querySelector('[data-ticket]')).toBeNull();
    expect(container.querySelector('[data-move-ticket]')).toBeNull();
    expect(jira.ticket).not.toHaveBeenCalled();
    container.querySelector<HTMLButtonElement>('[data-new-change]')!.click();
    await settle();
    expect(container.querySelector('[data-new-ticket]')).toBeNull();
  });
});

describe('KataChangesScreen with a GitHub project', () => {
  beforeEach(() => localStorage.clear());

  const GITHUB: TrackerSetup = { tracker: 'github', host: 'https://github.com', owner: 'acme', number: 3, repository: 'acme/shop', statusField: null };

  it('chooses GitHub for a system and saves its project and token [2026-12-11-github-project-tickets/R6.3]', async () => {
    let status: TicketStatus = {
      enabled: true,
      systems: [{ system: 'shop', setup: { tracker: 'jira', host: 'https://shop.atlassian.net', project: 'SHOP' }, hasToken: true }],
      unconfigured: [],
      problems: [],
    };
    const tickets = {
      status: vi.fn(async () => status),
      ticket: vi.fn(),
      moves: vi.fn(),
      move: vi.fn(),
      settings: vi.fn(async () => ({ enabled: true, jiraEmail: null })),
      saveSettings: vi.fn(async (s: TicketSettings) => s),
      saveToken: vi.fn(async () => undefined),
      saveSetup: vi.fn(async (_root: string, system: string, setup: TrackerSetup) => {
        status = { ...status, systems: [{ system, setup: { ...setup, host: 'https://github.com' }, hasToken: false }] };
        return status;
      }),
    } satisfies KataTicketBackend;
    const r = await render(KataChangesScreen, {}, [
      provideKataChanges({ backend: { ...fakeChanges(), tickets }, runner: fakeRunner(new Subject<KataEvent>()), host: { folder: signal(MOCK_ROOT), selected: signal(null) } }),
    ]);
    await vi.waitFor(() => expect(tickets.status).toHaveBeenCalled());
    await r.fixture.whenStable();
    r.container.querySelector<HTMLButtonElement>('[data-ticket-settings]')!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-tracker-github]')).not.toBeNull());
    expect(document.querySelector('[data-tracker-jira]')?.getAttribute('aria-pressed')).toBe('true');
    document.querySelector<HTMLButtonElement>('[data-tracker-github]')!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-github-owner]')).not.toBeNull());
    expect(document.querySelector('[data-jira-host]')).toBeNull();
    expect(document.querySelector('[data-tracker-replaces]')?.textContent).toContain('replaces this system\'s Jira setup');
    const type = (selector: string, value: string) => {
      const input = document.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    type('[data-github-owner]', 'acme');
    type('[data-github-number]', '3');
    type('[data-github-repository]', 'acme/shop');
    type('[aria-label="Token for shop"]', 'ghp_s3cret');
    document.querySelector<HTMLButtonElement>('[data-ticket-save]')!.click();
    await vi.waitFor(() =>
      expect(tickets.saveSetup).toHaveBeenCalledWith(MOCK_ROOT, 'shop', {
        tracker: 'github',
        host: '',
        owner: 'acme',
        number: 3,
        repository: 'acme/shop',
        statusField: null,
      }),
    );
    await vi.waitFor(() => expect(tickets.saveToken).toHaveBeenCalledWith('github', 'https://github.com', 'ghp_s3cret'));
  });

  it('shows the issue, its Status and the other statuses to move to [2026-12-11-github-project-tickets/R6.4]', async () => {
    const issue = {
      tracker: 'github' as const,
      key: 'acme/shop#12',
      summary: 'Greet visitors by name',
      description: '',
      issueType: null,
      status: 'In Progress',
      inProject: true,
      url: 'https://github.com/acme/shop/issues/12',
      fields: [],
    };
    const tickets = {
      status: vi.fn(async (): Promise<TicketStatus> => ({ enabled: true, systems: [{ system: 'shop', setup: GITHUB, hasToken: true }], unconfigured: [], problems: [] })),
      ticket: vi.fn(async () => issue),
      moves: vi.fn(async () => [
        { id: 'opt-todo', name: 'Todo', to: 'Todo', label: '→ Todo' },
        { id: 'opt-done', name: 'Done', to: 'Done', label: '→ Done' },
      ]),
      move: vi.fn(async () => ({ ...issue, status: 'Done' })),
    } satisfies KataTicketBackend;
    const openUrl = vi.fn();
    const show = vi.fn(async (_root: string, system: string, change: string) => {
      const view = await new ChangesMock().show(change);
      return { ...view, row: { ...view.row, system }, intent: { ...view.intent, ticket: 'acme/shop#12' } };
    });
    const r = await render(KataChangesScreen, {}, [
      provideKataChanges({
        backend: { ...fakeChanges(), show, tickets },
        runner: fakeRunner(new Subject<KataEvent>()),
        host: { folder: signal(MOCK_ROOT), selected: signal({ system: 'shop', change: 'greet-by-name' }), openUrl },
      }),
    ]);
    await vi.waitFor(() => expect(r.container.querySelector('[data-ticket-status]')).not.toBeNull());
    expect(r.container.querySelector('[data-ticket]')?.textContent).toContain('acme/shop#12');
    expect(r.container.querySelector('[data-ticket-status]')?.textContent).toContain('In Progress');
    expect(r.container.querySelector('[data-open-ticket]')?.getAttribute('aria-label')).toBe('Open acme/shop#12 in GitHub');
    r.container.querySelector<HTMLButtonElement>('[data-move-ticket]')!.click();
    await vi.waitFor(() => expect(r.container.querySelectorAll('[data-move]').length).toBe(2));
    expect([...r.container.querySelectorAll('[data-move]')].map((b) => b.getAttribute('aria-label'))).toEqual(['Move to Todo', 'Move to Done']);
    r.container.querySelector<HTMLButtonElement>('[aria-label="Move to Done"]')!.click();
    await vi.waitFor(() => expect(tickets.move).toHaveBeenCalledWith(MOCK_ROOT, 'shop', 'acme/shop#12', 'opt-done'));
  });
});
