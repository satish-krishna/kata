import { Component, computed, input, output } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMoon, lucideSun } from '@ng-icons/lucide';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import type { Theme } from '@bindings/Theme';

/** The status bar's switch between the brand's light and dark themes. It shows the theme a click moves to. */
@Component({
  selector: 'app-theme-toggle',
  host: { class: 'contents' },
  imports: [NgIcon, HlmButtonImports],
  providers: [provideIcons({ lucideMoon, lucideSun })],
  templateUrl: './theme-toggle.html',
})
export class ThemeToggle {
  readonly theme = input.required<Theme>();
  readonly toggle = output<void>();
  protected readonly label = computed(() => (this.theme() === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'));
}
