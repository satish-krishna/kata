/* What a run is given: how a choice is keyed, which rows a preview starts from,
 * and how rows are grouped and labeled. Pure; no Angular, no I/O. */

import type { Given } from '@bindings/Given';
import type { GivenItem } from '@bindings/kata-events';
import type { ItemKind } from '@bindings/ItemKind';
import type { LockReason } from '@bindings/LockReason';
import type { Mode } from '@bindings/Mode';
import type { Resolved } from '@bindings/Resolved';
import type { ResolvedItem } from '@bindings/ResolvedItem';
import type { RunSetting } from '@bindings/RunSetting';
import type { RunSettings } from '@bindings/RunSettings';
import type { SettingSource } from '@bindings/SettingSource';
import type { Source } from '@bindings/Source';
import type { RunGiven } from './events';

export type PresetFrom = {
  workdir: string;
  session: ReadonlySet<string>;
  job: Given | null;
  build: ReadonlySet<string> | null;
};
export type PresetMark = 'kept' | 'job' | 'build' | null;
/** `offWith` is the name of the hook this row is off with (R4.6); absent or null when it is not. */
export type PresetRow = { item: ResolvedItem; key: string; off: boolean; locked: LockReason | null; mark: PresetMark; offWith?: string | null };
export type PresetResult = { rows: PresetRow[]; warnings: string[] };

export type RowEntry = { row: PresetRow; followers: PresetRow[] };
export type SourceGroup = { source: Source; rows: RowEntry[]; count: number; off: number };
export type KindGroup = { kind: ItemKind; label: string; groups: SourceGroup[]; count: number; off: number };

const PROJECT_SOURCES: readonly string[] = ['project', 'project-local'];
const KIND_ORDER: readonly ItemKind[] = ['hook', 'skill', 'plugin', 'instruction', 'tool-server'];
const KIND_LABELS: Record<ItemKind, string> = {
  hook: 'Hooks',
  skill: 'Skills',
  plugin: 'Plugins',
  instruction: 'Standing instructions',
  'tool-server': 'Tool servers',
};
const SOURCE_ORDER: readonly Source[] = ['personal', 'project', 'project-local', 'plugin', 'organization', 'kata', 'run-spec'];

const isFollower = (item: ResolvedItem): boolean => item.lock?.kind === 'follows-plugin';

/** Whether a job or a build can never switch this item off: it is locked on its own, not because it follows its plugin. */
export const isLockedOn = (item: ResolvedItem): item is ResolvedItem & { lock: Exclude<LockReason, { kind: 'follows-plugin' }> } =>
  item.lock !== null && item.lock.kind !== 'follows-plugin';

/** How a choice is keyed across runs: a project item is qualified by the folder it came from. */
export function givenKey(id: string, workdir: string): string {
  if (!PROJECT_SOURCES.includes(id.split(':')[0])) return id;
  const dir = workdir
    .replaceAll('\\', '/')
    .replace(/\/+$/, '')
    .replace(/^([A-Za-z]):/, (_, drive: string) => `${drive.toLowerCase()}:`);
  return `${dir}|${id}`;
}

/** The name part of an id (everything after `<source>:<kind>:`), for an item that is no longer installed. */
function nameOfId(id: string): string {
  return id.split(':').slice(2).join(':') || id;
}

function listedInJob(given: Given): Set<string> {
  return new Set([...given.hooks, ...given.skills, ...given.plugins, ...given.instructions, ...given.tool_servers]);
}

/** The rows a preview starts from, and the warnings that go with them. */
export function presetRows(resolved: Resolved, from: PresetFrom): PresetResult {
  const warnings: string[] = [];
  const jobIds = from.job ? listedInJob(from.job) : null;
  const decide = (item: ResolvedItem): PresetRow => {
    const key = givenKey(item.id, from.workdir);
    // A locked row is as the engine resolved it: on, or off when the run brings its own copy of the plugin.
    const row: PresetRow = { item, key, off: item.lock ? item.off : false, locked: item.lock, mark: null };
    if (item.lock) {
      const listed = (jobIds?.has(item.id) ?? false) || (from.build?.has(key) ?? false);
      if (listed && isLockedOn(item) && !item.off) {
        warnings.push(`The job switches off \`${item.name}\`; its choice was ignored: ${item.lock.text}`);
      }
      return row;
    }
    if (from.build) return from.build.has(key) ? { ...row, off: true, mark: 'build' } : row;
    if (jobIds) return jobIds.has(item.id) ? { ...row, off: true, mark: 'job' } : row;
    return from.session.has(key) ? { ...row, off: true, mark: 'kept' } : row;
  };

  const decided = new Map<string, PresetRow>();
  for (const item of resolved.items) if (!isFollower(item)) decided.set(item.id, decide(item));
  const rows = resolved.items.map((item): PresetRow => {
    const own = decided.get(item.id);
    if (own) return own;
    const plugin = item.lock?.kind === 'follows-plugin' ? decided.get(item.lock.plugin) : undefined;
    return { item, key: givenKey(item.id, from.workdir), off: plugin?.off ?? false, locked: item.lock, mark: plugin?.mark ?? null };
  });
  for (const id of resolved.missing) {
    warnings.push(`This job switches off \`${nameOfId(id)}\`, which is no longer installed; the run starts without it.`);
  }
  return { rows: applyHooks(rows), warnings };
}

/** A row that goes off with a hook (the engine says which: `goes_off_with`) is off while any of those hooks is off,
 *  and says which, the first in list order. When none is off it comes back on. */
function applyHooks(rows: readonly PresetRow[]): PresetRow[] {
  return rows.map((row) => {
    if (row.item.goes_off_with.length === 0) return row;
    const hook = rows.find((r) => r.off && row.item.goes_off_with.includes(r.item.id));
    if (hook) return row.off && row.offWith === hook.item.name ? row : { ...row, off: true, offWith: hook.item.name };
    return row.offWith ? { ...row, off: false, offWith: null } : row;
  });
}

export const isSwitchable = (row: PresetRow): boolean => row.locked === null && row.item.brought_by === null && !row.offWith;

/** The run-spec's `given` section for these rows: the switched-off, switchable items. Always a section. */
export function toGiven(rows: readonly PresetRow[], kind?: Pick<Given, 'required_plugins' | 'build'>): Given {
  const given: Given = { hooks: [], skills: [], plugins: [], instructions: [], tool_servers: [] };
  if (kind?.required_plugins !== undefined) given.required_plugins = kind.required_plugins;
  if (kind?.build !== undefined) given.build = kind.build;
  const lists: Record<ItemKind, string[]> = {
    hook: given.hooks,
    skill: given.skills,
    plugin: given.plugins,
    instruction: given.instructions,
    'tool-server': given.tool_servers,
  };
  for (const row of rows) if (row.off && isSwitchable(row)) lists[row.item.kind].push(row.item.id);
  for (const list of Object.values(lists)) list.sort();
  return given;
}

/** Switch one row; a plugin takes its followers with it, and a hook takes the rows that go off with it. A locked row or a follower is left alone. */
export function toggle(rows: readonly PresetRow[], key: string, off: boolean): PresetRow[] {
  const target = rows.find((r) => r.key === key);
  if (!target || !isSwitchable(target)) return [...rows];
  return applyHooks(rows.map((r) => {
    if (r === target) return { ...r, off };
    const follows = r.item.lock?.kind === 'follows-plugin' && r.item.lock.plugin === target.item.id;
    return follows ? { ...r, off } : r;
  }));
}

/** Rows by kind, then source; followers sit under their plugin. Counts cover top-level rows only. */
export function groupRows(rows: readonly PresetRow[]): KindGroup[] {
  const present = new Set(rows.map((r) => r.item.id));
  const followersOf = new Map<string, PresetRow[]>();
  const top: PresetRow[] = [];
  for (const row of rows) {
    const parent = row.item.brought_by;
    if (parent !== null && present.has(parent)) followersOf.set(parent, [...(followersOf.get(parent) ?? []), row]);
    else top.push(row);
  }
  const result: KindGroup[] = [];
  for (const kind of KIND_ORDER) {
    const groups: SourceGroup[] = [];
    for (const source of SOURCE_ORDER) {
      const entries = top
        .filter((r) => r.item.kind === kind && r.item.source === source)
        .map((row): RowEntry => ({ row, followers: followersOf.get(row.item.id) ?? [] }));
      if (entries.length > 0) groups.push({ source, rows: entries, count: entries.length, off: entries.filter((e) => e.row.off).length });
    }
    if (groups.length === 0) continue;
    result.push({
      kind,
      label: KIND_LABELS[kind],
      groups,
      count: groups.reduce((n, g) => n + g.count, 0),
      off: groups.reduce((n, g) => n + g.off, 0),
    });
  }
  return result;
}

/** How a setting's source reads next to its value. */
export function settingSourceLabel(source: SettingSource, mode: Mode): string {
  switch (source) {
    case 'run-spec': return mode === 'sdlc' ? 'Kata itself' : 'the job';
    case 'kata-default': return 'Kata itself';
    case 'personal': return 'personal setup';
    case 'project':
    case 'project-local': return 'project';
    case 'organization': return 'your organization';
    case 'claude-default': return "Claude's default";
    case 'claude-report': return 'reported by Claude';
  }
}

/** How an item's source reads on its row and in the environment list. */
export function itemSourceLabel(source: Source): string {
  switch (source) {
    case 'personal': return 'personal setup';
    case 'project':
    case 'project-local': return 'project';
    case 'plugin': return 'plugin';
    case 'organization': return 'organization';
    case 'kata': return 'Kata itself';
    case 'run-spec': return 'run-spec';
  }
}

const KIND_NAMES: Record<ItemKind, string> = {
  hook: 'hook',
  skill: 'skill',
  plugin: 'plugin',
  instruction: 'standing instruction',
  'tool-server': 'tool server',
};

/** The kind of one item, singular, for a row that sits under a plugin. */
export function itemKindName(kind: ItemKind): string {
  return KIND_NAMES[kind];
}

/** What a row's mark says about where its state came from. */
export function markLabel(mark: PresetMark): string | null {
  switch (mark) {
    case 'kept': return 'kept from an earlier run';
    case 'job': return "the job's choice";
    case 'build': return "the build's choice";
    case null: return null;
  }
}

/** The rows a finished or live run recorded, shaped like a preview's so the same list draws both. A row Claude reported
 *  that Kata did not know has no source, so no group to sit in; the caller shows those apart. */
export function recordedRows(items: readonly GivenItem[]): PresetRow[] {
  const rows: PresetRow[] = [];
  for (const i of items) {
    if (i.source == null) continue;
    const item: ResolvedItem = {
      id: i.id, kind: i.kind, source: i.source, name: i.name, detail: i.detail, path: null,
      brought_by: i.brought_by ?? null, lock: i.lock ?? null, off: i.off, goes_off_with: [],
    };
    rows.push({ item, key: i.id, off: i.off, locked: item.lock, mark: null });
  }
  return rows;
}

/** The mode a recorded run was made in: AI-SDLC when its options name a required plugin. */
export function modeOf(given: RunGiven): Mode {
  return (given.options?.required_plugins.length ?? 0) > 0 ? 'sdlc' : 'workbench';
}

/** One setting row of a run preview: its value and where it comes from. */
export type PreviewSettingRow = { label: string; value: string; source: string };

/** Seconds as `45 s`, `30 min`, `1 h 30 min`. */
export function duration(secs: number): string {
  if (!Number.isFinite(secs) || secs < 60) return `${secs} s`;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  return [h > 0 ? `${h} h` : '', m > 0 ? `${m} min` : '', s > 0 ? `${s} s` : ''].filter(Boolean).join(' ');
}

/** The eight settings of a run, each as a value and where it comes from. A limit nobody set reads "none". */
export function settingRows(settings: RunSettings, mode: Mode): PreviewSettingRow[] {
  const row = (label: string, s: RunSetting, show: (v: string) => string, unset: string): PreviewSettingRow => ({
    label,
    value: s.value === null ? unset : show(s.value),
    source: settingSourceLabel(s.source, mode),
  });
  const same = (v: string) => v;
  const secs = (v: string) => duration(Number(v));
  return [
    row('Model', settings.model, same, 'default'),
    row('Effort level', settings.effort, same, 'default'),
    row('Permission posture', settings.permission_posture, same, 'none'),
    row('Empty room', settings.empty_room, same, 'none'),
    row('Answer deadline', settings.answer_deadline, secs, 'waits until answered'),
    row('Time limit', settings.time_limit, secs, 'none'),
    row('Turn cap', settings.turn_cap, same, 'none'),
    row('Spending ceiling', settings.spending_ceiling, (v) => `$${v}`, 'none'),
  ];
}
