import { DatePipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { STATUS_LABEL } from '../lib/events';
import type { KataRunInfo } from '../runner/runner-backend';

/** The runs a host holds, newest first, each with its state; picking one emits its id. */
@Component({
  selector: 'app-run-list',
  imports: [DatePipe],
  templateUrl: './run-list.html',
})
export class RunList {
  readonly runs = input.required<readonly KataRunInfo[]>();
  readonly selectedId = input<string | null>(null);
  readonly pick = output<string>();

  protected readonly labels = STATUS_LABEL;

  protected onKey(event: KeyboardEvent, id: string): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.pick.emit(id);
    }
  }
}
