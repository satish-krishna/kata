import { version as appVersion } from '../../../../package.json';
import { MockTransport } from './mock-transport';
import { NO_BACKEND } from './kata-transport';
import { runScriptHead, runScriptMid, runScriptTail, PENDING_PERMISSION, seedSpec } from '../../lib/mock';
import type { KataEvent } from '../../lib/events';
import type { Resolved } from '@bindings/Resolved';

const total = (steps: { delay: number }[]) => steps.reduce((a, s) => a + s.delay, 0);

describe('MockTransport', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('plays the head of the scripted run after runSpec', async () => {
    const t = new MockTransport();
    const seen: KataEvent[] = [];
    await t.onRunEvent((_id, e) => seen.push(e));
    await t.runSpec(seedSpec());
    vi.advanceTimersByTime(total(runScriptHead));
    expect(seen).toEqual(runScriptHead.map((s) => s.ev));
  });

  it('opens an address in a new tab with no opener', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      await new MockTransport().openUrl('https://github.com/o/r/pull/1');
      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith('https://github.com/o/r/pull/1', '_blank', 'noopener,noreferrer');
    } finally {
      open.mockRestore();
    }
  });

  it('emits ask.answered then plays the middle on submitAnswer', async () => {
    const t = new MockTransport();
    const seen: KataEvent[] = [];
    await t.onRunEvent((_id, e) => seen.push(e));
    await t.submitAnswer('1', 'q1', [['yes']]);
    expect(seen[0]).toEqual({ type: 'ask.answered', id: 'q1', answers: [['yes']] });
    vi.advanceTimersByTime(total(runScriptMid));
    expect(seen.slice(1)).toEqual(runScriptMid.map((s) => s.ev));
  });

  it('sendMessage on a running mock run emits message.sent, then message.read', async () => {
    vi.setSystemTime(1_000_000);
    const t = new MockTransport();
    const seen: KataEvent[] = [];
    await t.onRunEvent((_id, e) => seen.push(e));
    const id = await t.runSpec(seedSpec());
    vi.advanceTimersByTime(runScriptHead[0].delay);
    seen.length = 0;
    await t.sendMessage(id, 'm1', 'Stop editing the parser');
    expect(seen).toEqual([{ type: 'message.sent', id: 'm1', text: 'Stop editing the parser', sent_at: 1_000_000 + runScriptHead[0].delay }]);
    vi.advanceTimersByTime(600);
    expect(seen.map((e) => e.type).filter((type) => type.startsWith('message.'))).toEqual(['message.sent', 'message.read']);
    expect(seen.find((e) => e.type === 'message.read')).toMatchObject({ id: 'm1' });
  });

  it('sendMessage while the scripted ask is pending emits message.refused waiting-on-operator', async () => {
    const t = new MockTransport();
    const seen: KataEvent[] = [];
    await t.onRunEvent((_id, e) => seen.push(e));
    const id = await t.runSpec(seedSpec());
    vi.advanceTimersByTime(total(runScriptHead));
    seen.length = 0;
    await t.sendMessage(id, 'm1', 'hello');
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([{ type: 'message.refused', id: 'm1', reason: 'waiting-on-operator', text: 'hello' }]);
  });

  it('emits the operator decision then plays the tail on submitDecision', async () => {
    const t = new MockTransport();
    const seen: KataEvent[] = [];
    await t.onRunEvent((_id, e) => seen.push(e));
    await t.submitDecision('1', 'p1', false, 'no');
    expect(seen[0]).toEqual({ type: 'permission.decided', id: 'p1', ...PENDING_PERMISSION, allow: false, decided_by: 'operator', message: 'no' });
    vi.advanceTimersByTime(total(runScriptTail));
    expect(seen.length).toBe(1 + runScriptTail.length);
  });

  it('stops the scripted stream on cancelRun', async () => {
    const t = new MockTransport();
    const seen: KataEvent[] = [];
    await t.onRunEvent((_id, e) => seen.push(e));
    const id = await t.runSpec(seedSpec());
    await t.cancelRun(id);
    vi.advanceTimersByTime(total(runScriptHead));
    expect(seen).toEqual([]);
  });

  it('stops delivering after unlisten', async () => {
    const t = new MockTransport();
    const seen: KataEvent[] = [];
    const off = await t.onRunEvent((_id, e) => seen.push(e));
    off();
    await t.runSpec(seedSpec());
    vi.advanceTimersByTime(total(runScriptHead));
    expect(seen).toEqual([]);
  });

  it('rejects backend-only calls with NO_BACKEND', async () => {
    const t = new MockTransport();
    await expect(t.loadSpec('x.toml')).rejects.toThrow(NO_BACKEND);
    await expect(t.saveSpec('x.toml', seedSpec())).rejects.toThrow(NO_BACKEND);
    await expect(t.exportBundle(seedSpec(), 'out')).rejects.toThrow(NO_BACKEND);
  });

  it('resolves pickers to null', async () => {
    const t = new MockTransport();
    expect(await t.pickDirectory()).toBeNull();
    expect(await t.pickOpenSpec()).toBeNull();
    expect(await t.pickSaveSpec()).toBeNull();
  });

    it('keeps the whole history of a run for a session opened late', async () => {
      const t = new MockTransport();
      await t.onRunEvent(() => undefined);
      const id = await t.runSpec(seedSpec());
      vi.advanceTimersByTime(30000);
      const history = await t.sdlcRunHistory(id);
      expect(history.length).toBeGreaterThan(2);
      expect(history[0].event.type).toBe(runScriptHead[0].ev.type);
      expect(history.map((h) => h.seq)).toEqual(history.map((_, i) => i));
      expect(await t.sdlcRunHistory('no-such-run')).toEqual([]);
    });

  it('has no window to zoom, so the level stays at 100%', async () => {
    expect(await new MockTransport().zoom('in')).toBe(1);
  });
});

describe('MockTransport previewRun', () => {
  const PAIRS = [
    'hook:personal', 'hook:project', 'hook:plugin', 'hook:organization',
    'skill:personal', 'skill:project', 'skill:plugin', 'skill:run-spec',
    'plugin:personal', 'plugin:project', 'plugin:run-spec',
    'instruction:personal', 'instruction:project', 'instruction:kata', 'instruction:run-spec',
    'tool-server:personal', 'tool-server:project', 'tool-server:plugin', 'tool-server:kata',
  ];

  it('returns every R2.1 pair', async () => {
    const r = await new MockTransport().previewRun(seedSpec());
    const seen = new Set(r.items.map((i) => `${i.kind}:${i.source}`));
    for (const pair of PAIRS) expect(seen, pair).toContain(pair);
    expect(Object.keys(r.settings)).toHaveLength(8);
  });

  it('locks hoshin only when required', async () => {
    const t = new MockTransport();
    const find = (r: Resolved) => r.items.find((i) => i.id === 'personal:plugin:hoshin@hoshin');
    const required = { ...seedSpec(), given: { hooks: [], skills: [], plugins: [], instructions: [], tool_servers: [], required_plugins: ['hoshin'] } };
    expect(find(await t.previewRun(required))?.lock?.kind).toBe('required');
    expect(find(await t.previewRun(seedSpec()))?.lock).toBeNull();
  });

  it('names project items after the last folder of the workdir', async () => {
    const t = new MockTransport();
    const a = await t.previewRun({ ...seedSpec(), workdir: 'D:\\ws\\alpha' });
    const b = await t.previewRun({ ...seedSpec(), workdir: 'D:\\ws\\beta' });
    expect(a.items.some((i) => i.source === 'project' && i.name.includes('alpha'))).toBe(true);
    expect(b.items.some((i) => i.name.includes('alpha'))).toBe(false);
  });
});

describe('MockTransport answers every call the backend gained on this branch (F29)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('onCloseAsked asks nothing outside ?demo=close', async () => {
    const t = new MockTransport();
    const seen: unknown[] = [];
    const off = await t.onCloseAsked((a) => seen.push(a));
    await Promise.resolve();
    expect(seen).toEqual([]);
    off();
  });
});

describe('MockTransport versions', () => {
  const withDemo = async (demo: string | null, body: (t: MockTransport) => Promise<void>) => {
    window.history.replaceState({}, '', demo === null ? '/' : `/?demo=${demo}`);
    try {
      await body(new MockTransport());
    } finally {
      window.history.replaceState({}, '', '/');
    }
  };

  it('answers the Workbench version and a found hoshin by default', async () => {
    await withDemo(null, async (t) => {
      const v = await t.appVersions();
      expect(v.workbench).toBe(appVersion);
      expect(v.hoshin).toEqual({ kind: 'found', version: '1.0.0' });
      expect(v.line).toBe(`Workbench ${appVersion} · hoshin 1.0.0`);
      expect(v.copy).toBe(`Kata Workbench ${appVersion}, hoshin 1.0.0`);
    });
  });

  it('answers hoshin not found under ?demo=versions-missing', async () => {
    await withDemo('versions-missing', async (t) => {
      const v = await t.appVersions();
      expect(v.hoshin).toEqual({ kind: 'notFound' });
      expect(v.line).toBe(`Workbench ${appVersion} · hoshin: not found`);
      expect(v.copy).toBe(`Kata Workbench ${appVersion}, hoshin: not found`);
    });
  });

  it('answers the built-in brand, dark, and remembers a picked theme', async () => {
    await withDemo(null, async (t) => {
      expect(await t.brand()).toMatchObject({ kind: 'ready', brand: { shortName: 'Kata', theme: 'dark', source: 'built-in' } });
      await t.setTheme('light');
      expect(await t.brand()).toMatchObject({ kind: 'ready', brand: { theme: 'light' } });
    });
  });

  it('opens light under ?demo=light and answers a refused bundle under ?demo=brand-problem', async () => {
    await withDemo('light', async (t) => expect(await t.brand()).toMatchObject({ brand: { theme: 'light' } }));
    await withDemo('brand-problem', async (t) => expect((await t.brand()).kind).toBe('problem'));
  });

  it('copyText writes the text to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      await new MockTransport().copyText('Kata Workbench 3.3.0');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(writeText).toHaveBeenCalledWith('Kata Workbench 3.3.0');
  });
});

