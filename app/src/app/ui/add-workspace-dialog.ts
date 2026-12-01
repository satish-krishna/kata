import { Component, computed, input, output } from '@angular/core';
import type { Layout } from '@bindings/Layout';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideFolder } from '@ng-icons/lucide';
import type { BrnDialogState } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmTableImports } from '@spartan-ng/helm/table';
import {
  contextLabel,
  isSetUp,
  repoRows,
  systemNames,
  type RepoRole,
  type RepoRow,
  type WorkspaceCandidate,
} from '../lib/sdlc-workspace';
import { Field } from './field';
import { Segmented } from './segmented';

const ROLE: Record<RepoRole, string> = { master: 'master', product: 'product', 'not-checked-out': 'product' };

/* Add workspace: pick the layout (multiple repos or single repo) and folder, inspect that exact folder without
 * walking the directory tree, and add it (or run setup for an un-set-up multi-repo folder). */
@Component({
  selector: 'app-add-workspace-dialog',
  host: { class: 'contents' },
  providers: [provideIcons({ lucideFolder })],
  imports: [HlmDialogImports, HlmButtonImports, HlmInputImports, HlmTableImports, NgIcon, Field, Segmented],
  templateUrl: './add-workspace-dialog.html',
})
export class AddWorkspaceDialog {
  readonly open = input.required<boolean>();
  readonly layout = input.required<Layout>();
  readonly folder = input.required<string | null>();
  /** The scanned folder to confirm, or null before a folder is picked or while scanning. */
  readonly candidate = input.required<WorkspaceCandidate | null>();
  readonly scanning = input(false);
  readonly scanError = input<string | null>(null);

  readonly layoutChange = output<Layout>();
  readonly pickFolder = output<void>();
  readonly setup = output<void>();
  readonly add = output<void>();
  readonly cancel = output<void>();

  protected readonly layoutOptions = computed<{ value: Layout; label: string; disabled: boolean }[]>(() => [
    { value: 'workspace', label: 'Multiple repos', disabled: this.scanning() },
    { value: 'single-repo', label: 'Single repo', disabled: this.scanning() },
  ]);
  protected readonly layoutHint = computed(() =>
    this.layout() === 'single-repo'
      ? 'One git repository that is its own master and holds its apps in folders.'
      : 'A folder holding one master repo and the product repos beside it.',
  );

  protected readonly ready = computed(() => {
    const c = this.candidate();
    return c !== null && isSetUp(c.scan);
  });
  protected readonly masters = computed(() => {
    const m = this.candidate()?.scan.master;
    return m?.kind === 'many' ? m.repos : [];
  });
  protected readonly canAdd = computed(() => {
    const c = this.candidate();
    return (
      !this.scanning() &&
      this.scanError() === null &&
      c !== null &&
      !c.scan.no_repositories &&
      c.scan.marker_error === null &&
      this.masters().length <= 1 &&
      this.ready()
    );
  });
  protected readonly canSetup = computed(() => {
    const c = this.candidate();
    return (
      !this.scanning() &&
      this.scanError() === null &&
      c !== null &&
      !c.scan.no_repositories &&
      c.scan.marker_error === null &&
      this.masters().length <= 1 &&
      !this.ready() &&
      c.scan.setup_offered
    );
  });
  protected readonly systems = computed(() => {
    const c = this.candidate();
    return c ? systemNames(c.scan) : [];
  });
  protected readonly rows = computed<RepoRow[]>(() => {
    const c = this.candidate();
    return c ? repoRows(c.scan, c.contexts) : [];
  });

  protected onLayout(next: Layout): void {
    if (!this.scanning() && next !== this.layout()) this.layoutChange.emit(next);
  }

  protected role(role: RepoRole): string {
    return ROLE[role];
  }

  protected state(r: RepoRow) {
    return contextLabel(r.context);
  }

  /** Escape and a backdrop click close the overlay from inside; surface that as cancel. */
  protected onState(state: BrnDialogState): void {
    if (state === 'closed' && this.open()) this.cancel.emit();
  }
}
