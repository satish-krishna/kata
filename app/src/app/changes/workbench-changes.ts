import { inject, signal, type Provider } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { RunSpec } from '@bindings/RunSpec';
import { KataTransport } from '../core/transport/kata-transport';
import { ToastStore } from '../core/toast/toast.store';
import { IDLE, reduce, type RunSnapshot } from '../core/run/reduce';
import type { KataEvent } from '../lib/events';
import type { TicketSettings } from '@bindings/TicketSettings';
import { KATA_CHANGES_BACKEND, KATA_CHANGES_HOST, KATA_CHANGES_RUNNER, type KataChangesBackend, type KataChangesHost, type KataTicketBackend } from '../runner/changes-backend';
import type { KataRunInfo, KataRunnerBackend } from '../runner/runner-backend';

/*
 * The Workbench's side of the change screens: the two ports `KataChangesScreen` reads, over `KataTransport`. The
 * change calls are the Tauri `changes_*` commands (the library in process); the runs go through `run_spec`, the same
 * sidecar path every Workbench run takes, and a run's events are replayed from the backend's history and then
 * followed live, so a screen opened late sees the whole run.
 */

const FOLDER_KEY = 'kata.changes.folder';
const TERMINAL = new Set<KataEvent['type']>(['run.completed', 'run.error', 'run.cancelled']);

export class WorkbenchChangesBackend implements KataChangesBackend {
  readonly tickets: KataTicketBackend;

  constructor(private readonly transport: KataTransport) {
    this.tickets = workbenchTickets(transport);
  }

  ready(workdir: string | null) {
    return this.transport.changesReady(workdir);
  }
  repo(folder: string) {
    return this.transport.changesRepo(folder);
  }
  show(root: string, system: string, change: string) {
    return this.transport.changesShow(root, system, change);
  }
  context(root: string) {
    return this.transport.changesContext(root);
  }
  diff(root: string, system: string, change: string) {
    return this.transport.changesDiff(root, system, change);
  }
  set(root: string, system: string, change: string, action: HoshinAction) {
    return this.transport.changesSet(root, system, change, action);
  }
  delete(root: string, system: string, change: string) {
    return this.transport.changesDelete(root, system, change);
  }
  check(root: string, system: string, change: string) {
    return this.transport.changesCheck(root, system, change);
  }
  runSpec(root: string, request: HoshinRunRequest) {
    return this.transport.changesRunSpec(root, request);
  }
}

/**
 * Tickets over the Tauri `ticket_*` commands; the settings are the Workbench's own and the tokens go to the
 * credential store.
 */
function workbenchTickets(transport: KataTransport): KataTicketBackend {
  return {
    status: (root) => transport.ticketStatus(root),
    ticket: (root, system, key) => transport.ticketShow(root, system, key),
    moves: (root, system, key) => transport.ticketMoves(root, system, key),
    move: (root, system, key, id) => transport.ticketMove(root, system, key, id),
    settings: async () => (await transport.sdlcSettings()).tickets,
    saveSettings: async (settings: TicketSettings) => (await transport.ticketSaveSettings(settings)).tickets,
    saveToken: (tracker, host, token) => transport.ticketSaveToken(tracker, host, token),
    saveSetup: (root, system, setup) => transport.ticketSaveSetup(root, system, setup),
    whoami: (root, system) => transport.ticketWhoami(root, system),
  };
}

type HeldRun = { info: KataRunInfo; snapshot: RunSnapshot };

/**
 * The runs this Workbench session started from the change screens, live and ended. Runs from earlier sessions are in
 * the Library; the change screens follow only their own.
 */
export class WorkbenchRunnerBackend implements KataRunnerBackend {
  private readonly held = new Map<string, HeldRun>();
  private readonly changed = new Subject<void>();

  constructor(private readonly transport: KataTransport) {
    void this.transport.onRunEvent((runId, ev) => {
      const run = this.held.get(runId);
      if (!run) return;
      const before = run.snapshot.state;
      run.snapshot = reduce(run.snapshot, ev);
      if (run.snapshot.state !== before) {
        const exitCode = ev.type === 'run.completed' ? ev.exit_code : run.info.exitCode;
        run.info = { ...run.info, state: run.snapshot.state, exitCode };
        this.changed.next();
      }
    });
  }

  async list(): Promise<readonly KataRunInfo[]> {
    return [...this.held.values()].map((r) => r.info).reverse();
  }

  changes(): Observable<unknown> {
    return this.changed.asObservable();
  }

  catalog(workdir: string) {
    return this.transport.catalog(workdir);
  }

  validate(spec: RunSpec) {
    return this.transport.validateSpec(spec);
  }

  preview(spec: RunSpec) {
    return this.transport.previewRun(spec);
  }

  async start(spec: RunSpec): Promise<KataRunInfo> {
    const errors = await this.transport.validateSpec(spec);
    if (errors.length > 0) throw new Error(errors.join('\n'));
    const id = await this.transport.runSpec(spec);
    const info: KataRunInfo = { id, name: spec.name, spec, startedAt: new Date().toISOString(), startedBy: null, state: 'running', exitCode: null };
    this.held.set(id, { info, snapshot: { ...IDLE, state: 'running' } });
    this.changed.next();
    return info;
  }

  events(runId: string): Observable<KataEvent> {
    return new Observable<KataEvent>((subscriber) => {
      let last = -1;
      let replayed = false;
      let closed = false;
      let unlisten: (() => void) | null = null;
      const early: { seq: number | undefined; ev: KataEvent }[] = [];
      const emit = (seq: number | undefined, ev: KataEvent) => {
        if (closed) return;
        if (seq !== undefined) {
          if (seq <= last) return;
          last = seq;
        }
        subscriber.next(ev);
        if (TERMINAL.has(ev.type)) {
          closed = true;
          subscriber.complete();
        }
      };
      this.transport
        .onRunEvent((id, ev, seq) => {
          if (id !== runId) return;
          if (replayed) emit(seq, ev);
          else early.push({ seq, ev });
        })
        .then((off) => {
          unlisten = off;
          if (closed) off();
          return this.transport.sdlcRunHistory(runId);
        })
        .then((history) => {
          for (const entry of history) emit(entry.seq, entry.event);
          replayed = true;
          for (const e of early.splice(0)) emit(e.seq, e.ev);
        })
        .catch((e: unknown) => subscriber.error(e));
      return () => {
        closed = true;
        unlisten?.();
      };
    });
  }

  answer(runId: string, askId: string, answers: readonly (readonly string[])[]) {
    return this.transport.submitAnswer(runId, askId, answers.map((a) => [...a]));
  }

  decide(runId: string, permissionId: string, allow: boolean, message: string | null) {
    return this.transport.submitDecision(runId, permissionId, allow, message);
  }

  say(runId: string, messageId: string, text: string) {
    return this.transport.sendMessage(runId, messageId, text);
  }

  cancel(runId: string) {
    return this.transport.cancelRun(runId);
  }
}

/** The folder the change screens last opened, kept on this machine. */
export function savedFolder(): string | null {
  try {
    return localStorage.getItem(FOLDER_KEY);
  } catch {
    return null;
  }
}

export function saveFolder(folder: string): void {
  try {
    localStorage.setItem(FOLDER_KEY, folder);
  } catch {
    /* a browser without storage keeps the folder for this session only */
  }
}

export function workbenchHost(transport: KataTransport, toast: { error(message: string): unknown; info(message: string): unknown; success(message: string): unknown }): KataChangesHost {
  return {
    onFolderOpened: saveFolder,
    pickFolder: () => transport.pickDirectory(),
    openUrl: (url) => void transport.openUrl(url),
    notify: (m) => void toast[m.level](m.detail ? `${m.title}: ${m.detail}` : m.title),
  };
}

/** The change screens' providers on the Workbench's `/changes` route. */
export function provideWorkbenchChanges(): Provider[] {
  return [
    { provide: KATA_CHANGES_BACKEND, useFactory: () => new WorkbenchChangesBackend(inject(KataTransport)) },
    { provide: KATA_CHANGES_RUNNER, useFactory: () => new WorkbenchRunnerBackend(inject(KataTransport)) },
    {
      provide: KATA_CHANGES_HOST,
      useFactory: (): KataChangesHost => {
        // `?folder=` and `?change=<system>/<change>` open a folder and a change directly (the browser checks use them).
        const query = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
        const [system, change] = (query.get('change') ?? '').split('/');
        return {
          ...workbenchHost(inject(KataTransport), inject(ToastStore)),
          folder: signal(query.get('folder') ?? savedFolder()),
          selected: signal(system && change ? { system, change } : null),
        };
      },
    },
  ];
}
