import { Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideFolderOpen, lucidePlay, lucidePlus, lucideRefreshCw, lucideSquare, lucideX } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { HlmTextareaImports } from '@spartan-ng/helm/textarea';
import { ACTION_WORD, CHECK_WORD, STAGE_TONE, STAGE_WORD, TASK_TONE, TASK_WORD } from '../lib/changes-words';
import { STATUS_LABEL } from '../lib/events';
import { MarkdownBody } from '../ui/markdown-body';
import { ObservePane } from '../ui/observe-pane';
import { Segmented } from '../ui/segmented';
import { KataChangesScreenViewModel, type ChangeTab } from './changes-screen.view-model';

/**
 * Kata's change screens for hoshin 3.x: open a repository, pick a change, read its intent, spec, plan, build log and
 * review, do what it offers (accept, reject, or run a hoshin skill), and watch the run beside it, with permission checks,
 * questions and messages. Mount it under `provideKataChanges(...)`.
 */
@Component({
  selector: 'kata-changes-screen',
  host: { class: 'kata-runner' },
  imports: [NgIcon, HlmButtonImports, HlmInputImports, HlmTableImports, HlmTextareaImports, MarkdownBody, ObservePane, Segmented],
  providers: [KataChangesScreenViewModel, provideIcons({ lucideFolderOpen, lucidePlay, lucidePlus, lucideRefreshCw, lucideSquare, lucideX })],
  templateUrl: './changes-screen.html',
})
export class KataChangesScreen {
  protected readonly vm = inject(KataChangesScreenViewModel);
  protected readonly stageWord = STAGE_WORD;
  protected readonly stageTone = STAGE_TONE;
  protected readonly actionWord = ACTION_WORD;
  protected readonly taskWord = TASK_WORD;
  protected readonly taskTone = TASK_TONE;
  protected readonly checkWord = CHECK_WORD;
  protected readonly runWord = STATUS_LABEL;
  protected readonly tabs: { value: ChangeTab; label: string }[] = [
    { value: 'intent', label: 'Intent' },
    { value: 'spec', label: 'Spec' },
    { value: 'plan', label: 'Plan' },
    { value: 'build', label: 'Build' },
    { value: 'review', label: 'Review' },
    { value: 'checks', label: 'Checks' },
  ];

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }
}
