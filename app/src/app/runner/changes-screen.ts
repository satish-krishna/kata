import { Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideBellRing,
  lucideBookOpen,
  lucideBot,
  lucideCheck,
  lucideChevronDown,
  lucideChevronLeft,
  lucideChevronRight,
  lucideChevronsDownUp,
  lucideChevronsUpDown,
  lucideArrowRightLeft,
  lucideExternalLink,
  lucideEye,
  lucideEyeOff,
  lucideFileDiff,
  lucideFileText,
  lucideFolderOpen,
  lucideGitBranch,
  lucideGitPullRequest,
  lucideHistory,
  lucideImage,
  lucideListChecks,
  lucideMaximize2,
  lucideMessagesSquare,
  lucideMinimize2,
  lucidePanelBottom,
  lucidePanelRight,
  lucidePlay,
  lucidePlus,
  lucideRefreshCw,
  lucideScale,
  lucideSettings,
  lucideSquare,
  lucideTrash2,
  lucideX,
} from '@ng-icons/lucide';
import type { BrnDialogState } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmSwitchImports } from '@spartan-ng/helm/switch';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import {
  ACTION_WORD,
  CHECK_WORD,
  FILE_STATUS_TONE,
  FILE_STATUS_WORD,
  STAGE_TONE,
  STAGE_WORD,
  STEP_WORD,
  TASK_TONE,
  TASK_WORD,
} from '../lib/changes-words';
import { STATUS_LABEL } from '../lib/events';
import { ChangeDiff } from '../ui/change-diff';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { MarkdownBody } from '../ui/markdown-body';
import { ObservePane } from '../ui/observe-pane';
import { RunPreviewDialog } from '../ui/run-preview-dialog';
import { Segmented } from '../ui/segmented';
import type { JiraTicket } from '@bindings/JiraTicket';
import { KataChangesScreenViewModel, NEEDS_YOU_SECTION, changesSection, knowledgeSection, type FileScope, type PaneItem } from './changes-screen.view-model';

/**
 * Kata's change screens for hoshin 3.x, laid out like a desktop agent app. The sidebar lists what needs the person, the
 * knowledge base (every repository's context folder and the system's policies) and the changes; the middle shows one
 * change with one tab row (its conversation, then intent, spec, plan, build and review, marked done, current or ahead),
 * a knowledge file, or the agent manager; a composer under the change does what it offers after a run preview; and one
 * pane beside or below holds one tool (changed files, checks or runs), which expands to the whole window. Nothing shows
 * twice. Mount it under `provideKataChanges(...)`.
 */
@Component({
  selector: 'kata-changes-screen',
  host: { class: 'kata-runner' },
  imports: [NgIcon, HlmButtonImports, HlmDialogImports, HlmInputImports, HlmLabel, HlmSwitchImports, HlmTextareaImports, ChangeDiff, ConfirmDialog, MarkdownBody, ObservePane, RunPreviewDialog, Segmented],
  providers: [
    KataChangesScreenViewModel,
    provideIcons({
      lucideBellRing,
      lucideBookOpen,
      lucideBot,
      lucideCheck,
      lucideChevronDown,
      lucideChevronLeft,
      lucideChevronRight,
      lucideChevronsDownUp,
      lucideChevronsUpDown,
      lucideArrowRightLeft,
      lucideExternalLink,
      lucideEye,
      lucideEyeOff,
      lucideFileDiff,
      lucideFileText,
      lucideFolderOpen,
      lucideGitBranch,
      lucideGitPullRequest,
      lucideHistory,
      lucideImage,
      lucideListChecks,
      lucideMaximize2,
      lucideMessagesSquare,
      lucideMinimize2,
      lucidePanelBottom,
      lucidePanelRight,
      lucidePlay,
      lucidePlus,
      lucideRefreshCw,
      lucideScale,
      lucideSettings,
      lucideSquare,
      lucideTrash2,
      lucideX,
    }),
  ],
  templateUrl: './changes-screen.html',
})
export class KataChangesScreen {
  protected readonly vm = inject(KataChangesScreenViewModel);
  protected readonly stageWord = STAGE_WORD;
  protected readonly stageTone = STAGE_TONE;
  protected readonly stepWord = STEP_WORD;
  protected readonly actionWord = ACTION_WORD;
  protected readonly taskWord = TASK_WORD;
  protected readonly taskTone = TASK_TONE;
  protected readonly checkWord = CHECK_WORD;
  protected readonly fileWord = FILE_STATUS_WORD;
  protected readonly fileTone = FILE_STATUS_TONE;
  protected readonly runWord = STATUS_LABEL;
  protected readonly needsYouSection = NEEDS_YOU_SECTION;
  protected readonly knowledgeSection = knowledgeSection;
  protected readonly changesSection = changesSection;
  protected readonly paneWord: Record<PaneItem, string> = { files: 'Changed files', checks: 'Checks', runs: 'Runs' };
  protected readonly scopes: { value: FileScope; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'committed', label: 'Committed' },
    { value: 'uncommitted', label: 'Uncommitted' },
  ];

  /** A ticket as the new change's preview shows it: its key and summary, type and status, text and mapped fields. */
  protected ticketMarkdown(t: JiraTicket): string {
    const meta = [t.issueType, t.status].filter((v): v is string => v !== null).join(' · ');
    const parts = [`## ${t.key} · ${t.summary}`];
    if (meta) parts.push(`*${meta}*`);
    if (t.description.trim()) parts.push(t.description.trim());
    for (const f of t.fields) parts.push(`### ${f.heading}\n\n${f.text}`);
    return parts.join('\n\n');
  }

  /** Escape and a backdrop click close the Jira settings from inside; treat that as Cancel. */
  protected onJiraSettingsState(state: BrnDialogState): void {
    if (state === 'closed' && this.vm.jiraSettingsOpen()) this.vm.closeJiraSettings();
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }
}
