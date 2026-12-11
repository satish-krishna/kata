import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinDiff } from '@bindings/HoshinDiff';
import type { HoshinKnowledge } from '@bindings/HoshinKnowledge';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { RunSpec } from '@bindings/RunSpec';
import type { CatalogEntry } from '@bindings/CatalogEntry';
import type { Preset } from '@bindings/Preset';
import type { KataListing } from '@bindings/KataListing';
import type { Settings } from '@bindings/Settings';
import type { Resolved } from '@bindings/Resolved';
import type { Versions } from '@bindings/Versions';
import type { BrandLoad } from '@bindings/BrandLoad';
import type { Theme } from '@bindings/Theme';
import type { KataEvent, RunRecord, RunDetail } from '../../lib/events';
import type { ZoomStep } from '../../lib/zoom-keys';
import type { HistoryEntry } from '@bindings/HistoryEntry';
import type { CloseOutcome } from '@bindings/CloseOutcome';
import type { Ticket } from '@bindings/Ticket';
import type { TicketMove } from '@bindings/TicketMove';
import type { TicketSettings } from '@bindings/TicketSettings';
import type { TicketStatus } from '@bindings/TicketStatus';
import type { TrackerKind } from '@bindings/TrackerKind';
import type { TrackerSetup } from '@bindings/TrackerSetup';

/** A system's naming setting as the backend reads it: none declared, the patterns, or why they cannot be used. `reason` tells the failures apart. */
export type NamingState =
  | { kind: 'none' }
  | { kind: 'setting'; branch: string; pullRequestTitle: string }
  | { kind: 'error'; reason: 'unusable' | 'unreadable' | 'pluginTooOld' | 'pluginMissing' | 'name'; message: string };

/** The one seam between the Workbench and its backend. TauriTransport talks to
 *  the Rust commands; MockTransport stands in with fixtures and a scripted run
 *  in a plain browser. Nothing above this class knows which one it has. The
 *  event hook is callback + unlisten on purpose: no Observable crosses the seam,
 *  so nothing above it can subscribe. */
export abstract class KataTransport {
  abstract catalog(workdir: string | null): Promise<CatalogEntry[]>;
  abstract listRuns(): Promise<RunRecord[]>;
  abstract loadRun(id: string): Promise<RunDetail>;
  abstract loadSpec(path: string): Promise<RunSpec>;
  abstract saveSpec(path: string, spec: RunSpec): Promise<void>;
  abstract validateSpec(spec: RunSpec): Promise<string[]>;
  /** What the run would be given: every item, the settings, the names of its environment. The spec's `given.required_plugins` and `given.build` say what the run cannot switch off. */
  abstract previewRun(spec: RunSpec): Promise<Resolved>;
  /** Start a run. Resolves to its run id. `group` (`build:<system>/<change>`) tells the backend which runs belong to one build. */
  abstract runSpec(spec: RunSpec, group?: string): Promise<string>;
  /** Every event of a run from its start, in order, each with its position in the run, for a session opened after the run began. Empty for a run the backend does not know. */
  abstract sdlcRunHistory(runId: string): Promise<HistoryEntry[]>;
  /** The engineer's answer to the close question. */
  abstract sdlcCloseAnswer(confirm: boolean): Promise<void>;
  abstract cancelRun(runId: string): Promise<void>;
  abstract submitAnswer(runId: string, id: string, answers: string[][]): Promise<void>;
  abstract sendMessage(runId: string, id: string, text: string): Promise<void>;
  abstract submitDecision(runId: string, id: string, allow: boolean, message: string | null): Promise<void>;
  abstract listKatas(): Promise<KataListing>;
  abstract loadKata(name: string): Promise<RunSpec>;
  abstract saveKata(spec: RunSpec): Promise<void>;
  abstract listPresets(): Promise<Preset[]>;
  abstract savePreset(name: string, body: string): Promise<void>;
  abstract exportBundle(spec: RunSpec, out: string): Promise<void>;
  abstract pickDirectory(): Promise<string | null>;
  abstract pickOpenSpec(): Promise<string | null>;
  abstract pickSaveSpec(): Promise<string | null>;
  abstract sdlcSettings(): Promise<Settings>;
  abstract sdlcSaveSettings(settings: Settings): Promise<void>;
  /** Open an address in the default browser; the webview ignores `target="_blank"`. */
  abstract openUrl(url: string): Promise<void>;
  /** Step the window's zoom. Resolves to the new level, which the backend remembers for the next launch. */
  abstract zoom(step: ZoomStep): Promise<number>;
  /** The Workbench's version and the hoshin version in use, with the line shown and the text copied; the backend writes both texts. */
  abstract appVersions(): Promise<Versions>;
  /** The brand the Workbench runs under, with the theme to show, or every problem with its bundle. The backend finds and checks the bundle. */
  abstract brand(): Promise<BrandLoad>;
  /** Show the frame in the theme the engineer picked, and remember it for the next launch. */
  abstract setTheme(theme: Theme): Promise<void>;
  /** Put plain text on the clipboard. */
  abstract copyText(text: string): Promise<void>;
  /** Register for the question the backend asks when the window is closed while runs are live. Resolves to the unlisten function. */
  abstract onCloseAsked(cb: (ask: CloseOutcome) => void): Promise<() => void>;
  /** Register for relayed run events, each tagged with the id of the run it came from and its position in that run (`seq`, absent only in a fixture). Resolves to the unlisten function. */
  abstract onRunEvent(cb: (runId: string, ev: KataEvent, seq?: number) => void): Promise<() => void>;

  /* The repository mode for hoshin 2.x: thin calls over `kata_sdlc::repo`, the same answers `kata changes` prints. */
  /** Whether this machine can run the mode, with the plugin a run in `workdir` would be given. */
  abstract changesReady(workdir: string | null): Promise<HoshinReadiness>;
  /** The repository `folder` is in: its systems, context files and changes. */
  abstract changesRepo(folder: string): Promise<HoshinRepoView>;
  /** One change in full. */
  abstract changesShow(folder: string, system: string, change: string): Promise<HoshinChangeView>;
  /** Every system's knowledge: each repository's context folder in full, and the system's policies. */
  abstract changesContext(folder: string): Promise<HoshinKnowledge[]>;
  /** What a change's branch changed against the default branch. */
  abstract changesDiff(folder: string, system: string, change: string): Promise<HoshinDiff>;
  /** Accepts or rejects a change's intent or spec, answering the change as it reads after. */
  abstract changesSet(folder: string, system: string, change: string, action: HoshinAction): Promise<HoshinChangeView>;
  /** Deletes a change whose build has not started, answering the repository as it reads after. */
  abstract changesDelete(folder: string, system: string, change: string): Promise<HoshinRepoView>;
  /** Runs the plugin's checks that apply to a change. */
  abstract changesCheck(folder: string, system: string, change: string): Promise<HoshinCheck[]>;
  /** The run-spec of a run of a hoshin skill. */
  abstract changesRunSpec(folder: string, request: HoshinRunRequest): Promise<RunSpec>;

  /*
   * Tickets for the repository mode (Jira or a GitHub project per system): thin calls over `kata_sdlc::tracker`, the
   * same answers `kata changes ticket` prints.
   */
  /** Which systems have a `tracker.json`, and whether a token is kept for each site. */
  abstract ticketStatus(folder: string): Promise<TicketStatus>;
  /** One ticket with the fields the system's `tracker.json` maps. */
  abstract ticketShow(folder: string, system: string, key: string): Promise<Ticket>;
  /** The moves the ticket can make now. */
  abstract ticketMoves(folder: string, system: string, key: string): Promise<TicketMove[]>;
  /** Moves the ticket with the move picked, by id; answers the ticket as it reads after. */
  abstract ticketMove(folder: string, system: string, key: string, id: string): Promise<Ticket>;
  /** The account the token signs in as on the system's site. */
  abstract ticketWhoami(folder: string, system: string): Promise<string>;
  /** Saves the tickets switch and the Jira email; answers the settings as saved. */
  abstract ticketSaveSettings(settings: TicketSettings): Promise<Settings>;
  /** Keeps a token for a tracker's site in the credential store (an empty token forgets it). Nothing reads it back. */
  abstract ticketSaveToken(tracker: TrackerKind, host: string, token: string): Promise<void>;
  /** Sets a system's tracker and site in its `tracker.json`, making the file the first time; answers the status. */
  abstract ticketSaveSetup(folder: string, system: string, setup: TrackerSetup): Promise<TicketStatus>;
}

export const NO_BACKEND = 'this action needs the Kata desktop app (Tauri backend unavailable)';
