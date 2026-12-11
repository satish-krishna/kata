import { InjectionToken, makeEnvironmentProviders, type EnvironmentProviders, type Signal } from '@angular/core';
import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinDiff } from '@bindings/HoshinDiff';
import type { HoshinKnowledge } from '@bindings/HoshinKnowledge';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { RunSpec } from '@bindings/RunSpec';
import type { Ticket } from '@bindings/Ticket';
import type { TicketMove } from '@bindings/TicketMove';
import type { TicketSettings } from '@bindings/TicketSettings';
import type { TicketStatus } from '@bindings/TicketStatus';
import type { TrackerKind } from '@bindings/TrackerKind';
import type { TrackerSetup } from '@bindings/TrackerSetup';
import type { KataRunnerBackend, KataRunnerHost } from './runner-backend';

/*
 * The seam between Kata's change screens (the repository mode for hoshin 2.x) and whatever reads the repository for
 * them. Every answer is decided by Kata's Rust library `kata_sdlc::repo`: the Workbench calls it in process through
 * Tauri, and a web host such as Dojo calls `kata changes` through `IKataChanges` in `Kata.Workflows`. The screens
 * only arrange the answers. Runs go through the run screens' own port, `KataRunnerBackend`.
 */

/** A change the screen shows: its system and folder name. */
export type KataChangeRef = { readonly system: string; readonly change: string };

/** What a host gives the change screens. Every method fails with an `Error` whose message is fit to show. */
export interface KataChangesBackend {
  /** Whether the machine can run the mode (`kata changes ready`). */
  ready(workdir: string | null): Promise<HoshinReadiness>;
  /** The repository `folder` is in: its systems, context files and changes (`kata changes repo`). */
  repo(folder: string): Promise<HoshinRepoView>;
  /** One change in full (`kata changes show`). */
  show(root: string, system: string, change: string): Promise<HoshinChangeView>;
  /** Every system's knowledge, by system: each file of each repository's context folder and the system's policies (`kata changes context`). */
  context(root: string): Promise<readonly HoshinKnowledge[]>;
  /** What the change's branch changed against the default branch, file by file with hunks (`kata changes diff`). */
  diff(root: string, system: string, change: string): Promise<HoshinDiff>;
  /** Accepts or rejects the change's intent, spec or plan (`kata changes set`), answering the change as it reads after. */
  set(root: string, system: string, change: string, action: HoshinAction): Promise<HoshinChangeView>;
  /**
   * Deletes a change whose build has not started (`kata changes delete`): its folder under `intent/` goes, its branch
   * stays. Optional: the screen offers a delete only when the host implements it.
   */
  delete?(root: string, system: string, change: string): Promise<HoshinRepoView>;
  /** Runs the plugin's checks that apply to the change (`kata changes check`). */
  check(root: string, system: string, change: string): Promise<readonly HoshinCheck[]>;
  /** The run-spec of a run of a hoshin skill (`kata changes runspec`); start it with `KataRunnerBackend.start`. */
  runSpec(root: string, request: HoshinRunRequest): Promise<RunSpec>;
  /**
   * Tickets for systems whose `intent/<system>/tracker.json` names Jira or a GitHub project (`kata changes ticket`).
   * Optional: the screen shows nothing of tickets when the host leaves it out, or when its status says they are off.
   */
  readonly tickets?: KataTicketBackend;
}

/**
 * Ticket calls, each decided by `kata_sdlc::tracker`, whichever tracker the system uses. Every method fails with an
 * `Error` whose message is fit to show.
 */
export interface KataTicketBackend {
  /** Whether tickets are on, and which systems have a tracker (`kata changes ticket status`). */
  status(root: string): Promise<TicketStatus>;
  /** One ticket with the fields the system maps (`kata changes ticket show`). */
  ticket(root: string, system: string, key: string): Promise<Ticket>;
  /** The moves the ticket can make now (`kata changes ticket moves`). */
  moves(root: string, system: string, key: string): Promise<readonly TicketMove[]>;
  /** Moves the ticket with one of its moves, by id; answers it as it reads after (`kata changes ticket move`). */
  move(root: string, system: string, key: string, id: string): Promise<Ticket>;
  /** The engineer's ticket settings. With `saveSettings`, the screen offers a tickets settings dialog. */
  settings?(): Promise<TicketSettings>;
  saveSettings?(settings: TicketSettings): Promise<TicketSettings>;
  /** Keeps a token for a tracker's site (`kata changes ticket login`); an empty token forgets it. Nothing reads it back. */
  saveToken?(tracker: TrackerKind, host: string, token: string): Promise<void>;
  /**
   * Sets a system's tracker and site in its `intent/<system>/tracker.json`, making the file the first time
   * (`kata changes ticket setup`); answers the status after. With it, the settings dialog edits trackers.
   */
  saveSetup?(root: string, system: string, setup: TrackerSetup): Promise<TicketStatus>;
  /** The account the token signs in as (`kata changes ticket whoami`). */
  whoami?(root: string, system: string): Promise<string>;
}

/** What the change screens tell their host, and what a routed host tells them. Every member is optional. */
export interface KataChangesHost extends Pick<KataRunnerHost, 'notify'> {
  /** The repository folder a routed host keeps in its URL or settings. */
  readonly folder?: Signal<string | null>;
  /** The change a routed host has in its URL; the screen shows it and follows it when it changes. */
  readonly selected?: Signal<KataChangeRef | null>;
  /** The person opened a folder: a host keeps it. */
  onFolderOpened?(folder: string): void;
  /** The person picked a change (or none): a routed host puts it in its URL. */
  onChangeSelected?(change: KataChangeRef | null): void;
  /** Asks the person for a folder; a host without a picker leaves it out and the screen shows a text field. */
  pickFolder?(): Promise<string | null>;
  /** Opens an address in the browser; a host that leaves it out gets a plain link. */
  openUrl?(url: string): void;
}

export type KataChangesConfig = {
  readonly backend: KataChangesBackend;
  /** The run screens' backend, which starts and steers the change's runs. */
  readonly runner: KataRunnerBackend;
  readonly host?: KataChangesHost;
};

export const KATA_CHANGES_BACKEND = new InjectionToken<KataChangesBackend>('KATA_CHANGES_BACKEND');
export const KATA_CHANGES_RUNNER = new InjectionToken<KataRunnerBackend>('KATA_CHANGES_RUNNER');
export const KATA_CHANGES_HOST = new InjectionToken<KataChangesHost>('KATA_CHANGES_HOST', { factory: () => ({}) });

/** Provides the change screens with their backends and host. Put it on the injector that mounts `KataChangesScreen`. */
export function provideKataChanges(config: KataChangesConfig): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: KATA_CHANGES_BACKEND, useValue: config.backend },
    { provide: KATA_CHANGES_RUNNER, useValue: config.runner },
    { provide: KATA_CHANGES_HOST, useValue: config.host ?? {} },
  ]);
}
