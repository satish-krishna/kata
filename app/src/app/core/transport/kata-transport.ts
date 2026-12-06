import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { RepoBoard } from '@bindings/RepoBoard';
import type { ReviewStanding } from '@bindings/ReviewStanding';
import type { AppTurn } from '@bindings/AppTurn';
import type { Stop } from '@bindings/Stop';
import type { ReviewScope } from '@bindings/ReviewScope';
import type { RunSpec } from '@bindings/RunSpec';
import type { CatalogEntry } from '@bindings/CatalogEntry';
import type { Readiness } from '@bindings/Readiness';
import type { Preset } from '@bindings/Preset';
import type { KataListing } from '@bindings/KataListing';
import type { Layout } from '@bindings/Layout';
import type { Settings } from '@bindings/Settings';
import type { WorkspaceChoice } from '@bindings/WorkspaceChoice';
import type { WorkspaceEntry } from '@bindings/WorkspaceEntry';
import type { WorkspaceScan } from '@bindings/WorkspaceScan';
import type { ContextState } from '@bindings/ContextState';
import type { InstructionsState } from '@bindings/InstructionsState';
import type { WorkspaceView } from '@bindings/WorkspaceView';
import type { ChangeView } from '@bindings/ChangeView';
import type { BranchInfo } from '@bindings/BranchInfo';
import type { AppRows } from '@bindings/AppRows';
import type { BuildScope } from '@bindings/BuildScope';
import type { Snapshot } from '@bindings/Snapshot';
import type { SnapshotTarget } from '@bindings/SnapshotTarget';
import type { DocumentRead } from '@bindings/DocumentRead';
import type { OpenedChange } from '@bindings/OpenedChange';
import type { Leftovers } from '@bindings/Leftovers';
import type { ChangeStart } from '@bindings/ChangeStart';
import type { AcceptOutcome } from '@bindings/AcceptOutcome';
import type { ChangeDocument } from '@bindings/ChangeDocument';
import type { RejectOutcome } from '@bindings/RejectOutcome';
import type { CopyRemoval } from '@bindings/CopyRemoval';
import type { RemoveOutcome } from '@bindings/RemoveOutcome';
import type { RunLink } from '@bindings/RunLink';
import type { TaskLink } from '@bindings/TaskLink';
import type { BuildStatus } from '@bindings/BuildStatus';
import type { MigratePlan } from '@bindings/MigratePlan';
import type { MigrationOffer } from '@bindings/MigrationOffer';
import type { RedRecord } from '@bindings/RedRecord';
import type { ReviewRecord } from '@bindings/ReviewRecord';
import type { ChangeRepo } from '@bindings/ChangeRepo';
import type { Part } from '@bindings/Part';
import type { CommitFiles } from '@bindings/CommitFiles';
import type { DiffListing } from '@bindings/DiffListing';
import type { FilePair } from '@bindings/FilePair';
import type { BaseInfo } from '@bindings/BaseInfo';
import type { RepoCheckView } from '@bindings/RepoCheckView';
import type { BaselineApproved } from '@bindings/BaselineApproved';
import type { RerunOutcome } from '@bindings/RerunOutcome';
import type { StartChecks } from '@bindings/StartChecks';
import type { OldChecksNotice } from '@bindings/OldChecksNotice';
import type { DeclareView } from '@bindings/DeclareView';
import type { RunningStep } from '@bindings/RunningStep';
import type { StepEvent } from '@bindings/StepEvent';
import type { RenameOutcome } from '@bindings/RenameOutcome';
import type { PullRequestsView } from '@bindings/PullRequestsView';
import type { Resolved } from '@bindings/Resolved';
import type { Versions } from '@bindings/Versions';
import type { KataEvent, RunRecord, RunDetail } from '../../lib/events';
import type { ZoomStep } from '../../lib/zoom-keys';
import type { BuildState } from '@bindings/BuildState';
import type { RoundOffer } from '@bindings/RoundOffer';
import type { RoundPicks } from '@bindings/RoundPicks';
import type { RoundPlan } from '@bindings/RoundPlan';
import type { BuildEvent } from '@bindings/BuildEvent';
import type { StartForm } from '@bindings/StartForm';
import type { HistoryEntry } from '@bindings/HistoryEntry';
import type { ChangeKey } from '@bindings/ChangeKey';
import type { ChangeRef } from '@bindings/ChangeRef';
import type { CloseOutcome } from '@bindings/CloseOutcome';
import type { HeldRepo } from '@bindings/HeldRepo';
import type { RunForm } from '@bindings/RunForm';
import type { RunningStrip } from '@bindings/RunningStrip';
import type { BuildRunRef } from '@bindings/BuildRunRef';
import type { HomeList } from '@bindings/HomeList';
import type { HomeOpen } from '@bindings/HomeOpen';
import type { HomeChecked } from '@bindings/HomeChecked';
import type { Refresh } from '@bindings/Refresh';
import type { BuildPreviewKind } from '@bindings/BuildPreviewKind';
import type { BuildSection } from '@bindings/BuildSection';
import type { ReviewView } from '@bindings/ReviewView';
import type { StartOutcome } from '@bindings/StartOutcome';
import type { DocumentKind } from '../../lib/build-host';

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
/** What the review's standing is decided from: the inputs the build page reads, as it reads them. */
export type ReviewStandingInput = {
  links: RunLink[];
  records: RunRecord[];
  heads: Record<string, string>;
  scope: ReviewScope;
  document: ReviewRecord | null;
  master: string | null;
};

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
  /** Start a document run (intent, spec, plan, triage or fix) of a change that exists. The backend composes the run-spec with the change's deny rules and claims the change's own lane. Resolves to the run id. */
  abstract sdlcRunChange(change: ChangeRef, kind: DocumentKind, form: RunForm): Promise<string>;
  /** Start a change's build; nothing starts unless every repository it needs is free. */
  abstract sdlcBuildStart(change: ChangeRef, form: StartForm, evenIfElsewhere?: boolean): Promise<StartOutcome>;
  /** Continue a change's build in one repository. */
  abstract sdlcBuildContinue(change: ChangeRef, repo: string, off?: string[], evenIfElsewhere?: boolean): Promise<StartOutcome>;
  /** Where a change's build stands, or null when this session hosts no build of it. */
  abstract sdlcBuildState(change: ChangeRef): Promise<BuildState | null>;
  /** The key the backend gives the change, which its build announcements carry. */
  abstract sdlcChangeKey(change: ChangeRef): Promise<ChangeKey>;
  /** Stop the run of one repository (or `review`) of a change's build, or, with none named, every run of it. */
  abstract sdlcBuildCancel(change: ChangeRef, repo: string | null): Promise<void>;
  /** The runs of a change's build that are live, each with its run's id. */
  abstract sdlcBuildRuns(change: ChangeRef): Promise<BuildRunRef[]>;
  /** The run-spec a document run of a change would start with: the backend's composition, the one `sdlcRunChange` launches. Nothing starts. */
  abstract sdlcPreviewChangeRun(change: ChangeRef, kind: DocumentKind, form: RunForm): Promise<RunSpec>;
  /** The run-spec each run of a build preview would start with, one section per folder the kind runs in. Nothing starts. */
  abstract sdlcPreviewBuild(change: ChangeRef, which: BuildPreviewKind, repo: string | null, form: StartForm): Promise<BuildSection[]>;
  /** The latest review as the page lists it: the Review group's rows and the round dialog's groups, in the backend's order. */
  abstract sdlcReviewView(change: ChangeRef): Promise<ReviewView>;
  /** Start a change's review by hand; it waits when another change holds a repository it reads. */
  abstract sdlcReviewStart(change: ChangeRef, off?: string[]): Promise<StartOutcome>;
  /** The repositories other changes hold that keep a change's review from starting; empty when it is free. */
  abstract sdlcReviewWaiting(change: ChangeRef): Promise<HeldRepo[]>;
  /** What a round may fix, and the picks that start selected, from the change's latest review. */
  abstract sdlcRoundOffer(change: ChangeRef): Promise<[RoundOffer, RoundPicks]>;
  /** The requests a round with these picks would start, or why it cannot. */
  abstract sdlcRoundPlan(change: ChangeRef, picks: RoundPicks): Promise<RoundPlan>;
  /** Start the round the picks describe. */
  /** The running changes: the first three and every one. */
  abstract sdlcRunning(): Promise<RunningStrip>;
  /** The engineer opened a change; it leaves the running changes once nothing of it needs them. */
  abstract sdlcMarkOpened(change: ChangeRef): Promise<void>;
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
  abstract sdlcWorkspaces(): Promise<WorkspaceEntry[]>;
  abstract sdlcOpenWorkspace(id: string): Promise<WorkspaceChoice>;
  abstract sdlcAddWorkspace(name: string, folder: string, layout?: Layout): Promise<WorkspaceChoice>;
  abstract sdlcRemoveWorkspace(id: string): Promise<WorkspaceChoice>;
  /** The id of the workspace the home opens on, decided in the backend from the saved list; null when there is none. */
  abstract sdlcCurrentWorkspace(): Promise<string | null>;
  abstract sdlcScan(folder: string, layout?: Layout): Promise<WorkspaceScan>;
  abstract sdlcContextHealth(folder: string, master: string, system: string, repo: string): Promise<ContextState>;
  abstract sdlcInstructions(folder: string, masterRepo: string): Promise<InstructionsState>;
  /** The text of `intent/<system>/context/<repo>.md` in the master, or null when the file is not there. */
  abstract sdlcReadContext(master: string, system: string, repo: string): Promise<string | null>;
  /** Every change of each of the systems as the plugin reports it, with what each shows and offers, and whether a new change may be started across the set, from one call. */
  abstract sdlcState(folder: string, systems: string[]): Promise<WorkspaceView>;
  /** One change as the plugin reports it, with what it shows and offers, from one read. Rejects with the reason when the change cannot be read. */
  abstract sdlcChangeState(folder: string, system: string, change: string): Promise<ChangeView>;
  /** Which of the folders no longer exist. A folder existence check only. */
  /** The home's list: the shown system's open and finished changes, or `legacy` where the plugin cannot list changes. */
  abstract sdlcHomeList(workspaceId: string, systems: string[]): Promise<HomeList>;
  /** The engineer picked a system on the home: the backend remembers it and lists it. */
  abstract sdlcHomePick(workspaceId: string, system: string, systems: string[]): Promise<HomeList>;
  /** The open changes of `system`, read alone, as rows; `shown` is the change names on screen and `trigger` what made the home refresh. */
  abstract sdlcHomeOpen(folder: string, system: string, shown: string[], trigger: Refresh): Promise<HomeOpen>;
  /** The merge check for the named open changes, side by side. */
  abstract sdlcHomePullRequests(folder: string, system: string, changes: string[]): Promise<HomeChecked>;
  abstract sdlcMissingFolders(folders: string[]): Promise<string[]>;
  /** The master's branches. `layout` is the saved folder's; the backend refuses switching in a single-repo repository and says so in `switchable` and `base_refusal`. */
  abstract sdlcBranches(master: string): Promise<BranchInfo>;
  /** The apps of a single-repo system with each one's context health, and the instructions in the repository's root file. */
  abstract sdlcAppRows(folder: string, system: string): Promise<AppRows>;
  /** A change opened from one resolution of where it lives: its view, the document asked for, and the build and review when it has a plan. Rejects with the reason when the change cannot be placed. */
  abstract sdlcOpenChange(ref: ChangeRef, doc: string): Promise<OpenedChange>;
  /** A change's document and, for the spec and plan, the format program's read of it, from one resolution of where the change lives. Rejects with the reason when the change cannot be placed. */
  abstract sdlcReadDocument(ref: ChangeRef, doc: string): Promise<DocumentRead>;
  /** The text of a change's document (`intent`, `spec` or `plan`) wherever the change lives; null when the file is not there. */
  abstract sdlcReadDoc(ref: ChangeRef, doc: string): Promise<string | null>;
  /** A run's folder is taken from a folder the caller names, or from a change, wherever the plugin says the change lives. */
  abstract sdlcSnapshot(target: SnapshotTarget): Promise<Snapshot>;
  /** `build` scopes the run to a build: only that change's build log rows are build log data. A run outside a build passes none. */
  abstract sdlcLeftovers(target: SnapshotTarget, before: Snapshot, build?: BuildScope): Promise<Leftovers>;
  abstract sdlcDiscard(target: SnapshotTarget, before: Snapshot, paths: string[], build?: BuildScope): Promise<void>;
  /** The name the plugin will give a change described by `title`, so the preview shows it. */
  abstract sdlcChangeName(title: string): Promise<string>;
  /** The change a triage run started, named by the run's own record (the plugin's `change start` answer); null when it started none of `system`. */
  abstract sdlcTriageChange(transcript: string, system: string): Promise<string | null>;
  /** Ask the plugin to start a change: its branch and its own copy. A refusal is an answer with the plugin's reasons, not an error. */
  abstract sdlcStartChange(folder: string, system: string, title: string, workType: string, scope: string, branch?: string): Promise<ChangeStart>;
  /** The system's naming setting, or why it cannot be used. */
  abstract sdlcNaming(folder: string, masterRepo: string, system: string): Promise<NamingState>;
  /** Rename the change's branch in every repository that has it. Rejects while a build run is live. */
  abstract sdlcRenameBranch(folder: string, workspaceId: string, system: string, change: string, to: string): Promise<RenameOutcome>;
  /** Repositories where the change's branch name is already taken on GitHub by work this machine does not have. */
  /** Why the scope is not usable, one reason per entry; empty when it is accepted as typed. */
  abstract sdlcCheckScope(folder: string, scope: string): Promise<string[]>;
  abstract sdlcCheckout(master: string, branch: string): Promise<void>;
  /** Accept a document of a change: the plugin commits it and runs the team's accepting hooks. */
  abstract sdlcAccept(change: ChangeRef, doc: ChangeDocument): Promise<AcceptOutcome>;
  /** Reject a change through the plugin, which commits the rejection and removes the change's copy. */
  abstract sdlcReject(change: ChangeRef): Promise<RejectOutcome>;
  /** Whether the change's copy may be removed, from the backend: it asks GitHub for the pull request states, so it is slow. */
  abstract sdlcCopyRemoval(change: ChangeRef): Promise<CopyRemoval>;
  /** The branch the change's copy holds, as the plugin records it. */
  abstract sdlcCopyBranch(change: ChangeRef): Promise<string>;
  /** Remove the change's copy on the engineer's confirmation; the answer says what came of it. */
  abstract sdlcRemoveCopy(change: ChangeRef): Promise<RemoveOutcome>;
  /** Open the folder of the change's copy in the file manager. Rejects when the change is not in a copy. */
  abstract sdlcOpenCopyFolder(change: ChangeRef): Promise<void>;
  abstract sdlcRunLinks(): Promise<RunLink[]>;
  abstract sdlcLinkRun(link: RunLink): Promise<void>;
  /** Which run recorded each task, in the order they were linked. */
  abstract sdlcTaskLinks(): Promise<TaskLink[]>;
  /** Append the links for the tasks a run recorded, in one write. */
  /** Wait until the engine process of run `runId` has exited. False when it is still alive after `timeoutMs`. */
  abstract sdlcWaitRunExit(runId: string, timeoutMs: number): Promise<boolean>;
  abstract sdlcBuildStatus(ref: ChangeRef): Promise<BuildStatus>;
  /** The red the program stored for one task of a repository, and whether it counts as observed. No record on this machine is an answer with no stored part. */
  abstract sdlcRedRecord(ref: ChangeRef, repo: string, task: string): Promise<RedRecord>;
  /** What migrating an ai-sdlc workspace to hoshin would do, asked for every folder the home opens (even one that opens as a hoshin workspace may have local steps left); null when the folder has no migration to offer. */
  abstract sdlcMigration(folder: string): Promise<MigrationOffer | null>;
  /** Migrates the workspace; refused while a run works in it. */
  abstract sdlcMigrate(folder: string): Promise<MigratePlan>;
  /** The tasks area for `repos`: where each stands and what each task's row shows, decided from the build log's status and the host's live runs and stops. */
  abstract sdlcBuildBoard(repos: string[], status: BuildStatus, going: string[], stopped: { [repo: string]: Stop | undefined }, appTurn?: AppTurn | null): Promise<RepoBoard[]>;
  /** Whether the change's latest review covers its current work, decided from what the page read. */
  abstract sdlcReviewStanding(input: ReviewStandingInput): Promise<ReviewStanding>;
  /** The change's review document as committed, or null when it has none. */
  abstract sdlcReviewRecord(ref: ChangeRef): Promise<ReviewRecord | null>;
  abstract sdlcBuildHeads(ref: ChangeRef, repos: string[]): Promise<Record<string, string>>;
  /** Whether the hoshin plugin is installed and new enough, as the backend decides it for the workspace folder. */
  abstract sdlcPluginReadiness(workdir: string | null): Promise<Readiness>;
  abstract sdlcChangeRepos(ref: ChangeRef): Promise<ChangeRepo[]>;
  /** The product repositories in the build that have no `change/<change>` branch, which the Changes view cannot list. */
  abstract sdlcMissingChangeBranches(ref: ChangeRef): Promise<string[]>;
  abstract sdlcDiffFiles(repoPath: string, part: Part): Promise<DiffListing>;
  /** The commits on the change branch since the merge base, oldest first, each with the files it touched. */
  abstract sdlcCommitFiles(repoPath: string): Promise<CommitFiles[]>;
  abstract sdlcDiffPair(repoPath: string, part: Part, path: string): Promise<FilePair>;
  abstract sdlcDiffBase(repoPath: string): Promise<BaseInfo>;
  /** What each repository of the change's checks came to, as the plugin recorded it. */
  abstract sdlcChecksView(change: ChangeRef): Promise<RepoCheckView[]>;
  /** Each repository's start and its checks on the base, as the plugin's ledger and hook list read now (R2.4, R2.5). */
  abstract sdlcStartChecks(change: ChangeRef): Promise<StartChecks[]>;
  /** Accept one failing check of a repository for this change, through the workflow; its answer is the approval or its problems as they are (R5.2, R5.6). */
  abstract sdlcAcceptBaseCheck(change: ChangeRef, repo: string, check: string): Promise<BaselineApproved>;
  /** Run the checks of a repository's build finish again on the change, through the workflow; the base results are not touched (R7.2). */
  abstract sdlcRerunFinishChecks(change: ChangeRef, repo: string): Promise<RerunOutcome>;
  /** The old per-machine checks files of the systems the engineer has not been told about yet, in the order asked; empty when none. */
  abstract sdlcOldChecks(folder: string, systems: string[]): Promise<OldChecksNotice[]>;
  /** Record that the engineer has been told about the old checks files of these systems. */
  abstract sdlcOldChecksSeen(systems: string[]): Promise<void>;
  /** Declare the change done through the plugin: it verifies, pushes every touched repository and opens the pull requests. Resolves to what it came to; progress arrives through `onStep`. */
  abstract sdlcDeclareDone(change: ChangeRef): Promise<DeclareView>;
  /** The change's pull requests as the page shows them: the plugin's record, else what an earlier version of Kata saved. With `refresh` the plugin also asks GitHub for each state, which is slow; the page reads without it first. */
  abstract sdlcPullRequestsView(folder: string, workspaceId: string, system: string, change: string, refresh: boolean): Promise<PullRequestsView>;
  /** The build page's arrangement, one per mode and shared by every change. `{}` until one is saved. */
  abstract loadBuildLayout(): Promise<unknown>;
  abstract saveBuildLayout(layout: Record<string, unknown>): Promise<void>;
  /** Open an address in the default browser; the webview ignores `target="_blank"`. */
  abstract openUrl(url: string): Promise<void>;
  /** Step the window's zoom. Resolves to the new level, which the backend remembers for the next launch. */
  abstract zoom(step: ZoomStep): Promise<number>;
  /** The Workbench's version and the hoshin version in use, with the line shown and the text copied; the backend writes both texts. */
  abstract appVersions(): Promise<Versions>;
  /** Put plain text on the clipboard. */
  abstract copyText(text: string): Promise<void>;
  /** Stop the long step of the change that is running (a preparation, a start, an accept, a rename, a removal, a reject or a declare done). Resolves to whether there was one to stop; the step's own call then answers with its `stopped` outcome. */
  abstract stopStep(change: ChangeRef): Promise<boolean>;
  /** The long steps running now, for a page opened while one runs. */
  abstract steps(): Promise<RunningStep[]>;
  /** Register for the progress of a long step, each time the plugin reports it. Resolves to the unlisten function. */
  abstract onStep(cb: (event: StepEvent) => void): Promise<() => void>;
  /** Register for the end of a long step: the key of the change whose step is over, however it ended. Resolves to the unlisten function. */
  abstract onStepEnd(cb: (change: ChangeKey) => void): Promise<() => void>;
  /** Register for a change's build state each time it changes. Resolves to the unlisten function. */
  abstract onBuildState(cb: (event: BuildEvent) => void): Promise<() => void>;
  /** Register for the running changes each time they may have changed. Resolves to the unlisten function. */
  abstract onRunning(cb: (strip: RunningStrip) => void): Promise<() => void>;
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
  /** Accepts or rejects a change's intent or spec, answering the change as it reads after. */
  abstract changesSet(folder: string, system: string, change: string, action: HoshinAction): Promise<HoshinChangeView>;
  /** Runs the plugin's checks that apply to a change. */
  abstract changesCheck(folder: string, system: string, change: string): Promise<HoshinCheck[]>;
  /** The run-spec of a run of a hoshin skill. */
  abstract changesRunSpec(folder: string, request: HoshinRunRequest): Promise<RunSpec>;
}

export const NO_BACKEND = 'this action needs the Kata desktop app (Tauri backend unavailable)';
