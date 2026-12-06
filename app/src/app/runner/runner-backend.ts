import { InjectionToken, makeEnvironmentProviders, type EnvironmentProviders, type Signal } from '@angular/core';
import type { Observable } from 'rxjs';
import type { CatalogEntry } from '@bindings/CatalogEntry';
import type { Resolved } from '@bindings/Resolved';
import type { RunSpec } from '@bindings/RunSpec';
import type { KataEvent, RunState } from '../lib/events';

/*
 * The seam between Kata's run screens and whatever runs the engine for them. The Workbench reaches `kata run` through
 * Tauri; a web host such as Dojo reaches it through its own backend (in Dojo, `IKataRunner` from `Kata.Workflows`).
 * The screens know only this port: start a run-spec, read a run's events from its first one, and steer it with the
 * engine's four control lines (`answer`, `decide`, `say`, `cancel`). Nothing here knows which wire is live.
 */

/** One run the backend holds, live or finished, as the run list shows it. */
export type KataRunInfo = {
  /** The backend's id for the run; every call about the run names it. */
  readonly id: string;
  /** The run-spec's name, or the backend's fallback when the spec has none. */
  readonly name: string;
  /** The run-spec the run started with, when the backend kept it; it gives the observe pane its model and isolation. */
  readonly spec: RunSpec | null;
  /** When the run started, as an ISO 8601 time. */
  readonly startedAt: string;
  /** Who started it, in the host's words; null when the host has no signed-in person. */
  readonly startedBy: string | null;
  /** Where the run is: `running`, `awaiting` (paused on a person) or one of the ended states. */
  readonly state: RunState;
  /** The engine's exit code once the run has ended; null while it works. */
  readonly exitCode: number | null;
};

/** What a host gives the run screens. Every method fails with an `Error` whose message is fit to show. */
export interface KataRunnerBackend {
  /** The runs the backend holds, newest first. */
  list(): Promise<readonly KataRunInfo[]>;
  /**
   * Fires each time a run starts, changes state or ends, so the list can refresh. A host without push updates
   * returns an observable that never fires; the list then refreshes after the screen's own actions only.
   */
  changes(): Observable<unknown>;
  /** The skills and plugins a run in `workdir` can be given (`kata catalog` run there). */
  catalog(workdir: string): Promise<readonly CatalogEntry[]>;
  /** The engine's own validation of a run-spec (`kata validate`): an empty list means valid. */
  validate(spec: RunSpec): Promise<readonly string[]>;
  /**
   * What a run of the spec would start with (`kata preview`): the items it is given, the settings and environment it
   * gets, and what it names that is missing. The screen shows it before every start, and the person can switch items off.
   */
  preview(spec: RunSpec): Promise<Resolved>;
  /** Starts a run and returns it once the engine has started. */
  start(spec: RunSpec): Promise<KataRunInfo>;
  /**
   * The run's events in order, from its first one, as the engine printed them. A screen opened late still sees the
   * whole run. The observable completes after the terminal event (`run.completed`, `run.error`, `run.cancelled`).
   */
  events(runId: string): Observable<KataEvent>;
  /** Answers a pending `ask.requested` (Kata's `ask_user` tool): one inner list per question, in order. */
  answer(runId: string, askId: string, answers: readonly (readonly string[])[]): Promise<void>;
  /** Settles a pending `permission.requested` (Kata's `approve_tool` tool). The message is what Claude reads on a denial. */
  decide(runId: string, permissionId: string, allow: boolean, message: string | null): Promise<void>;
  /** Sends the agent a message while it works; `messageId` is new within the run. */
  say(runId: string, messageId: string, text: string): Promise<void>;
  /** Asks the engine to cancel the run; resolves once the request is accepted. */
  cancel(runId: string): Promise<void>;
}

/** What the screens tell their host. Every callback is optional. */
export interface KataRunnerHost {
  /** The run a routed host has in its URL; the screen shows it and follows it when it changes. */
  readonly selectedRunId?: Signal<string | null>;
  /** The person picked a run (or none): a routed host puts the id in its URL. */
  onRunSelected?(runId: string | null): void;
  /** A message for the person (a failed start, a refused control call). */
  notify?(message: { readonly title: string; readonly detail?: string; readonly level: 'info' | 'success' | 'error' }): void;
}

export type KataRunnerConfig = {
  readonly backend: KataRunnerBackend;
  readonly host?: KataRunnerHost;
  /** The workdir a new run-spec starts with; empty when the host has no default. */
  readonly defaultWorkdir?: string;
};

export const KATA_RUNNER_BACKEND = new InjectionToken<KataRunnerBackend>('KATA_RUNNER_BACKEND');
export const KATA_RUNNER_HOST = new InjectionToken<KataRunnerHost>('KATA_RUNNER_HOST', { factory: () => ({}) });
export const KATA_RUNNER_DEFAULT_WORKDIR = new InjectionToken<string>('KATA_RUNNER_DEFAULT_WORKDIR', { factory: () => '' });

/** Provides the run screens with their backend and host. Put it on the injector that mounts `KataRunnerScreen`. */
export function provideKataRunner(config: KataRunnerConfig): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: KATA_RUNNER_BACKEND, useValue: config.backend },
    { provide: KATA_RUNNER_HOST, useValue: config.host ?? {} },
    { provide: KATA_RUNNER_DEFAULT_WORKDIR, useValue: config.defaultWorkdir ?? '' },
  ]);
}
