import { TauriTransport, type TauriIpc } from './tauri-transport';
import { seedSpec } from '../../lib/mock';
import type { KataEvent } from '../../lib/events';
import type { Settings } from '@bindings/Settings';
import type { CloseOutcome } from '@bindings/CloseOutcome';

const spec = seedSpec();
const settings: Settings = { mode: 'sdlc', remember: true, tickets: { enabled: false, jiraEmail: null } };
const FILTERS = [{ name: 'Run-spec', extensions: ['toml', 'json'] }];

function fakeIpc() {
  return {
    invoke: vi.fn(() => Promise.resolve(undefined)),
    listen: vi.fn(() => Promise.resolve(() => undefined)),
    open: vi.fn(() => Promise.resolve('/picked')),
    save: vi.fn(() => Promise.resolve('/saved.toml')),
  };
}
const asIpc = (f: ReturnType<typeof fakeIpc>) => f as unknown as TauriIpc;

type Row = [string, (t: TauriTransport) => unknown, string, Record<string, unknown> | undefined];
const rows: Row[] = [
  ['changesReady', (t) => t.changesReady('/w'), 'changes_ready', { workdir: '/w' }],
  ['changesRepo', (t) => t.changesRepo('/w'), 'changes_repo', { folder: '/w' }],
  ['changesShow', (t) => t.changesShow('/w', 's', 'c'), 'changes_show', { folder: '/w', system: 's', change: 'c' }],
  ['changesDelete', (t) => t.changesDelete('/w', 's', 'c'), 'changes_delete', { folder: '/w', system: 's', change: 'c' }],
  ['changesSet', (t) => t.changesSet('/w', 's', 'c', 'acceptIntent'), 'changes_set', { folder: '/w', system: 's', change: 'c', action: 'acceptIntent' }],
  ['changesCheck', (t) => t.changesCheck('/w', 's', 'c'), 'changes_check', { folder: '/w', system: 's', change: 'c' }],
  ['changesRunSpec', (t) => t.changesRunSpec('/w', { kind: 'context', system: 's' }), 'changes_runspec', { folder: '/w', request: { kind: 'context', system: 's' } }],
  ['catalog', (t) => t.catalog('/w'), 'catalog', { workdir: '/w' }],
  ['listRuns', (t) => t.listRuns(), 'list_runs', undefined],
  ['loadRun', (t) => t.loadRun('r1'), 'load_run', { id: 'r1' }],
  ['loadSpec', (t) => t.loadSpec('a.toml'), 'load_spec', { path: 'a.toml' }],
  ['saveSpec', (t) => t.saveSpec('a.toml', spec), 'save_spec', { path: 'a.toml', spec }],
  ['validateSpec', (t) => t.validateSpec(spec), 'validate_spec', { spec }],
  ['previewRun', (t) => t.previewRun(spec), 'preview_run', { spec }],
  ['runSpec', (t) => t.runSpec(spec), 'run_spec', { spec }],
  ['runSpec with a group', (t) => t.runSpec(spec, 'build:commerce/c'), 'run_spec', { spec, group: 'build:commerce/c' }],
  ['openUrl', (t) => t.openUrl('https://github.com/o/r/pull/1'), 'open_url', { url: 'https://github.com/o/r/pull/1' }],
  ['cancelRun', (t) => t.cancelRun('7'), 'cancel_run', { runId: '7' }],
  ['submitAnswer', (t) => t.submitAnswer('7', 'q', [['a']]), 'submit_answer', { runId: '7', id: 'q', answers: [['a']] }],
  ['submitDecision', (t) => t.submitDecision('7', 'p', true, null), 'submit_decision', { runId: '7', id: 'p', allow: true, message: null }],
  ['sendMessage', (t) => t.sendMessage('7', 'm1', 'Stop editing the parser'), 'send_message', { runId: '7', id: 'm1', text: 'Stop editing the parser' }],
  ['listKatas', (t) => t.listKatas(), 'list_katas', undefined],
  ['loadKata', (t) => t.loadKata('k'), 'load_kata', { name: 'k' }],
  ['saveKata', (t) => t.saveKata(spec), 'save_kata', { spec }],
  ['listPresets', (t) => t.listPresets(), 'list_presets', undefined],
  ['savePreset', (t) => t.savePreset('n', 'b'), 'save_preset', { name: 'n', body: 'b' }],
  ['exportBundle', (t) => t.exportBundle(spec, 'out'), 'export_bundle', { spec, out: 'out' }],
  ['sdlcSettings', (t) => t.sdlcSettings(), 'sdlc_settings', undefined],
  ['sdlcSaveSettings', (t) => t.sdlcSaveSettings(settings), 'sdlc_save_settings', { settings }],
  ['sdlcRunHistory', (t) => t.sdlcRunHistory('7'), 'sdlc_run_history', { runId: '7' }],
  ['sdlcCloseAnswer', (t) => t.sdlcCloseAnswer(true), 'sdlc_close_answer', { confirm: true }],
  ['zoom', (t) => t.zoom('in'), 'zoom', { step: 'in' }],
  ['appVersions', (t) => t.appVersions(), 'app_versions', undefined],
  ['brand', (t) => t.brand(), 'get_brand', undefined],
  ['setTheme', (t) => t.setTheme('light'), 'set_theme', { theme: 'light' }],
];

describe('TauriTransport', () => {
  it.each(rows)('%s invokes the right command', async (_name, call, cmd, payload) => {
    const ipc = fakeIpc();
    await call(new TauriTransport(asIpc(ipc)));
    expect(ipc.invoke).toHaveBeenCalledTimes(1);
    const args = ipc.invoke.mock.calls[0] as unknown[];
    expect(args[0]).toBe(cmd);
    expect(args[1]).toEqual(payload);
  });

  it('copyText writes to the system clipboard through the browser and invokes no command', async () => {
    const ipc = fakeIpc();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      await new TauriTransport(asIpc(ipc)).copyText('Kata Workbench 3.3.0');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(writeText).toHaveBeenCalledWith('Kata Workbench 3.3.0');
    expect(ipc.invoke).not.toHaveBeenCalled();
  });

  it('opens the native dialogs with the run-spec filters', async () => {
    const ipc = fakeIpc();
    const t = new TauriTransport(asIpc(ipc));
    expect(await t.pickDirectory()).toBe('/picked');
    expect(ipc.open).toHaveBeenLastCalledWith({ directory: true, multiple: false });
    await t.pickOpenSpec();
    expect(ipc.open).toHaveBeenLastCalledWith({ multiple: false, filters: FILTERS });
    expect(await t.pickSaveSpec()).toBe('/saved.toml');
    expect(ipc.save).toHaveBeenCalledWith({ filters: FILTERS });
  });

  it('unwraps the { runId, event } payload of kata://event and hands the id over as a string', async () => {
    const ipc = fakeIpc();
    const t = new TauriTransport(asIpc(ipc));
    const seen: [string, KataEvent][] = [];
    await t.onRunEvent((runId, e) => seen.push([runId, e]));
    const [event, handler] = ipc.listen.mock.calls[0] as unknown as [string, (e: { payload: { runId: number; event: KataEvent } }) => void];
    expect(event).toBe('kata://event');
    const ev: KataEvent = { type: 'log', level: 'info', message: 'x' };
    handler({ payload: { runId: 3, event: ev } });
    expect(seen).toEqual([['3', ev]]);
  });

  it('hands the position of a relayed event over with it', async () => {
    const ipc = fakeIpc();
    const t = new TauriTransport(asIpc(ipc));
    const seen: [string, KataEvent, number | undefined][] = [];
    await t.onRunEvent((runId, e, seq) => seen.push([runId, e, seq]));
    const [, handler] = ipc.listen.mock.calls[0] as unknown as [string, (e: { payload: { runId: number; seq: number; event: KataEvent } }) => void];
    const event = { type: 'turn', n: 1 } as KataEvent;
    handler({ payload: { runId: 7, seq: 12, event } });
    expect(seen).toEqual([['7', event, 12]]);
  });

  it.each([
    ['onCloseAsked', 'sdlc://close-asked', { type: 'ask', running: [{ what: 'a run in /work/shop' }] } as CloseOutcome],
  ] as const)('%s hands the payload of %s over as it is', async (method, channel, payload) => {
    const ipc = fakeIpc();
    const t = new TauriTransport(asIpc(ipc));
    const seen: unknown[] = [];
    await (t[method] as (cb: (p: unknown) => void) => Promise<() => void>)((p) => seen.push(p));
    const [event, handler] = ipc.listen.mock.calls[0] as unknown as [string, (e: { payload: unknown }) => void];
    expect(event).toBe(channel);
    handler({ payload });
    expect(seen).toEqual([payload]);
  });

  it('runSpec resolves to the run id the backend returned', async () => {
    const ipc = fakeIpc();
    ipc.invoke.mockResolvedValueOnce('12' as never);
    expect(await new TauriTransport(asIpc(ipc)).runSpec(spec)).toBe('12');
  });
});
