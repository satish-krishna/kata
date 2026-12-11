import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, debounceTime, from, map, merge, of, scan, startWith, switchMap, tap } from 'rxjs';
import type { HoshinChangeRow } from '@bindings/HoshinChangeRow';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinDiff } from '@bindings/HoshinDiff';
import type { HoshinKnowledge } from '@bindings/HoshinKnowledge';
import type { HoshinOffer } from '@bindings/HoshinOffer';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { HoshinStepName } from '@bindings/HoshinStepName';
import type { Ticket } from '@bindings/Ticket';
import type { TicketMove } from '@bindings/TicketMove';
import type { TicketSettings } from '@bindings/TicketSettings';
import type { TicketStatus } from '@bindings/TicketStatus';
import type { TicketSystemStatus } from '@bindings/TicketSystemStatus';
import type { TrackerKind } from '@bindings/TrackerKind';
import type { TrackerSetup } from '@bindings/TrackerSetup';
import type { RunSpec } from '@bindings/RunSpec';
import { IDLE, reduce, type RunSnapshot } from '../core/run/reduce';
import { groupRows, itemSourceLabel, presetRows, settingRows, toGiven, toggle, type PresetRow } from '../lib/given';
import type { PreviewEnvRow, PreviewSettingRow } from '../ui/run-preview-dialog';
import { KATA_CHANGES_BACKEND, KATA_CHANGES_HOST, KATA_CHANGES_RUNNER, type KataChangeRef } from './changes-backend';
import type { KataRunInfo } from './runner-backend';

/** A read the screen shows: not asked yet, on its way, read, or refused with a message. */
export type Loaded<T> =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ok'; readonly value: T }
  | { readonly kind: 'error'; readonly message: string };

/** The tabs over the middle: the change's conversation (its runs), then one per document. The only place a document opens. */
export type ChangeTab = 'conversation' | HoshinStepName;

/** What the middle shows: a change, a file of the knowledge base, every run (the agent manager), a new change, a new context build, or a repository-level run. */
export type Place = 'change' | 'context' | 'agents' | 'new' | 'buildContext' | 'run';

/** The one pane beside the middle holds one tool at a time; documents never open there. */
export type PaneItem = 'files' | 'checks' | 'runs';

/** Which part of the branch's work the changed files list shows. */
export type FileScope = 'all' | 'committed' | 'uncommitted';

/** A file of the knowledge base, as the middle shows it. */
export type KnowledgeOpen = {
  readonly system: string;
  readonly repository: string | null;
  readonly path: string;
  readonly title: string;
  readonly markdown: string | null;
  readonly image: boolean;
};

/** A system as the tickets settings dialog shows it: its tracker and site as saved (`null` when it has none). */
export interface TrackerRow {
  readonly system: string;
  readonly setup: TrackerSetup | null;
  readonly hasToken: boolean;
}
/** The tracker and site typed for a system in the tickets settings dialog; `''` where nothing is typed. */
export interface SetupDraft {
  readonly tracker: TrackerKind;
  readonly host: string;
  /** Jira's project key. */
  readonly project: string;
  /** The GitHub project's owner and number. */
  readonly owner: string;
  readonly number: string;
  /** The GitHub repository of a short ref such as `#42`. */
  readonly repository: string;
}
/** The text fields of a `SetupDraft`. */
export type SetupField = Exclude<keyof SetupDraft, 'tracker'>;

/** How a row's saved setup reads as a draft. */
function draftOf(setup: TrackerSetup | null): SetupDraft {
  const blank = { tracker: 'jira', host: '', project: '', owner: '', number: '', repository: '' } as const;
  if (setup === null) return blank;
  if (setup.tracker === 'jira') return { ...blank, host: setup.host, project: setup.project ?? '' };
  return { ...blank, tracker: 'github', host: setup.host, owner: setup.owner, number: String(setup.number), repository: setup.repository ?? '' };
}

/** The setup a draft asks to save, or `null` when nothing is typed for its tracker. Rust checks and tidies it. */
function setupOf(draft: SetupDraft, saved: TrackerSetup | null): TrackerSetup | null {
  const opt = (v: string) => (v.trim() === '' ? null : v.trim());
  if (draft.tracker === 'jira') {
    return draft.host.trim() === '' ? null : { tracker: 'jira', host: draft.host, project: opt(draft.project) };
  }
  if (draft.owner.trim() === '' && draft.number.trim() === '') return null;
  const number = Number(draft.number.trim());
  return {
    tracker: 'github',
    host: draft.host,
    owner: draft.owner,
    number: Number.isInteger(number) && number > 0 ? number : 0,
    repository: opt(draft.repository),
    statusField: saved?.tracker === 'github' ? saved.statusField : null,
  };
}

/** The tracker's own name, for the screens' words. */
export function trackerName(kind: TrackerKind): string {
  return kind === 'github' ? 'GitHub' : 'Jira';
}

const NONE = { kind: 'none' } as const;
const LOADING = { kind: 'loading' } as const;
const STARTED: RunSnapshot = { ...IDLE, state: 'running' };
/** Events after which a document may have changed on disk: a tool finished, or the run ended. */
const REREAD = new Set(['tool.result', 'run.completed', 'run.error', 'run.cancelled']);
const ENDED = new Set(['run.completed', 'run.error', 'run.cancelled']);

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

/** Keeps the last answer on screen while the same thing is read again. */
function keep<T>(last: Loaded<T>, next: Loaded<T>): Loaded<T> {
  return next.kind === 'loading' && last.kind === 'ok' ? last : next;
}

/** Where the sidebar's folds and the hide-completed choice are kept between visits. */
const SIDEBAR_KEY = 'kata.changes.sidebar';

type SidebarPrefs = { folded: string[]; hideCompleted: boolean };

function readSidebar(): SidebarPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(SIDEBAR_KEY) ?? 'null') as Partial<SidebarPrefs> | null;
    return {
      folded: Array.isArray(raw?.folded) ? raw.folded.filter((k): k is string => typeof k === 'string') : [],
      hideCompleted: raw?.hideCompleted === true,
    };
  } catch {
    return { folded: [], hideCompleted: false };
  }
}

function writeSidebar(prefs: SidebarPrefs): void {
  try {
    localStorage.setItem(SIDEBAR_KEY, JSON.stringify(prefs));
  } catch {
    /* a host without storage keeps the sidebar as it is for this visit only */
  }
}

/** The sidebar sections that fold, by key: needs you, and each system's knowledge and changes. */
export const NEEDS_YOU_SECTION = 'section:needs-you';
export const knowledgeSection = (system: string) => `section:knowledge/${system}`;
export const changesSection = (system: string) => `section:changes/${system}`;

const sameRef = (a: KataChangeRef | null, b: KataChangeRef | null) => a?.system === b?.system && a?.change === b?.change;

/**
 * The change screens' state, over the host's `KataChangesBackend` and `KataRunnerBackend`: the repository opened, its
 * knowledge base and changes, the change picked with its documents, pipeline, changed files and runs, the one tool pane,
 * and the agent manager over every run. Every decision is the library's: the stage, the pipeline, the actions and
 * whether each takes a note, the diff and which files each task's commit changed come with the answers. This class
 * arranges them, filters lists, starts what the person picks after a preview, and reads the change again while its
 * run works, so the task list and the changed files move as the run writes.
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
    toObservable(computed(() => [this.folder(), this.repoReads()] as const)).pipe(
      switchMap(([folder]) => (folder === null ? of<Loaded<HoshinRepoView>>(NONE) : loaded(() => this.backend.repo(folder)))),
      scan(keep<HoshinRepoView>, NONE as Loaded<HoshinRepoView>),
    ),
    { initialValue: NONE as Loaded<HoshinRepoView> },
  );
  /** The repository's root, once it is read: every call about a change names it. */
  readonly root = computed(() => {
    const repo = this.repo();
    return repo.kind === 'ok' ? repo.value.root : null;
  });
  /** The last part of the root, the name the sidebar shows. */
  readonly repoName = computed(() => this.root()?.split(/[\\/]/).filter(Boolean).pop() ?? null);
  readonly systems = computed(() => {
    const repo = this.repo();
    return repo.kind === 'ok' ? repo.value.systems : [];
  });

  /** Every system's knowledge base, read with the repository. */
  readonly knowledge = toSignal(
    toObservable(computed(() => [this.root(), this.repoReads()] as const)).pipe(
      switchMap(([root]) => (root === null ? of<Loaded<readonly HoshinKnowledge[]>>(NONE) : loaded(() => this.backend.context(root)))),
      scan(keep<readonly HoshinKnowledge[]>, NONE as Loaded<readonly HoshinKnowledge[]>),
    ),
    { initialValue: NONE as Loaded<readonly HoshinKnowledge[]> },
  );
  readonly knowledgeList = computed(() => {
    const k = this.knowledge();
    return k.kind === 'ok' ? k.value : [];
  });
  private readonly prefs = readSidebar();
  /** What the sidebar folds away: its sections (`section:...`) and the repositories of the knowledge base (`system/repository`). */
  readonly folded = signal<ReadonlySet<string>>(new Set(this.prefs.folded));
  /** Whether the changes lists leave out the changes the library calls completed. */
  readonly hideCompleted = signal(this.prefs.hideCompleted);
  /** Each system's changes as the sidebar lists them, with how many completed ones it leaves out. */
  readonly shownChanges = computed(() => {
    const hide = this.hideCompleted();
    return new Map(
      this.systems().map((s) => {
        const rows = hide ? s.changes.filter((c) => !c.completed) : s.changes;
        return [s.name, { rows, hidden: s.changes.length - rows.length }] as const;
      }),
    );
  });
  /** Whether any system has a completed change, so the hide-completed toggle has something to do. */
  readonly anyCompleted = computed(() => this.systems().some((s) => s.changes.some((c) => c.completed)));
  /** Whether the host can delete a change (`KataChangesBackend.delete`). */
  readonly canDelete = typeof this.backend.delete === 'function';
  /** The change the person asked to delete, until they confirm or cancel. */
  readonly deleting = signal<HoshinChangeRow | null>(null);

  /** What the middle shows. */
  readonly place = signal<Place>('change');
  /** The knowledge file open in the middle, by its path from the root. */
  readonly contextPath = signal<string | null>(null);
  readonly contextFile = computed<KnowledgeOpen | null>(() => {
    const path = this.contextPath();
    if (path === null) return null;
    for (const k of this.knowledgeList()) {
      if (k.policies?.path === path) return { system: k.system, repository: null, path, title: 'Policies', markdown: k.policies.markdown, image: false };
      for (const r of k.repositories) {
        const f = r.files.find((file) => file.path === path);
        if (f) return { system: k.system, repository: r.context.repository, path, title: f.title, markdown: f.markdown, image: f.kind === 'image' };
      }
    }
    return null;
  });
  /** The context the open file belongs to: its freshness and source commit. */
  readonly contextOf = computed(() => {
    const open = this.contextFile();
    if (open === null || open.repository === null) return null;
    return this.knowledgeList().find((k) => k.system === open.system)?.repositories.find((r) => r.context.repository === open.repository)?.context ?? null;
  });
  /** The changes of the open file's system whose scope names its repository. */
  readonly contextUsedBy = computed<readonly HoshinChangeRow[]>(() => {
    const open = this.contextFile();
    if (open === null) return [];
    const changes = this.systems().find((s) => s.name === open.system)?.changes ?? [];
    return open.repository === null ? changes : changes.filter((c) => c.scope === null || c.scope === open.repository);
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

  /** The tab on screen; a change opens on the document of the step it is at, and on its conversation while a run works. */
  readonly tab = linkedSignal<HoshinChangeView | null, ChangeTab>({
    source: this.view,
    computation: (view, previous) => {
      if (view !== null && previous?.source?.folder === view.folder) return previous.value;
      return view?.steps.find((s) => s.state === 'current')?.name ?? 'intent';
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
  /** Every change of the repository, for naming a run by the change it belongs to. */
  private readonly rows = computed(() => this.systems().flatMap((s) => s.changes));
  /** The change a run belongs to, by the run-spec name the library gave its runs. */
  rowOf(run: KataRunInfo): HoshinChangeRow | null {
    return this.rows().find((r) => run.name.startsWith(r.runPrefix)) ?? null;
  }
  /** The runs that wait on a person, across every change. */
  readonly needsYou = computed(() => this.runs().filter((r) => r.state === 'awaiting'));
  /** How many runs work now, across every change. */
  readonly working = computed(() => this.runs().filter((r) => r.state === 'running' || r.state === 'awaiting').length);

  /** The runs of the change on screen, by the run-spec name the library gave them. */
  readonly changeRuns = computed(() => {
    const prefix = this.view()?.runPrefix;
    return prefix ? this.runs().filter((r) => r.name.startsWith(prefix)) : [];
  });
  /** The run the person picked or started last; it stays on screen while it is one of the change's runs, or any picked run in the standalone run view. */
  private readonly picked = signal<string | null>(null);
  readonly runId = computed(() => {
    const picked = this.picked();
    if (this.place() === 'run') return picked;
    const runs = this.changeRuns();
    return picked !== null && runs.some((r) => r.id === picked) ? picked : (runs[0]?.id ?? null);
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
                if (ENDED.has(ev.type)) {
                  this.repoReads.update((n) => n + 1);
                  this.runReads.update((n) => n + 1);
                  this.diffReads.update((n) => n + 1);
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
  /** Whether the composer shows the note: some offer takes one. */
  readonly takesNote = computed(() => this.offers().some((o) => o.note !== 'none'));
  /** The engineer's note for the next action: feedback for a revision, or instructions for a run. */
  readonly note = signal('');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  /** The one tool pane: which tool it holds, where it sits, and whether it fills the window beside the sidebar. */
  readonly pane = signal<PaneItem | null>(null);
  readonly paneAt = signal<'right' | 'bottom'>('right');
  readonly paneFull = signal(false);

  private readonly diffReads = signal(0);
  /** The change's diff, read while the changed files are in the pane. */
  readonly diff = toSignal(
    toObservable(computed(() => [this.root(), this.selected(), this.pane() === 'files', this.diffReads()] as const)).pipe(
      switchMap(([root, ref, wanted]) =>
        root === null || ref === null || !wanted ? of<Loaded<HoshinDiff>>(NONE) : loaded(() => this.backend.diff(root, ref.system, ref.change)),
      ),
      scan(keep<HoshinDiff>, NONE as Loaded<HoshinDiff>),
    ),
    { initialValue: NONE as Loaded<HoshinDiff> },
  );
  readonly fileScope = signal<FileScope>('all');
  /** The task whose commit's files the list shows; null for every file. */
  readonly fileTask = signal<string | null>(null);
  /** The file whose hunks the pane shows. */
  readonly openFile = signal<string | null>(null);
  /** The line a finding names, highlighted in the open file. */
  readonly openLine = signal<number | null>(null);
  readonly files = computed(() => {
    const d = this.diff();
    if (d.kind !== 'ok') return [];
    const scope = this.fileScope();
    const task = this.fileTask();
    const only = task === null ? null : new Set(d.value.tasks.find((t) => t.task === task)?.files ?? []);
    return d.value.files.filter(
      (f) => (scope === 'all' || (scope === 'committed' ? f.committed : f.uncommitted)) && (only === null || only.has(f.path)),
    );
  });
  readonly openedFile = computed(() => {
    const d = this.diff();
    return d.kind === 'ok' ? (d.value.files.find((f) => f.path === this.openFile()) ?? null) : null;
  });
  /** The tasks whose commit the diff could read, for the task filter. */
  readonly taskFiles = computed(() => {
    const d = this.diff();
    return d.kind === 'ok' ? d.value.tasks : [];
  });

  readonly checks = signal<Loaded<readonly HoshinCheck[]>>(NONE);
  /** The description of a new change, the ticket it comes from, and the system it goes in. */
  readonly newChange = signal<{ system: string; description: string; ticket: string } | null>(null);
  /** The ticket the person looked up for the new change, as its tracker answered. */
  readonly newTicket = signal<Loaded<Ticket>>(NONE);
  /** Whether the new change can start: it has a description, or a ticket in a system with a tracker. */
  readonly newChangeReady = computed(() => {
    const draft = this.newChange();
    if (draft === null) return false;
    return draft.description.trim() !== '' || (draft.ticket.trim() !== '' && this.trackerOf(draft.system) !== null);
  });

  /*
   * Tickets: on only when the host has them and the library says they are switched on. A system uses one tracker,
   * Jira or a GitHub project; every rule is `kata_sdlc::tracker`'s.
   */
  private readonly tickets = this.backend.tickets;
  private readonly ticketStatusReads = signal(0);
  readonly ticketStatus = toSignal(
    toObservable(computed(() => [this.root(), this.ticketStatusReads()] as const)).pipe(
      switchMap(([root]) =>
        root === null || this.tickets === undefined ? of<Loaded<TicketStatus>>(NONE) : loaded(() => this.tickets!.status(root)),
      ),
      scan(keep<TicketStatus>, NONE as Loaded<TicketStatus>),
    ),
    { initialValue: NONE as Loaded<TicketStatus> },
  );
  /** Whether the host offers the tickets settings dialog. */
  readonly canSetUpTickets = typeof this.tickets?.saveSettings === 'function';
  /** The system's tracker, when tickets are on and the system has a `tracker.json`. */
  trackerOf(system: string): TicketSystemStatus | null {
    const status = this.ticketStatus();
    return status.kind === 'ok' && status.value.enabled ? (status.value.systems.find((s) => s.system === system) ?? null) : null;
  }
  /** What the new change's ticket field asks for, by the system's tracker. */
  ticketHint(site: TicketSystemStatus): string {
    const setup = site.setup;
    if (setup.tracker === 'jira') return `Jira ticket, such as ${setup.project ?? 'KEY'}-123`;
    return setup.repository === null ? 'GitHub issue, such as owner/repo#123' : 'GitHub issue, such as #123';
  }
  /** The tracker of the change on screen, by name. */
  readonly trackerWord = computed(() => {
    const view = this.view();
    const site = view === null ? null : this.trackerOf(view.row.system);
    return site === null ? '' : trackerName(site.setup.tracker);
  });
  /** The ticket the change on screen came from, when its system has a tracker. */
  readonly ticketKey = computed(() => {
    const view = this.view();
    return view?.intent.ticket && this.trackerOf(view.row.system) !== null ? view.intent.ticket : null;
  });
  /** The change's ticket as its tracker answers it now. */
  private readonly ticketReads = signal(0);
  readonly ticket = toSignal(
    toObservable(computed(() => [this.root(), this.view()?.row.system ?? null, this.ticketKey(), this.ticketReads()] as const)).pipe(
      switchMap(([root, system, key]) =>
        root === null || system === null || key === null || this.tickets === undefined
          ? of<Loaded<Ticket>>(NONE)
          : loaded(() => this.tickets!.ticket(root, system, key)),
      ),
    ),
    { initialValue: NONE as Loaded<Ticket> },
  );
  /** The moves the change's ticket can make, once the person asks to move it. */
  readonly moves = signal<Loaded<readonly TicketMove[]>>(NONE);
  /** The tickets settings dialog: open, the switch and Jira email being edited, a token typed per system. */
  readonly ticketSettingsOpen = signal(false);
  readonly settingsDraft = signal<TicketSettings>({ enabled: false, jiraEmail: null });
  /** A token typed per system, kept for that system's site on Save. */
  readonly tokenDrafts = signal<Readonly<Record<string, string>>>({});
  /** The tracker and site typed per system, saved to its `tracker.json` on Save. */
  readonly setupDrafts = signal<Readonly<Record<string, SetupDraft>>>({});
  /** Whether the host can write a system's `tracker.json`, so the dialog lets the engineer set or change it. */
  readonly canSetTrackers = typeof this.tickets?.saveSetup === 'function';
  /** Every system of the repository with its tracker as saved: set up ones first, then the ones with none. */
  readonly trackerRows = computed((): readonly TrackerRow[] => {
    const status = this.ticketStatus();
    if (status.kind !== 'ok') return [];
    return [
      ...status.value.systems.map((s) => ({ system: s.system, setup: s.setup, hasToken: s.hasToken })),
      ...status.value.unconfigured.map((system) => ({ system, setup: null, hasToken: false })),
    ];
  });
  /** What the dialog shows for a system: the draft typed, or the tracker as saved. */
  setupDraft(row: TrackerRow): SetupDraft {
    return this.setupDrafts()[row.system] ?? draftOf(row.setup);
  }
  /** Whether saving the row's draft would put the other tracker in place of the saved one. */
  replacesTracker(row: TrackerRow): boolean {
    return row.setup !== null && row.setup.tracker !== this.setupDraft(row).tracker;
  }
  readonly ticketProblems = computed(() => {
    const status = this.ticketStatus();
    return status.kind === 'ok' ? status.value.problems : [];
  });
  /** The system name entered when building context for a repository that has no systems yet. */
  readonly buildContextSystem = signal('');
  readonly draft = signal('');

  /** The run preview between an offer and its start: open once the run-spec is read. */
  readonly previewOpen = signal(false);
  readonly previewBusy = signal(false);
  readonly previewTitle = signal('Run preview');
  private readonly previewRows = signal<PresetRow[]>([]);
  readonly previewGroups = computed(() => groupRows(this.previewRows()));
  readonly previewSettings = signal<PreviewSettingRow[]>([]);
  readonly previewEnv = signal<PreviewEnvRow[]>([]);
  readonly previewWarnings = signal<string[]>([]);
  readonly previewEmptyRoom = signal(false);
  private previewSpec: RunSpec | null = null;
  private previewDone: (() => void) | null = null;

  async pickFolder(): Promise<void> {
    const folder = await this.host.pickFolder?.();
    if (folder) this.open(folder);
  }

  open(folder: string): void {
    const trimmed = folder.trim();
    if (trimmed === '') return;
    this.folder.set(trimmed);
    this.select(null);
    this.newChange.set(null);
    this.buildContextSystem.set('');
    this.error.set(null);
    this.host.onFolderOpened?.(trimmed);
  }

  reload(): void {
    this.repoReads.update((n) => n + 1);
    this.changeReads.update((n) => n + 1);
    this.diffReads.update((n) => n + 1);
  }

  select(ref: KataChangeRef | null): void {
    this.place.set('change');
    if (sameRef(ref, this.selected())) return;
    this.selected.set(ref);
    this.note.set('');
    this.error.set(null);
    this.checks.set(NONE);
    this.moves.set(NONE);
    this.fileTask.set(null);
    this.openFile.set(null);
    this.host.onChangeSelected?.(ref);
  }

  openContext(path: string): void {
    this.contextPath.set(path);
    this.place.set('context');
  }

  toggleFold(key: string): void {
    const next = new Set(this.folded());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    this.setFolded(next);
  }

  /** Opens every section of the sidebar and every repository of the knowledge base. */
  expandAll(): void {
    this.setFolded(new Set());
  }

  /** Folds every section of the sidebar. */
  collapseAll(): void {
    const keys = [NEEDS_YOU_SECTION, ...this.systems().flatMap((s) => [knowledgeSection(s.name), changesSection(s.name)])];
    this.setFolded(new Set([...this.folded(), ...keys]));
  }

  toggleCompleted(): void {
    this.hideCompleted.update((hide) => !hide);
    this.saveSidebar();
  }

  /**
   * Whether the sidebar offers to delete a change: the library says its build has not started, the host can delete,
   * and no run of the change is live (one folder holds one run at a time, a fact only the host knows).
   */
  deletable(row: HoshinChangeRow): boolean {
    return (
      this.canDelete &&
      row.deletable &&
      !this.runs().some((r) => r.name.startsWith(row.runPrefix) && (r.state === 'running' || r.state === 'awaiting'))
    );
  }

  askDelete(row: HoshinChangeRow): void {
    if (this.deletable(row)) this.deleting.set(row);
  }

  cancelDelete(): void {
    this.deleting.set(null);
  }

  /** Deletes the change the person confirmed, and reads the repository again. */
  async confirmDelete(): Promise<void> {
    const row = this.deleting();
    const root = this.root();
    this.deleting.set(null);
    if (row === null || root === null || this.backend.delete === undefined || this.busy()) return;
    this.busy.set(true);
    try {
      await this.backend.delete(root, row.system, row.change);
      if (sameRef(this.selected(), { system: row.system, change: row.change })) this.select(null);
      this.host.notify?.({ title: `Deleted ${row.title}`, level: 'success' });
    } catch (e) {
      this.notifyError('Could not delete the change', e);
    } finally {
      this.busy.set(false);
      this.repoReads.update((n) => n + 1);
    }
  }

  private setFolded(next: ReadonlySet<string>): void {
    this.folded.set(next);
    this.saveSidebar();
  }

  private saveSidebar(): void {
    writeSidebar({ folded: [...this.folded()], hideCompleted: this.hideCompleted() });
  }

  showAgents(): void {
    this.place.set('agents');
  }

  /** Opens a run from the agent manager or the needs-you list: its change on the conversation, or the standalone run view for repository-level runs. */
  openRun(run: KataRunInfo): void {
    const row = this.rowOf(run);
    if (row !== null) {
      this.select({ system: row.system, change: row.change });
      this.picked.set(run.id);
      this.tab.set('conversation');
      return;
    }
    this.picked.set(run.id);
    this.place.set('run');
  }

  showPane(item: PaneItem): void {
    if (this.pane() === item) {
      this.closePane();
      return;
    }
    this.pane.set(item);
  }

  closePane(): void {
    this.pane.set(null);
    this.paneFull.set(false);
  }

  movePane(): void {
    this.paneAt.update((at) => (at === 'right' ? 'bottom' : 'right'));
  }

  expandPane(): void {
    this.paneFull.update((full) => !full);
  }

  /** The changed files a task's commit made, in the pane. */
  showTaskFiles(task: string): void {
    this.fileTask.set(task);
    this.fileScope.set('all');
    this.openFile.set(null);
    this.pane.set('files');
  }

  /** The file and line a review finding names (`path:line`), in the pane. */
  showFinding(where: string): void {
    const at = /^(.*?)(?::(\d+))?$/.exec(where.trim());
    this.fileTask.set(null);
    this.fileScope.set('all');
    this.openFile.set(at?.[1] ?? where);
    this.openLine.set(at?.[2] ? Number(at[2]) : null);
    this.pane.set('files');
  }

  pickFile(path: string | null): void {
    this.openFile.set(path);
    this.openLine.set(null);
  }

  /** Does what an offer names: a run of a skill after its preview, or an edit of a document's status. */
  async act(offer: HoshinOffer): Promise<void> {
    const root = this.root();
    const ref = this.selected();
    if (root === null || ref === null || this.busy()) return;
    const note = this.note().trim();
    if (offer.run) {
      await this.preview(root, { kind: 'change', system: ref.system, change: ref.change, action: offer.action, ...(note ? { note } : {}) }, () => this.note.set(''));
      return;
    }
    await this.guarded(async () => {
      await this.backend.set(root, ref.system, ref.change, offer.action);
      this.repoReads.update((n) => n + 1);
      this.changeReads.update((n) => n + 1);
      this.note.set('');
    });
  }

  /** Runs the context skill for a system: it writes or refreshes the system's context files. */
  async refreshContext(system: string): Promise<void> {
    const root = this.root();
    if (root === null || this.busy()) return;
    await this.preview(root, { kind: 'context', system }, () => {
      this.place.set('run');
    });
  }

  beginBuildContext(): void {
    this.buildContextSystem.set(this.repoName() ?? '');
    this.error.set(null);
    this.place.set('buildContext');
  }

  cancelBuildContext(): void {
    this.buildContextSystem.set('');
    this.error.set(null);
    this.place.set('change');
  }

  async startBuildContext(): Promise<void> {
    const root = this.root();
    const system = this.buildContextSystem().trim();
    if (root === null || system === '' || this.busy()) return;
    await this.preview(root, { kind: 'context', system }, () => {
      this.buildContextSystem.set('');
      this.place.set('run');
    });
  }

  beginNewChange(system: string): void {
    this.newChange.set({ system, description: '', ticket: '' });
    this.newTicket.set(NONE);
    this.place.set('new');
  }

  cancelNewChange(): void {
    this.newChange.set(null);
    this.newTicket.set(NONE);
    this.place.set('change');
  }

  setNewChangeText(description: string): void {
    this.newChange.update((n) => (n ? { ...n, description } : n));
  }

  setNewChangeTicket(ticket: string): void {
    this.newChange.update((n) => (n ? { ...n, ticket } : n));
    this.newTicket.set(NONE);
  }

  /** Reads the ticket typed for the new change, so the person sees its text before the run starts. */
  async lookUpTicket(): Promise<void> {
    const root = this.root();
    const draft = this.newChange();
    const key = draft?.ticket.trim() ?? '';
    if (root === null || draft === null || key === '' || this.tickets === undefined) return;
    this.newTicket.set(LOADING);
    try {
      const ticket = await this.tickets.ticket(root, draft.system, key);
      if (this.newChange()?.ticket.trim() === key) this.newTicket.set({ kind: 'ok', value: ticket });
    } catch (e) {
      this.newTicket.set({ kind: 'error', message: messageOf(e) });
    }
  }

  async startNewChange(): Promise<void> {
    const root = this.root();
    const draft = this.newChange();
    if (root === null || draft === null || this.busy() || !this.newChangeReady()) return;
    const ticket = this.trackerOf(draft.system) !== null && draft.ticket.trim() !== '' ? draft.ticket.trim() : undefined;
    await this.preview(root, { kind: 'newChange', system: draft.system, description: draft.description, ticket }, () => {
      this.newChange.set(null);
      this.newTicket.set(NONE);
      this.place.set('run');
    });
  }

  /** Opens the ticket's page through the host, which may have no browser of its own. */
  openTicket(url: string): void {
    this.host.openUrl?.(url);
  }
  readonly opensUrls = typeof this.host.openUrl === 'function';

  /** Reads the moves the change's ticket can make now. */
  async listMoves(): Promise<void> {
    const root = this.root();
    const view = this.view();
    const key = this.ticketKey();
    if (root === null || view === null || key === null || this.tickets === undefined) return;
    this.moves.set(LOADING);
    try {
      this.moves.set({ kind: 'ok', value: await this.tickets.moves(root, view.row.system, key) });
    } catch (e) {
      this.moves.set({ kind: 'error', message: messageOf(e) });
    }
  }

  closeMoves(): void {
    this.moves.set(NONE);
  }

  /** Moves the change's ticket with the move the person picked. */
  async moveTicket(move: TicketMove): Promise<void> {
    const root = this.root();
    const view = this.view();
    const key = this.ticketKey();
    if (root === null || view === null || key === null || this.tickets === undefined) return;
    await this.guarded(async () => {
      const after = await this.tickets!.move(root, view.row.system, key, move.id);
      this.moves.set(NONE);
      this.ticketReads.update((n) => n + 1);
      this.host.notify?.({ title: `Moved ${after.key} to ${after.status ?? move.to}`, level: 'success' });
    });
  }

  async openTicketSettings(): Promise<void> {
    if (this.tickets?.settings === undefined) return;
    try {
      this.settingsDraft.set(await this.tickets.settings());
      this.tokenDrafts.set({});
      this.setupDrafts.set({});
      this.ticketSettingsOpen.set(true);
    } catch (e) {
      this.notifyError('Could not read the ticket settings', e);
    }
  }

  closeTicketSettings(): void {
    this.ticketSettingsOpen.set(false);
    this.tokenDrafts.set({});
    this.setupDrafts.set({});
  }

  setTicketsEnabled(enabled: boolean): void {
    this.settingsDraft.update((d) => ({ ...d, enabled }));
  }

  setJiraEmail(jiraEmail: string): void {
    this.settingsDraft.update((d) => ({ ...d, jiraEmail }));
  }

  setTokenDraft(system: string, token: string): void {
    this.tokenDrafts.update((t) => ({ ...t, [system]: token }));
  }

  /** Picks the system's tracker in the dialog: the saved setup when it is that tracker, else an empty one. */
  setTracker(row: TrackerRow, tracker: TrackerKind): void {
    const saved = draftOf(row.setup);
    const next = saved.tracker === tracker ? saved : { ...draftOf(null), tracker };
    this.setupDrafts.update((d) => ({ ...d, [row.system]: next }));
  }

  setSetupField(row: TrackerRow, field: SetupField, value: string): void {
    this.setupDrafts.update((d) => ({ ...d, [row.system]: { ...this.setupDraft(row), [field]: value } }));
  }

  /**
   * Saves the switch and the Jira email, then each system whose tracker or site changed (writing its `tracker.json`,
   * the first time too), then every token typed under its system's tracker and site as saved. Stops at the first
   * refusal, which it shows.
   */
  async saveTicketSettings(): Promise<void> {
    const tickets = this.tickets;
    const root = this.root();
    if (tickets?.saveSettings === undefined || root === null) return;
    try {
      this.settingsDraft.set(await tickets.saveSettings(this.settingsDraft()));
      for (const row of this.trackerRows()) {
        const draft = this.setupDrafts()[row.system];
        if (draft === undefined || tickets.saveSetup === undefined) continue;
        if (JSON.stringify(draft) === JSON.stringify(draftOf(row.setup))) continue;
        const setup = setupOf(draft, row.setup);
        if (setup === null) continue;
        await tickets.saveSetup(root, row.system, setup);
      }
      const status = await tickets.status(root);
      for (const [system, token] of Object.entries(this.tokenDrafts())) {
        const setup = status.systems.find((s) => s.system === system)?.setup;
        if (setup !== undefined && token.trim() !== '') await tickets.saveToken?.(setup.tracker, setup.host, token.trim());
      }
      this.closeTicketSettings();
      this.ticketStatusReads.update((n) => n + 1);
      this.moves.set(NONE);
      this.ticketReads.update((n) => n + 1);
      this.host.notify?.({ title: 'Saved the ticket settings', level: 'success' });
    } catch (e) {
      this.notifyError('Could not save the ticket settings', e);
    }
  }

  /** Signs in to a system's tracker with the saved token and says as whom. */
  async testTracker(row: TrackerRow): Promise<void> {
    const root = this.root();
    if (root === null || row.setup === null || this.tickets?.whoami === undefined) return;
    const name = trackerName(row.setup.tracker);
    try {
      const who = await this.tickets.whoami(root, row.system);
      this.host.notify?.({ title: `${name} signs ${row.system} in as ${who}`, level: 'success' });
    } catch (e) {
      this.notifyError(`Could not sign in to ${name} for ${row.system}`, e);
    }
  }
  readonly canTestTracker = typeof this.tickets?.whoami === 'function';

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
    this.picked.set(runId);
    this.tab.set('conversation');
  }

  togglePreview(event: { key: string; off: boolean }): void {
    this.previewRows.update((rows) => toggle(rows, event.key, event.off));
  }

  cancelPreview(): void {
    this.closePreview();
  }

  /** Starts the previewed run with the items the person left on, and puts it on screen. */
  async confirmPreview(): Promise<void> {
    const spec = this.previewSpec;
    const done = this.previewDone;
    if (spec === null || this.previewBusy() || this.busy()) return;
    const given = toGiven(this.previewRows(), spec.given ?? undefined);
    this.closePreview();
    await this.guarded(async () => {
      const started = await this.runner.start({ ...spec, given });
      this.runReads.update((n) => n + 1);
      this.picked.set(started.id);
      this.tab.set('conversation');
      done?.();
    });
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

  /** Reads the run-spec and what a run of it would be given, and opens the preview; the run starts on its confirm. */
  private async preview(root: string, request: HoshinRunRequest, done: () => void): Promise<void> {
    if (this.previewOpen()) return;
    await this.guarded(async () => {
      const spec = await this.backend.runSpec(root, request);
      this.previewSpec = spec;
      this.previewDone = done;
      this.previewTitle.set(`Run preview · ${spec.name}`);
      this.previewOpen.set(true);
      this.previewBusy.set(true);
      try {
        const resolved = await this.runner.preview(spec);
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
        throw e;
      }
    });
  }

  private closePreview(): void {
    this.previewSpec = null;
    this.previewDone = null;
    this.previewOpen.set(false);
    this.previewBusy.set(false);
    this.previewRows.set([]);
    this.previewSettings.set([]);
    this.previewEnv.set([]);
    this.previewWarnings.set([]);
    this.previewEmptyRoom.set(false);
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
