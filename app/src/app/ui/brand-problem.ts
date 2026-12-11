import { Component, input } from '@angular/core';
import type { BrandProblem } from '../core/brand/brand.store';

/** What the window shows when the backend refused the brand bundle: which bundle, and every problem with it. */
@Component({
  selector: 'app-brand-problem',
  templateUrl: './brand-problem.html',
})
export class BrandProblemPage {
  readonly problem = input.required<BrandProblem>();
}
