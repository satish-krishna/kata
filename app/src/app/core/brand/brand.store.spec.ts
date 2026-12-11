import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import type { BrandLoad } from '@bindings/BrandLoad';
import { ToastStore } from '../toast/toast.store';
import { KataTransport } from '../transport/kata-transport';
import { MockTransport } from '../transport/mock-transport';
import { BrandStore } from './brand.store';

const harbor: BrandLoad = {
  kind: 'ready',
  brand: {
    name: 'Harbor Support Desk',
    shortName: 'Harbor',
    tagline: 'Sample brand.',
    css: ':root { --brand-background: #f7fafc; }',
    fontsCss: "@font-face { font-family: 'X'; }",
    logoMark: 'data:image/svg+xml;base64,AAAA',
    favicon: 'data:image/svg+xml;base64,BBBB',
    theme: 'light',
    source: '/brands/harbor',
  },
};

function setup(answer?: BrandLoad, setTheme?: () => Promise<void>) {
  const transport = new MockTransport();
  if (answer) vi.spyOn(transport, 'brand').mockResolvedValue(answer);
  if (setTheme) vi.spyOn(transport, 'setTheme').mockImplementation(setTheme);
  const toasts = { error: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: KataTransport, useValue: transport },
      { provide: ToastStore, useValue: toasts },
    ],
  });
  const doc = TestBed.inject(DOCUMENT);
  const link = doc.createElement('link');
  link.id = 'brand-favicon';
  doc.head.appendChild(link);
  return { store: TestBed.inject(BrandStore), doc, link, transport, toasts };
}

describe('BrandStore', () => {
  afterEach(() => {
    for (const id of ['kata-brand', 'kata-brand-fonts', 'brand-favicon']) document.getElementById(id)?.remove();
    document.documentElement.classList.remove('dark');
  });

  it("applies the backend's brand to the page: stylesheet after the app's, fonts, favicon, title and theme", async () => {
    const { store, doc, link } = setup(harbor);
    await store.load();
    expect(doc.getElementById('kata-brand')?.textContent).toBe(':root { --brand-background: #f7fafc; }');
    expect(doc.getElementById('kata-brand-fonts')?.textContent).toContain('@font-face');
    const sheet = doc.getElementById('kata-brand');
    expect(sheet?.parentElement).toBe(doc.head);
    expect(doc.getElementById('kata-brand-fonts')!.compareDocumentPosition(sheet!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.href).toBe('data:image/svg+xml;base64,BBBB');
    expect(doc.title).toBe('Harbor Support Desk');
    expect(store.theme()).toBe('light');
    expect(doc.documentElement.classList.contains('dark')).toBe(false);
    expect(store.shortName()).toBe('Harbor');
    expect(store.problem()).toBeNull();
  });

  it('opens the built-in brand dark in a plain browser', async () => {
    const { store, doc } = setup();
    await store.load();
    expect(store.theme()).toBe('dark');
    expect(doc.documentElement.classList.contains('dark')).toBe(true);
    expect(store.shortName()).toBe('Kata');
  });

  it('holds a refused bundle as a problem and applies nothing', async () => {
    const { store, doc } = setup({ kind: 'problem', source: '/brands/bad', issues: ['brand.json: schemaVersion must be 1'] });
    await store.load();
    expect(store.problem()).toEqual({ source: '/brands/bad', issues: ['brand.json: schemaVersion must be 1'] });
    expect(store.brand()).toBeNull();
    expect(doc.getElementById('kata-brand')).toBeNull();
  });

  it('toggles the theme and has the backend remember it', async () => {
    const { store, doc, transport } = setup();
    const save = vi.spyOn(transport, 'setTheme');
    await store.load();
    await store.toggleTheme();
    expect(store.theme()).toBe('light');
    expect(doc.documentElement.classList.contains('dark')).toBe(false);
    expect(save).toHaveBeenCalledWith('light');
  });

  it('keeps the new theme and says so when it cannot be remembered', async () => {
    const { store, toasts } = setup(undefined, () => Promise.reject(new Error('read-only home')));
    await store.load();
    await store.toggleTheme();
    expect(store.theme()).toBe('light');
    expect(toasts.error).toHaveBeenCalledWith(expect.stringContaining('read-only home'));
  });
});
