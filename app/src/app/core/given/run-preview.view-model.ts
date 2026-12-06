import { Injectable, inject, signal } from '@angular/core';
import type { RunSpec } from '@bindings/RunSpec';
import { groupRows, itemSourceLabel, presetRows, settingRows, toGiven, toggle, type PresetFrom, type PresetRow } from '../../lib/given';
import type { PreviewEnvRow, PreviewSettingRow } from '../../ui/run-preview-dialog';
import { KataTransport } from '../transport/kata-transport';
import { GivenStore } from './given.store';

export { duration, settingRows } from '../../lib/given';

export type PreviewRequest = {
  spec: RunSpec;
  workdir: string;
  /** What the preview starts from; the workdir is the request's own. */
  from: Omit<PresetFrom, 'workdir'>;
};

type Pending = { spec: RunSpec; workdir: string; resolve: (spec: RunSpec | null) => void; reject: (e: unknown) => void };

/** The preview before a run: what the run will be given and run with, and the engineer's choices on it. */
@Injectable()
export class RunPreviewViewModel {
  private readonly transport = inject(KataTransport);
  private readonly givens = inject(GivenStore);

  private readonly rows = signal<PresetRow[]>([]);
  private pending: Pending | null = null;
  private token = 0;

  readonly isOpen = signal(false);
  readonly busy = signal(false);
  readonly title = signal('Run preview');
  readonly settings = signal<PreviewSettingRow[]>([]);
  readonly env = signal<PreviewEnvRow[]>([]);
  readonly warnings = signal<string[]>([]);
  /** True when the resolver left the setup out: the run is in the empty room. */
  readonly emptyRoom = signal(false);
  readonly groups = () => groupRows(this.rows());

  /** Open the preview; resolves with the run-spec to run (its `given` set from the switches) or null when cancelled. */
  open(req: PreviewRequest): Promise<RunSpec | null> {
    this.close(null);
    const token = ++this.token;
    const result = new Promise<RunSpec | null>((resolve, reject) => {
      this.pending = { spec: req.spec, workdir: req.workdir, resolve, reject };
    });
    this.isOpen.set(true);
    this.busy.set(true);
    this.transport.previewRun(req.spec).then(
      (resolved) => {
        if (token !== this.token) return;
        const preset = presetRows(resolved, { ...req.from, workdir: req.workdir });
        this.rows.set(preset.rows);
        this.emptyRoom.set(resolved.empty_room);
        this.warnings.set(preset.warnings);
        this.settings.set(settingRows(resolved.settings, 'workbench'));
        this.env.set(resolved.env.map((e) => ({ name: e.name, source: itemSourceLabel(e.source), apiKey: e.api_key })));
        this.busy.set(false);
      },
      (error: unknown) => {
        if (token !== this.token) return;
        const failed = this.pending;
        this.pending = null;
        this.close(null);
        failed?.reject(error);
      },
    );
    return result;
  }

  toggle(key: string, off: boolean): void {
    this.rows.update((rows) => toggle(rows, key, off));
  }

  start(): void {
    const pending = this.pending;
    if (this.busy() || !pending) return;
    this.givens.remember(this.rows(), pending.workdir);
    const spec = { ...pending.spec, given: toGiven(this.rows(), pending.spec.given ?? undefined) };
    this.close(spec);
  }

  cancel(): void {
    this.close(null);
  }

  private close(result: RunSpec | null): void {
    const pending = this.pending;
    this.pending = null;
    this.token++;
    this.isOpen.set(false);
    this.busy.set(false);
    this.rows.set([]);
    this.settings.set([]);
    this.env.set([]);
    this.warnings.set([]);
    this.emptyRoom.set(false);
    pending?.resolve(result);
  }
}
