import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import type { BrandView } from '@bindings/BrandView';
import type { Theme } from '@bindings/Theme';
import { ToastStore } from '../toast/toast.store';
import { KataTransport } from '../transport/kata-transport';

/** A bundle the backend refused: where it came from and every problem with it. */
export interface BrandProblem {
  readonly source: string;
  readonly issues: readonly string[];
}

/**
 * The brand the Workbench runs under. The backend finds the bundle, checks it and renders its stylesheet
 * (`brand.rs`); this store asks once at start-up, before the first screen renders, and applies the answer to the page:
 * the stylesheet after `styles.css`, the bundle's fonts, the favicon, the title and the theme class. A bundle the
 * backend refused leaves the page on the built-in brand and shows the problem page instead of the screens.
 */
@Injectable({ providedIn: 'root' })
export class BrandStore {
  private readonly document = inject(DOCUMENT);
  private readonly transport = inject(KataTransport);
  private readonly toasts = inject(ToastStore);

  /** The brand in use; null until the backend answers, and when it refused the bundle. */
  readonly brand = signal<BrandView | null>(null);
  /** The refused bundle and its problems; null when there are none. */
  readonly problem = signal<BrandProblem | null>(null);
  /** The theme the window shows. */
  readonly theme = signal<Theme>('dark');
  /** The product's short name, for the few places that name it; the built-in one until the backend answers. */
  readonly shortName = computed(() => this.brand()?.shortName ?? 'Kata');

  async load(): Promise<void> {
    let answer;
    try {
      answer = await this.transport.brand();
    } catch (err) {
      this.problem.set({ source: 'the brand bundle', issues: [String(err)] });
      return;
    }
    if (answer.kind === 'problem') {
      this.problem.set({ source: answer.source, issues: answer.issues });
      return;
    }
    const brand = answer.brand;
    this.brand.set(brand);
    this.style('kata-brand-fonts', brand.fontsCss ?? '');
    this.style('kata-brand', brand.css);
    if (brand.favicon) this.favicon(brand.favicon);
    this.document.title = brand.name;
    this.show(brand.theme);
  }

  /** Switch between the light and the dark theme, and have the backend remember the choice. */
  async toggleTheme(): Promise<void> {
    const next: Theme = this.theme() === 'dark' ? 'light' : 'dark';
    this.show(next);
    try {
      await this.transport.setTheme(next);
    } catch (err) {
      this.toasts.error(`Failed to remember the theme: ${err}`);
    }
  }

  private show(theme: Theme): void {
    this.theme.set(theme);
    this.document.documentElement.classList.toggle('dark', theme === 'dark');
  }

  /** Put `css` in the `<style>` element `id`, made at the end of `<head>` the first time, so it follows `styles.css`. */
  private style(id: string, css: string): void {
    let el = this.document.getElementById(id);
    if (!el) {
      el = this.document.createElement('style');
      el.id = id;
      this.document.head.appendChild(el);
    }
    el.textContent = css;
  }

  private favicon(href: string): void {
    const link = this.document.getElementById('brand-favicon');
    if (link instanceof HTMLLinkElement) {
      link.type = href.startsWith('data:image/svg') ? 'image/svg+xml' : '';
      link.href = href;
    }
  }
}
