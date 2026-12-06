import { signal } from '@angular/core';
import { Subject, type Observable } from 'rxjs';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { RunSpec } from '@bindings/RunSpec';
import { render } from '../../testing/render';
import { ChangesMock, MOCK_ROOT } from '../lib/changes-mock';
import type { KataEvent } from '../lib/events';
import { previewFixture } from '../lib/mock';
import { provideKataChanges, type KataChangeRef, type KataChangesBackend } from './changes-backend';
import { KataChangesScreen } from './changes-screen';
import type { KataRunInfo, KataRunnerBackend } from './runner-backend';

/* The change screen against fake backends, every interaction through the DOM: what only this file can catch is the
 * template not calling the ViewModel, or the ViewModel calling the wrong backend method for an offer. */

function fakeChanges() {
  const mock = new ChangesMock();
  return {
    ready: vi.fn(async () => mock.ready()),
    repo: vi.fn(async () => mock.repo()),
    show: vi.fn(async (_root: string, _system: string, change: string) => mock.show(change)),
    set: vi.fn(async (_root: string, _system: string, change: string, action: Parameters<KataChangesBackend['set']>[3]) => mock.set(change, action)),
    check: vi.fn(async (_root: string, _system: string, change: string) => mock.check(change)),
    runSpec: vi.fn(async (_root: string, request: HoshinRunRequest) => mock.runSpec(request)),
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
    expect(rows).toHaveLength(2);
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

    await vi.waitFor(() => expect(runner.start).toHaveBeenCalled());
    expect(backend.runSpec).toHaveBeenCalledWith(MOCK_ROOT, {
      kind: 'change',
      system: 'shop',
      change: 'keep-basket',
      action: 'reviseIntent',
      note: 'Say how long the basket is kept.',
    });
    expect(vi.mocked(runner.start).mock.calls[0][0].name).toBe('hoshin/shop/keep-basket/reviseIntent');
  });

  it('follows the build run: offers nothing while it works, approves its plan, and reads the log again', async () => {
    const { container, settle, backend, runner, events } = await renderScreen({ system: 'shop', change: 'greet-by-name' });
    expect(container.querySelectorAll('[data-task]')).toHaveLength(2);

    container.querySelector<HTMLButtonElement>('[data-action="build"]')!.click();
    await vi.waitFor(() => expect(runner.start).toHaveBeenCalled());
    await settle();
    await vi.waitFor(() => expect(runner.events).toHaveBeenCalledWith('r1'));
    expect(container.querySelector('[data-action]')).toBeNull();

    events.next({ type: 'permission.requested', id: 'p1', tool: 'ExitPlanMode', input_summary: JSON.stringify({ plan: '## Plan\n\n1. T3 translate' }) } as KataEvent);
    await settle();
    expect(container.textContent).toContain('T3 translate');
    button(container, 'Approve plan').click();
    await vi.waitFor(() => expect(runner.decide).toHaveBeenCalledWith('r1', 'p1', true, null));

    const reads = backend.show.mock.calls.length;
    events.next({ type: 'tool.result', id: 't1', is_error: false, output: 'logged T3' } as unknown as KataEvent);
    await vi.waitFor(() => expect(backend.show.mock.calls.length).toBeGreaterThan(reads), { timeout: 2000 });

    events.next({ type: 'run.completed', exit_code: 0 } as unknown as KataEvent);
    await settle();
    await vi.waitFor(() => expect(container.querySelector('[data-action="review"]')).not.toBeNull());
  });

  it('runs the checks and lists their problems', async () => {
    const { container, settle, backend } = await renderScreen({ system: 'shop', change: 'greet-by-name' });
    button(container, 'Checks').click();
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
    await vi.waitFor(() => expect(runner.start).toHaveBeenCalled());
    expect(backend.runSpec).toHaveBeenCalledWith(MOCK_ROOT, { kind: 'newChange', system: 'shop', description: 'Let visitors pick a language.' });
  });
});
