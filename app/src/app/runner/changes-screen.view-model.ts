import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, debounceTime, from, map, merge, of, scan, startWith, switchMap, tap } from 'rxjs';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinOffer } from '@bindings/HoshinOffer';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import { IDLE, reduce, type RunSnapshot } from '../core/run/reduce';
import { KATA_CHANGES_BACKEND, KATA_CHANGES_HOST, KATA_CHANGES_RUNNER, type KataChangeRef } from './changes-backend';
import type { KataRunInfo } from './runner-backend';

/** A read the screen shows: not asked yet, on its way, read, or refused with a message. */
export type Loaded<T> =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'error'; readonly message: string };

/** The change page's tabs, one per document, plus the checks. */
export type ChangeTab = 'intent' | 'spec' | 'plan' | 'build' | 'review' | 'checks';

const NONE = { kind: 'none' } as const;
const LOADING = { kind: 'loading' } as const;
const STARTED: RunSnapshot = { ...IDLE, state: 'running' };
/** Events after which a document may have changed on disk: a tool finished, or the run ended. */
const REREAD = new Set(['tool.result', 'run.completed', 'run.error', 'run.cancelled']);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function loaded<T>(call: () => Promise<T>) {
  return from(call()).pipe(
    map((value): Loaded<T> => ({ kind: 'ok', value })),
    catchError((e: unknown) => of<Loaded<T>>({ kind: 'error', message: messageOf(e) })),
    startWith<Loaded<T>>(LOADING),
  );
}

const sameRef = (a: KataChangeRef | null, b: KataChangeRef | null) => a?.system === b?.system && a?.change === b?.change;

/**
 * The change screens' state, over the host's `KataChangesBackend` and `KataRunnerBackend`: the repository opened, the
 * change picked, its documents, build log and review as Kata's Rust library read them, the actions it offers, and the
 * run of the change on screen. Every decision is the library's: the stage, the actions and whether each takes a note
 * come with the change. This class arranges them, starts what the person picks, and reads the change again while its
 * run works, so the build's task list moves as the log grows.
 */
@Injectable()
export class KataChangesScreenViewModel {
  private readonly backend = inject(KATA_CHANGES_BACKEND);
  private readonly runner = inject(KATA_CHANGES_RUNNER);
  private readonly host = inject(KATA_CHANGES_HOST);

  /** The repository folder: the host's, until the person opens another. */
  readonly folder = linkedSignal<string | null>(() => this.host.folder?.() ?? null);
  /** The folder typed in the open field, for a host without a folder picker. */
  readonly folderDraft = signal('');
  readonly canPick = typeof this.host.pickFolder === 'function';

  /** Bumped to read the repository again. */
  private readonly repoReads = signal(0);
  /** Bumped to read the change again; run events feed it too, through `rereads`. */
  private readonly changeReads = signal(0);
  private readonly rereads = new Subject<void>();
  private readonly runReads = signal(0);

  readonly readiness = toSignal(
    toObservable(this.folder).pipe(switchMap((folder) => loaded<HoshinReadiness>(() => this.backend.ready(folder)))),
    { initialValue: LOADING as Loaded<HoshinReadiness> },
  );

  readonly repo = toSignal(
    merge(toObservable(computed(() => [this.folder(), this.repoReads()] as const))).pipe(
      switchMap(([folder]) => (folder === null ? of<Loaded<HoshinRepoView>>(NONE) : loaded(() => this.backend.repo(folder)))),
      scan((last: Loaded<HoshinRepoView>, next) => (next.kind === 'loading' && last.kind === 'ok' ? last : next), NONE as Loaded<HoshinRepoView>),
    ),
    { initialValue: NONE as Loaded<HoshinRepoView> },
  );
  /** The repository's root, once it is read: every call about a change names it. */
  readonly root = computed(() => {
    const repo = this.repo();
    return repo.kind === 'ok' ? repo.value.root : null;
  });

  /** The change on screen: the host's pick when it routes, else the person's last click. */
  readonly selected = linkedSignal<KataChangeRef | null>(() => this.host.selected?.() ?? null, { equal: sameRef });

  readonly change = toSignal(
    merge(
      toObservable(computed(() => [this.root(), this.selected(), this.changeReads()] as const)),
      this.rereads.pipe(debounceTime(400), map(() => [this.root(), this.selected(), -1] as const)),
    ).pipe(
      // A reread keeps the change on screen until the new answer arrives (the scan below).
      switchMap(([root, ref]) =>
        root === null || ref === null ? of<Loaded<HoshinChangeView>>(NONE) : loaded(() => this.backend.show(root, ref.system, ref.change)),
      ),
      scan(
        (last: Loaded<HoshinChangeView>, next) =>
          next.kind === 'loading' && last.kind === 'ok' && this.sameChange(last.value) ? last : next,
        NONE as Loaded<HoshinChangeView>,
      ),
    ),
    { initialValue: NONE as Loaded<HoshinChangeView> },
  );
  readonly view = computed(() => {
    const change = this.change();
    return change.kind === 'ok' && this.sameChange(change.value) ? change.value : null;
  });

  /** The tab on screen; a new change opens on the tab of the document it stands at. */
  readonly tab = linkedSignal<HoshinChangeView | null, ChangeTab>({
    source: this.view,
    computation: (view, previous) => {
      if (view !== null && previous?.source?.folder === view.folder) return previous.value;
      switch (view?.row.stage) {
        case 'readyForSpec':
        case 'specDraft':
        case 'specRejected':
          return 'spec';
        case 'readyToPlan':
        case 'planDraft':
        case 'planRejected':
          return 'plan';
        case 'readyToBuild':
        case 'building':
        case 'built':
          return 'build';
        case 'reviewed':
          return 'review';
        default:
          return 'intent';
      }
    },
  });

  /** The runs the runner holds, newest first. */
  readonly runs = toSignal(
    merge(toObservable(this.runReads), this.runner.changes()).pipe(
      switchMap(() => from(this.runner.list()).pipe(catchError(() => of(null)))),
      scan((last: readonly KataRunInfo[], next: readonly KataRunInfo[] | null) => next ?? last, []),
    ),
    { initialValue: [] as readonly KataRunInfo[] },
  );
  /** The runs of the change on screen, by the run-spec name the library gave them. */
  readonly changeRuns = computed(() => {
    const prefix = this.view()?.runPrefix;
    return prefix ? this.runs().filter((r) => r.name.startsWith(prefix)) : [];
  });
  /** The run on screen: the one picked or just started while this change is on screen, else the change's newest. */
  readonly runId = linkedSignal<{ readonly prefix: string | null; readonly newest: string | null }, string | null>({
    source: () => ({ prefix: this.view()?.runPrefix ?? null, newest: this.changeRuns()[0]?.id ?? null }),
    computation: (source, previous) =>
      previous && previous.source.prefix === source.prefix && previous.value !== null ? previous.value : source.newest,
  });
  readonly runInfo = computed(() => this.runs().find((r) => r.id === this.runId()) ?? null);

  readonly run = toSignal(
    toObservable(this.runId).pipe(
      switchMap((id) =>
        id === null
          ? of(IDLE)
          : this.runner.events(id).pipe(
              tap((ev) => {
                if (REREAD.has(ev.type)) this.rereads.next();
                if (ev.type === 'run.completed' || ev.type === 'run.error' || ev.type === 'run.cancelled') {
                  this.repoReads.update((n) => n + 1);
                  this.runReads.update((n) => n + 1);
                }
              }),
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
  readonly live = computed(() => this.run().state === 'running' || this.run().state === 'awaiting');

  /**
   * The offers the person can pick now. One folder holds one run at a time, so while the run on screen works the
   * screen offers nothing (the library's `HoshinAction::offered` rule, applied here because only the host knows a run is live).
   */
  readonly offers = computed(() => (this.live() ? [] : (this.view()?.offers ?? [])));
  /** The engineer's note for the next action: feedback for a revision, or instructions for a run. */
  readonly note = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly checks = signal<Loaded<readonly HoshinCheck[]>>(NONE);
  /** The description of a new change, and the system it goes in. */
  readonly newChange = signal<{ system: string; description: string } | null>(null);
  readonly draft = signal('');

  async pickFolder(): Promise<void> {
    const folder = await this.host.pickFolder?.();
    if (folder) this.open(folder);
  }

  open(folder: string): void {
    const trimmed = folder.trim();
    if (trimmed === '') return;
    this.folder.set(trimmed);
    this.select(null);
    this.host.onFolderOpened?.(trimmed);
  }

  reload(): void {
    this.repoReads.update((n) => n + 1);
    this.changeReads.update((n) => n + 1);
  }

  select(ref: KataChangeRef | null): void {
    if (sameRef(ref, this.selected())) return;
    this.selected.set(ref);
    this.note.set('');
    this.error.set(null);
    this.checks.set(NONE);
    this.host.onChangeSelected?.(ref);
  }

  /** Does what an offer names: a run of a skill, or an edit of a document's status. */
  async act(offer: HoshinOffer): Promise<void> {
    const root = this.root();
    const ref = this.selected();
    if (root === null || ref === null || this.busy()) return;
    const note = this.note().trim();
    this.busy.set(true);
    this.error.set(null);
    try {
      if (offer.run) {
        await this.start(root, { kind: 'change', system: ref.system, change: ref.change, action: offer.action, ...(note ? { note } : {}) });
      } else {
        await this.backend.set(root, ref.system, ref.change, offer.action);
        this.repoReads.update((n) => n + 1);
        this.changeReads.update((n) => n + 1);
      }
      this.note.set('');
    } catch (e) {
      this.error.set(messageOf(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** Runs the context skill for a system: it writes or refreshes the system's context files. */
  async refreshContext(system: string): Promise<void> {
    const root = this.root();
    if (root === null || this.busy()) return;
    await this.guarded(() => this.start(root, { kind: 'context', system }));
  }

  beginNewChange(system: string): void {
    this.newChange.set({ system, description: '' });
  }

  cancelNewChange(): void {
    this.newChange.set(null);
  }

  setNewChangeText(description: string): void {
    this.newChange.update((n) => (n ? { ...n, description } : n));
  }

  async startNewChange(): Promise<void> {
    const root = this.root();
    const draft = this.newChange();
    if (root === null || draft === null || this.busy()) return;
    await this.guarded(async () => {
      await this.start(root, { kind: 'newChange', system: draft.system, description: draft.description });
      this.newChange.set(null);
    });
  }

  async runChecks(): Promise<void> {
    const root = this.root();
    const ref = this.selected();
    if (root === null || ref === null) return;
    this.checks.set(LOADING);
    try {
      this.checks.set({ kind: 'ok', value: await this.backend.check(root, ref.system, ref.change) });
    } catch (e) {
      this.checks.set({ kind: 'error', message: messageOf(e) });
    }
  }

  pickRun(runId: string): void {
    this.runId.set(runId);
  }

  answer(event: { id: string; answers: string[][] }): Promise<void> {
    return this.steer('Could not send the answer', (id) => this.runner.answer(id, event.id, event.answers));
  }

  decide(event: { id: string; allow: boolean; message: string | null }): Promise<void> {
    return this.steer('Could not send the decision', (id) => this.runner.decide(id, event.id, event.allow, event.message));
  }

  async say(text: string): Promise<void> {
    await this.steer('Could not send the message', (id) => this.runner.say(id, crypto.randomUUID(), text));
    this.draft.set('');
  }

  cancel(): Promise<void> {
    return this.steer('Could not cancel the run', async (id) => {
      await this.runner.cancel(id);
      this.runReads.update((n) => n + 1);
    });
  }

  private async start(root: string, request: HoshinRunRequest): Promise<void> {
    const spec = await this.backend.runSpec(root, request);
    const started = await this.runner.start(spec);
    this.runReads.update((n) => n + 1);
    this.runId.set(started.id);
  }

  private async guarded(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await work();
    } catch (e) {
      this.error.set(messageOf(e));
    } finally {
      this.busy.set(false);
    }
  }

  private async steer(title: string, call: (runId: string) => Promise<void>): Promise<void> {
    const id = this.runId();
    if (id === null) return;
    try {
      await call(id);
    } catch (e) {
      this.notifyError(title, e);
    }
  }

  private sameChange(view: HoshinChangeView): boolean {
    const ref = this.selected();
    return ref !== null && view.row.system === ref.system && view.row.change === ref.change;
  }

  private notifyError(title: string, error: unknown): void {
    this.host.notify?.({ title, detail: messageOf(error), level: 'error' });
  }
}
