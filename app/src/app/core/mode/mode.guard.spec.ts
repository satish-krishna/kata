import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import type { Settings } from '@bindings/Settings';
import { KataTransport } from '../transport/kata-transport';
import { ModeStore } from './mode.store';
import { modeGuard } from './mode.guard';

function run(settings: Settings, beforeGuard?: (s: ModeStore) => Promise<void>) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: KataTransport, useValue: { sdlcSettings: () => Promise.resolve(settings), sdlcSaveSettings: () => Promise.resolve() } },
    ],
  });
  vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const go = async () => {
    if (beforeGuard) await beforeGuard(TestBed.inject(ModeStore));
    return (await TestBed.runInInjectionContext(() =>
      modeGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    )) as boolean | UrlTree;
  };
  return { go, url: (t: boolean | UrlTree) => (t instanceof UrlTree ? TestBed.inject(Router).serializeUrl(t) : t) };
}

describe('modeGuard', () => {
  it('sends a first launch with no saved mode to /mode', async () => {
    const { go, url } = run({ mode: null, remember: true, tickets: { enabled: false, jiraEmail: null } });
    expect(url(await go())).toBe('/mode');
  });

  it('opens a remembered AI-SDLC mode at /changes', async () => {
    const { go, url } = run({ mode: 'sdlc', remember: true, tickets: { enabled: false, jiraEmail: null } });
    expect(url(await go())).toBe('/changes');
  });

  it('lets a remembered workbench mode through', async () => {
    const { go } = run({ mode: 'workbench', remember: true, tickets: { enabled: false, jiraEmail: null } });
    expect(await go()).toBe(true);
  });

  it('lets an un-remembered sdlc mode through to the workbench', async () => {
    const { go } = run({ mode: 'sdlc', remember: false, tickets: { enabled: false, jiraEmail: null } });
    expect(await go()).toBe(true);
  });

  it('redirects a remembered sdlc launch once, then lets the operator through', async () => {
    const { go, url } = run({ mode: 'sdlc', remember: true, tickets: { enabled: false, jiraEmail: null } });
    expect(url(await go())).toBe('/changes');
    expect(await go()).toBe(true);
  });

  it('falls back to /mode when the settings read fails, and a later load retries', async () => {
    const good: Settings = { mode: 'workbench', remember: true, tickets: { enabled: false, jiraEmail: null } };
    const sdlcSettings = vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue(good);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: KataTransport, useValue: { sdlcSettings, sdlcSaveSettings: () => Promise.resolve() } }],
    });
    const router = TestBed.inject(Router);
    const result = (await TestBed.runInInjectionContext(() =>
      modeGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    )) as UrlTree;
    expect(router.serializeUrl(result)).toBe('/mode');
    expect(await TestBed.inject(ModeStore).load()).toEqual(good);
    expect(sdlcSettings).toHaveBeenCalledTimes(2);
  });

  it('stops redirecting once the operator has chosen this session', async () => {
    const { go } = run({ mode: null, remember: false, tickets: { enabled: false, jiraEmail: null } }, async (s) => {
      await s.choose('workbench', false);
    });
    expect(await go()).toBe(true);
  });
});
