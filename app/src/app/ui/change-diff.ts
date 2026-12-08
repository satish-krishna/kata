import { Component, input } from '@angular/core';
import type { HoshinDiffFile } from '@bindings/HoshinDiffFile';
import type { HoshinLineKind } from '@bindings/HoshinLineKind';

const MARK: Record<HoshinLineKind, string> = { context: ' ', added: '+', removed: '-' };

/* One changed file's hunks as `kata_sdlc::repo::diff` read them, with both line numbers; `line` marks the line a review
 * finding names. */
@Component({
  selector: 'app-change-diff',
  templateUrl: './change-diff.html',
})
export class ChangeDiff {
  readonly file = input.required<HoshinDiffFile>();
  readonly line = input<number | null>(null);

  protected mark(kind: HoshinLineKind): string {
    return MARK[kind];
  }
}
