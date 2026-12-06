import { Component } from '@angular/core';
import { KataChangesScreen } from '../runner/changes-screen';

/** The Workbench's `/changes` route: the change screens for a hoshin 2.x repository, over the Workbench's backends. */
@Component({
  selector: 'app-changes-page',
  host: { class: 'wb' },
  imports: [KataChangesScreen],
  templateUrl: './changes-page.html',
})
export class ChangesPage {}
