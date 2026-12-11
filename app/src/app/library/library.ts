import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCircleCheck,
  lucideClock,
  lucideCoins,
  lucideCpu,
  lucideFilePlus,
  lucideFolder,
  lucideFolderOpen,
  lucideGitBranch,
  lucideHash,
  lucidePackage,
  lucidePlay,
  lucideSearch,
  lucideTerminal,
  lucideTriangleAlert,
} from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { DetailActions } from '../ui/detail-actions';
import { EventRow } from '../ui/event-row';
import { GivenView } from '../ui/given-view';
import { MarkdownBody } from '../ui/markdown-body';
import { SummaryStat } from '../ui/summary-stat';
import { OperatorMessage } from '../ui/operator-message';
import { TaskEditor } from '../ui/task-editor';
import { ToolCard } from '../ui/tool-card';
import { VersionLine } from '../ui/version-line';
import { ThemeToggle } from '../ui/theme-toggle';
import { LibraryViewModel } from './library.view-model';

@Component({
  selector: 'app-library',
  providers: [
    LibraryViewModel,
    provideIcons({
      lucideCircleCheck,
      lucideClock,
      lucideCoins,
      lucideCpu,
      lucideFilePlus,
      lucideFolder,
      lucideFolderOpen,
      lucideGitBranch,
      lucideHash,
      lucidePackage,
      lucidePlay,
      lucideSearch,
      lucideTerminal,
      lucideTriangleAlert,
    }),
  ],
  imports: [NgIcon, RouterLink, HlmButtonImports, HlmDialogImports, DetailActions, GivenView, EventRow, MarkdownBody, OperatorMessage, SummaryStat, TaskEditor, ToolCard, VersionLine, ThemeToggle],
  templateUrl: './library.html',
})
export class Library {
  protected readonly vm = inject(LibraryViewModel);

  constructor() {
    void this.vm.init();
  }
}
