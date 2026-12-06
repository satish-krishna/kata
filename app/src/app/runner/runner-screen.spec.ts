import { signal } from '@angular/core';
import { NEVER, Subject, type Observable } from 'rxjs';
import type { RunSpec } from '@bindings/RunSpec';
import { render } from '../../testing/render';
import type { KataEvent } from '../lib/events';
import { previewFixture } from '../lib/mock';
import { defaultSpec } from '../lib/spec';
import { provideKataRunner, type KataRunInfo, type KataRunnerBackend } from './runner-backend';
import { KataRunnerScreen } from './runner-screen';

/* The screen against a fake backend: what only this file can catch is the template not calling the ViewModel, or the
 * ViewModel calling the wrong backend method with the wrong run. Every interaction goes through the DOM. */

const RUN: KataRunInfo = {
  id: 'r1',
  name: 'triage-flaky-test',
  spec: { ...defaultSpec(), name: 'triage-flaky-test' },
  startedAt: '2026-12-05T10:00:00Z',
  startedBy: 'Alex',
  state: 'running',
  exitCode: null,
};

function fakeBackend(events: Subject<KataEvent>, over: Partial<KataRunnerBackend> = {}) {
  const backend = {
    list: vi.fn(async () => [RUN]),
    changes: (): Observable<unknown> => NEVER,
    catalog: vi.fn(async () => []),
    validate: vi.fn(async () => [] as string[]),
    preview: vi.fn(async (spec: RunSpec) => previewFixture(spec)),
    start: vi.fn(async () => RUN),
    events: vi.fn(() => events.asObservable()),
    answer: vi.fn(async () => undefined),
    decide: vi.fn(async () => undefined),
    say: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    ...over,
  } satisfies KataRunnerBackend;
  return backend;
}

const button = (c: ParentNode, name: string) =>
  [...c.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.textContent ?? '').trim() === name)!;

async function renderScreen(backend: KataRunnerBackend, selected: string | null = null) {
  const onRunSelected = vi.fn();
  const r = await render(KataRunnerScreen, {}, [
    provideKataRunner({ backend, host: { selectedRunId: signal(selected), onRunSelected }, defaultWorkdir: '/work' }),
  ]);
  const settle = async () => {
    await r.fixture.whenStable();
    r.fixture.detectChanges();
  };
  await settle();
  return { ...r, settle, onRunSelected };
}

describe('KataRunnerScreen', () => {
  it('lists the backend runs and follows the picked one', async () => {
    const events = new Subject<KataEvent>();
    const backend = fakeBackend(events);
    const { container, settle, onRunSelected } = await renderScreen(backend);

    const row = container.querySelector<HTMLElement>('[data-run-row]');
    expect(row?.textContent).toContain('triage-flaky-test');
    row!.click();
    await settle();

    expect(onRunSelected).toHaveBeenCalledWith('r1');
    expect(backend.events).toHaveBeenCalledWith('r1');
    events.next({ type: 'assistant.text', text: 'Reading the test' } as KataEvent);
    await settle();
    expect(container.textContent).toContain('Reading the test');
  });

  it("answers an ask_user question through the backend, for the run on screen", async () => {
    const events = new Subject<KataEvent>();
    const backend = fakeBackend(events);
    const { container, settle } = await renderScreen(backend, 'r1');

    events.next({
      type: 'ask.requested',
      id: 'q1',
      questions: [{ kind: 'text', header: 'scope', question: 'Fix or isolate?', optional: false }],
    } as unknown as KataEvent);
    await settle();

    const input = container.querySelector<HTMLInputElement>('input[hlmQuestionnaireInput]')!;
    input.value = 'isolate';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    button(container, 'Send answer · resume').click();
    await settle();

    await vi.waitFor(() => expect(backend.answer).toHaveBeenCalledWith('r1', 'q1', [['isolate']]));
  });

  it('decides an approve_tool check through the backend', async () => {
    const events = new Subject<KataEvent>();
    const backend = fakeBackend(events);
    const { container, settle } = await renderScreen(backend, 'r1');

    events.next({ type: 'permission.requested', id: 'p1', tool: 'Bash', input_summary: 'rm -rf build' } as KataEvent);
    await settle();
    button(container, 'Allow · resume').click();
    await settle();

    await vi.waitFor(() => expect(backend.decide).toHaveBeenCalledWith('r1', 'p1', true, null));
  });

  it('cancels the live run on screen', async () => {
    const events = new Subject<KataEvent>();
    const backend = fakeBackend(events);
    const { container, settle } = await renderScreen(backend, 'r1');

    events.next({ type: 'assistant.text', text: 'working' } as KataEvent);
    await settle();
    container.querySelector<HTMLButtonElement>('[data-cancel-run]')!.click();
    await settle();
    expect(backend.cancel).toHaveBeenCalledWith('r1');

    events.next({ type: 'run.cancelled', exit_code: 130 } as unknown as KataEvent);
    await settle();
    expect(container.querySelector('[data-cancel-run]')).toBeNull();
  });

  it('validates with the engine before it starts, and shows its objections', async () => {
    const events = new Subject<KataEvent>();
    const validate = vi.fn(async (_spec: RunSpec) => ['task is required']);
    const backend = fakeBackend(events, { validate });
    const { container, settle } = await renderScreen(backend);

    container.querySelector<HTMLButtonElement>('[data-new-run]')!.click();
    await settle();
    container.querySelector<HTMLButtonElement>('[data-start-run]')!.click();
    await settle();

    await vi.waitFor(() => expect(validate).toHaveBeenCalled());
    expect(validate.mock.calls[0][0]).toMatchObject({ workdir: '/work' });
    expect(backend.start).not.toHaveBeenCalled();
    await settle();
    expect(container.textContent).toContain('task is required');
  });

  it('previews a valid run-spec, and starts it with what the person switched off', async () => {
    const events = new Subject<KataEvent>();
    const backend = fakeBackend(events);
    const { container, settle, onRunSelected } = await renderScreen(backend);

    container.querySelector<HTMLButtonElement>('[data-new-run]')!.click();
    await settle();
    container.querySelector<HTMLButtonElement>('[data-start-run]')!.click();

    await vi.waitFor(() => expect(backend.preview).toHaveBeenCalled());
    expect(vi.mocked(backend.preview).mock.calls[0][0]).toMatchObject({ workdir: '/work' });
    await settle();
    expect(backend.start).not.toHaveBeenCalled();

    const row = document.querySelector<HTMLElement>('[data-row="run-spec:skill:doc-writer"]');
    expect(row).not.toBeNull();
    row!.querySelector<HTMLElement>('[role="switch"]')!.click();
    await settle();
    button(document, 'Start run').click();

    await vi.waitFor(() => expect(backend.start).toHaveBeenCalled());
    expect(vi.mocked(backend.start).mock.calls[0][0].given?.skills).toContain('run-spec:skill:doc-writer');
    await vi.waitFor(() => expect(onRunSelected).toHaveBeenCalledWith('r1'));
  });

  it('starts nothing when the preview is cancelled', async () => {
    const events = new Subject<KataEvent>();
    const backend = fakeBackend(events);
    const { container, settle } = await renderScreen(backend);

    container.querySelector<HTMLButtonElement>('[data-new-run]')!.click();
    await settle();
    container.querySelector<HTMLButtonElement>('[data-start-run]')!.click();
    await vi.waitFor(() => expect(backend.preview).toHaveBeenCalled());
    await settle();

    button(document, 'Cancel').click();
    await settle();

    expect(document.querySelector('[data-row]')).toBeNull();
    expect(backend.start).not.toHaveBeenCalled();
  });

  it('shows a failed preview as an objection and starts nothing', async () => {
    const events = new Subject<KataEvent>();
    const preview = vi.fn(async () => {
      throw new Error('error: failed to parse run-spec JSON');
    });
    const backend = fakeBackend(events, { preview });
    const { container, settle } = await renderScreen(backend);

    container.querySelector<HTMLButtonElement>('[data-new-run]')!.click();
    await settle();
    container.querySelector<HTMLButtonElement>('[data-start-run]')!.click();
    await vi.waitFor(() => expect(preview).toHaveBeenCalled());
    await settle();

    expect(container.textContent).toContain('failed to parse run-spec JSON');
    expect(backend.start).not.toHaveBeenCalled();
  });
});
