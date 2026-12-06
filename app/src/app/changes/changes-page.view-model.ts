import { Injectable, inject } from '@angular/core';
import { ModeStore } from '../core/mode/mode.store';
import { ToastStore } from '../core/toast/toast.store';

/** The `/changes` route's own chrome: the switch back to the Workbench mode. */
@Injectable()
export class ChangesPageViewModel {
  private readonly modes = inject(ModeStore);
  private readonly toasts = inject(ToastStore);

  toWorkbench(): void {
    void this.modes.switchTo('workbench').catch((e: unknown) => this.toasts.error(`Failed to switch mode: ${e}`));
  }
}
