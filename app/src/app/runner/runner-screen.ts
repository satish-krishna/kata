import { Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlay, lucidePlus, lucideSquare, lucideX } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { ComposePane } from '../ui/compose-pane';
import { ObservePane } from '../ui/observe-pane';
import { RunList } from '../ui/run-list';
import { RunPreviewDialog } from '../ui/run-preview-dialog';
import { ValidationBanner } from '../ui/validation-banner';
import { KataRunnerScreenViewModel } from './runner-screen.view-model';

/**
 * Kata's run screens for a host other than the Workbench: the host's runs in a rail, the run-spec form for a new run,
 * the run preview before a start, and the observe pane for the run picked, with its questions (`ask_user`), permission checks (`approve_tool`),
 * messages and cancel. Mount it under `provideKataRunner(...)`.
 */
@Component({
  selector: 'kata-runner-screen',
  host: { class: 'kata-runner' },
  imports: [NgIcon, HlmButtonImports, ComposePane, ObservePane, RunList, RunPreviewDialog, ValidationBanner],
  providers: [KataRunnerScreenViewModel, provideIcons({ lucidePlay, lucidePlus, lucideSquare, lucideX })],
  templateUrl: './runner-screen.html',
})
export class KataRunnerScreen {
  protected readonly vm = inject(KataRunnerScreenViewModel);
}
