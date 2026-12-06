import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { form } from '@angular/forms/signals';
import { EMPTY, catchError, from, map, merge, of, scan, startWith, switchMap } from 'rxjs';
import type { CatalogEntry } from '@bindings/CatalogEntry';
import type { RunSpec } from '@bindings/RunSpec';
import { IDLE, reduce, type RunSnapshot } from '../core/run/reduce';
import { groupRows, itemSourceLabel, presetRows, settingRows, toGiven, toggle, type PresetRow } from '../lib/given';
import { defaultSpec, normalize } from '../lib/spec';
import type { PreviewEnvRow, PreviewSettingRow } from '../ui/run-preview-dialog';
import { KATA_RUNNER_BACKEND, KATA_RUNNER_DEFAULT_WORKDIR, KATA_RUNNER_HOST, type KataRunInfo } from './runner-backend';

/** What the main area shows: the run-spec being composed, or the run picked in the list. */
export type RunnerView = 'compose' | 'observe';

/** A run on screen starts as working: its events replay from the first, so an ended run still ends in its own state. */
const STARTED: RunSnapshot = { ...IDLE, state: 'running' };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The run screens' state, over the host's `KataRunnerBackend`: the list of runs, the run on screen folded from its
 * events with the Workbench's own reducer, the run-spec being composed, and the four control calls. Every engine rule
 * stays with the engine: the start validates through the backend (`kata validate`), never in this class.
 */
@Injectable()
export class KataRunnerScreenViewModel {
  private readonly backend = inject(KATA_RUNNER_BACKEND);
  private readonly host = inject(KATA_RUNNER_HOST);
  private readonly defaultWorkdir = inject(KATA_RUNNER_DEFAULT_WORKDIR);

  /** Bumped after each of the screen's own actions, so the list refreshes even on a host without push updates. */
  private readonly refreshes = signal(0);

  /** The runs the backend holds, newest first. */
  readonly runs = toSignal(
    merge(toObservable(this.refreshes), this.backend.changes()).pipe(
      switchMap(() => from(this.backend.list()).pipe(catchError(() => of(null)))),
      scan((last: readonly KataRunInfo[], next: readonly KataRunInfo[] | null) => next ?? last, []),
    ),
    { initialValue: [] as readonly KataRunInfo[] },
  );

  /** The run on screen: the host's pick when it routes (the id in its URL), else the person's last click. */
  readonly selectedId = linkedSignal<string | null>(() => this.host.selectedRunId?.() ?? null);
  readonly selected = computed(() => this.runs().find((r) => r.id === this.selectedId()) ?? null);

  /** The selected run folded from its first event; a new pick starts again from `IDLE`. */
  readonly run = toSignal(
    toObservable(this.selectedId).pipe(
      switchMap((id) =>
        id === null
          ? of(IDLE)
          : this.backend.events(id).pipe(
              scan((s: RunSnapshot, ev) => reduce(s, ev), STARTED),
              startWith(STARTED),
              catchError((e: unknown) => {
                this.notifyError('Could not follow the run', e);
                return EMPTY;
              }),
            ),
      ),
    ),
    { initialValue: IDLE },
  );

  readonly view = signal<RunnerView>('observe');
  readonly live = computed(() => this.run().state === 'running' || this.run().state === 'awaiting');

  /** The run-spec being composed; the compose pane writes through its form. */
  readonly spec = signal<RunSpec>(this.freshSpec());
  readonly form = form(this.spec);
  /** The engine's objections to the last start, shown above the form. */
  readonly errors = signal<string[]>([]);
  readonly starting = signal(false);
  /** The run preview between Run and the start: open once the engine accepted the spec. */
  readonly previewOpen = signal(false);
  readonly previewBusy = signal(false);
  private readonly previewRows = signal<PresetRow[]>([]);
  readonly previewGroups = computed(() => groupRows(this.previewRows()));
  readonly previewSettings = signal<PreviewSettingRow[]>([]);
  readonly previewEnv = signal<PreviewEnvRow[]>([]);
  readonly previewWarnings = signal<string[]>([]);
  readonly previewEmptyRoom = signal(false);
  /** The validated spec the open preview would start. */
  private previewSpec: RunSpec | null = null;

  /** The message typed and not sent yet. */
  readonly draft = signal('');
  /** The run-spec form's catalog follows the workdir: a skill in one folder is not in another. */
  private readonly catalogFor = toSignal(
    toObservable(computed(() => (this.view() === 'compose' ? this.spec().workdir.trim() : null))).pipe(
      switchMap((workdir) =>
        workdir ? from(this.backend.catalog(workdir)).pipe(catchError(() => of([] as readonly CatalogEntry[]))) : of(null),
      ),
      map((entries) => (entries === null ? null : [...entries])),
    ),
    { initialValue: null },
  );
  readonly catalog = computed(() => this.catalogFor() ?? []);

  select(runId: string): void {
    this.selectedId.set(runId);
    this.view.set('observe');
    this.host.onRunSelected?.(runId);
  }

  compose(): void {
    this.errors.set([]);
    this.view.set('compose');
  }

  closeCompose(): void {
    this.view.set('observe');
  }

  /** Validates with the engine, then opens the run preview; the run starts only when the preview is confirmed. */
  async start(): Promise<void> {
    if (this.starting() || this.previewOpen()) return;
    this.starting.set(true);
    try {
      const spec = normalize(this.spec());
      const errors = await this.backend.validate(spec);
      this.errors.set([...errors]);
      if (errors.length > 0) return;
      this.previewSpec = spec;
      this.previewOpen.set(true);
      this.previewBusy.set(true);
      const resolved = await this.backend.preview(spec);
      if (this.previewSpec !== spec) return;
      const preset = presetRows(resolved, { workdir: spec.workdir, session: new Set(), job: spec.given ?? null, build: null });
      this.previewRows.set(preset.rows);
      this.previewWarnings.set(preset.warnings);
      this.previewEmptyRoom.set(resolved.empty_room);
      this.previewSettings.set(settingRows(resolved.settings, 'workbench'));
      this.previewEnv.set(resolved.env.map((e) => ({ name: e.name, source: itemSourceLabel(e.source), apiKey: e.api_key })));
      this.previewBusy.set(false);
    } catch (e) {
      this.closePreview();
      this.errors.set([messageOf(e)]);
    } finally {
      this.starting.set(false);
    }
  }

  togglePreview(event: { key: string; off: boolean }): void {
    this.previewRows.update((rows) => toggle(rows, event.key, event.off));
  }

  cancelPreview(): void {
    this.closePreview();
  }

  /** Starts the previewed spec with the items the person left on, and puts the new run on screen. */
  async confirmPreview(): Promise<void> {
    const spec = this.previewSpec;
    if (spec === null || this.previewBusy() || this.starting()) return;
    const given = toGiven(this.previewRows(), spec.given ?? undefined);
    this.closePreview();
    this.starting.set(true);
    try {
      const started = await this.backend.start({ ...spec, given });
      this.refreshes.update((n) => n + 1);
      this.select(started.id);
    } catch (e) {
      this.errors.set([messageOf(e)]);
    } finally {
      this.starting.set(false);
    }
  }

  private closePreview(): void {
    this.previewSpec = null;
    this.previewOpen.set(false);
    this.previewBusy.set(false);
    this.previewRows.set([]);
    this.previewSettings.set([]);
    this.previewEnv.set([]);
    this.previewWarnings.set([]);
    this.previewEmptyRoom.set(false);
  }

  answer(event: { id: string; answers: string[][] }): Promise<void> {
    return this.steer('Could not send the answer', (id) => this.backend.answer(id, event.id, event.answers));
  }

  decide(event: { id: string; allow: boolean; message: string | null }): Promise<void> {
    return this.steer('Could not send the decision', (id) => this.backend.decide(id, event.id, event.allow, event.message));
  }

  async say(text: string): Promise<void> {
    await this.steer('Could not send the message', (id) => this.backend.say(id, crypto.randomUUID(), text));
    this.draft.set('');
  }

  cancel(): Promise<void> {
    return this.steer('Could not cancel the run', async (id) => {
      await this.backend.cancel(id);
      this.refreshes.update((n) => n + 1);
    });
  }

  private async steer(title: string, call: (runId: string) => Promise<void>): Promise<void> {
    const id = this.selectedId();
    if (id === null) return;
    try {
      await call(id);
    } catch (e) {
      this.notifyError(title, e);
    }
  }

  private notifyError(title: string, error: unknown): void {
    this.host.notify?.({ title, detail: messageOf(error), level: 'error' });
  }

  private freshSpec(): RunSpec {
    const spec = defaultSpec();
    spec.workdir = this.defaultWorkdir;
    return spec;
  }
}
