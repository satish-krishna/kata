import { Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideLibrary } from '@ng-icons/lucide';
import { RouterLink } from '@angular/router';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { KataChangesScreen } from '../runner/changes-screen';
import { ChangesPageViewModel } from './changes-page.view-model';

/** The Workbench's `/changes` route: the change screens for a hoshin 2.x repository, over the Workbench's backends. */
@Component({
  selector: 'app-changes-page',
  host: { class: 'wb' },
  imports: [NgIcon, RouterLink, HlmButtonImports, KataChangesScreen],
  providers: [ChangesPageViewModel, provideIcons({ lucideLibrary })],
  templateUrl: './changes-page.html',
})
export class ChangesPage {
  protected readonly vm = inject(ChangesPageViewModel);
}
