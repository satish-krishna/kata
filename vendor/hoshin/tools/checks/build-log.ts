// Reads a build log, build-log.jsonl in the change folder: one JSON object per line, appended as the build
// moves each task along, so a tool can show where every task stands by reading the last line of each task.
import type { Problem } from '../common/types.ts';

/** The statuses a task can have, in the order a task usually passes through them. */
export const TASK_STATUSES = ['planned', 'in-progress', 'red', 'green', 'done', 'blocked'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type LogEntry = { at: string; task: string; title?: string; status: TaskStatus; scenarios: string[]; comment?: string; commit?: string; line: number };
export type TaskState = { task: string; title: string; status: TaskStatus; scenarios: string[]; comment: string | null; line: number };
export type BuildLog = { entries: LogEntry[]; tasks: Map<string, TaskState>; problems: Problem[] };

const FIELDS = new Set(['at', 'task', 'title', 'status', 'scenarios', 'comment', 'commit']);
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** Reads every line; `scenarios` is the spec's scenario IDs, or null when there is no spec to hold the log to. */
export function readBuildLog(text: string, file: string, scenarios: ReadonlySet<string> | null): BuildLog {
  const problems: Problem[] = [];
  const entries: LogEntry[] = [];
  const tasks = new Map<string, TaskState>();
  let last = '';
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    if (raw.trim() === '') return;
    const problem = (message: string): void => {
      problems.push({ file, line, message });
    };
    let v: unknown;
    try {
      v = JSON.parse(raw);
    } catch {
      problem('not a JSON object on one line');
      return;
    }
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      problem('not a JSON object on one line');
      return;
    }
    const o = v as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!FIELDS.has(k)) problem(`unknown field ${k}`);
    const at = typeof o['at'] === 'string' && TIME.test(o['at']) ? o['at'] : null;
    if (at === null) problem('at is not a date and time such as 2026-12-06T12:00:00Z');
    else if (Date.parse(at) < Date.parse(last)) problem(`at ${at} is earlier than the line before it`);
    const task = typeof o['task'] === 'string' && /^T\d+$/.test(o['task']) ? o['task'] : null;
    if (task === null) problem('task is not a task ID such as T1');
    const status = TASK_STATUSES.find((s) => s === o['status']) ?? null;
    if (status === null) problem(`status is not one of ${TASK_STATUSES.join(', ')}`);
    const list = Array.isArray(o['scenarios']) && o['scenarios'].every((s) => typeof s === 'string') ? (o['scenarios'] as string[]) : null;
    if (list === null) problem('scenarios is not a list of scenario IDs');
    for (const key of ['title', 'comment', 'commit'] as const) if (o[key] !== undefined && typeof o[key] !== 'string') problem(`${key} is not text`);
    if (typeof o['commit'] === 'string' && !/^[0-9a-f]{7,40}$/.test(o['commit'])) problem('commit is not a commit SHA');
    const title = typeof o['title'] === 'string' && o['title'].trim() !== '' ? o['title'] : null;
    const comment = typeof o['comment'] === 'string' && o['comment'].trim() !== '' ? o['comment'] : null;
    if (status === 'blocked' && comment === null) problem(`${task ?? 'the task'} is blocked without a comment saying why`);
    if (scenarios !== null) for (const s of list ?? []) if (!scenarios.has(s)) problem(`${task ?? 'the task'} names ${s}, which is not a scenario of the spec`);
    if (at === null || task === null || status === null || list === null) return;
    last = at;
    const before = tasks.get(task);
    if (before === undefined && title === null) problem(`${task} is first logged without a title`);
    entries.push({ at, task, status, scenarios: list, line, ...(title === null ? {} : { title }), ...(comment === null ? {} : { comment }), ...(typeof o['commit'] === 'string' ? { commit: o['commit'] } : {}) });
    tasks.set(task, { task, title: title ?? before?.title ?? '', status, scenarios: list.length > 0 ? list : (before?.scenarios ?? []), comment, line });
  });
  return { entries, tasks, problems };
}

/** At the end of a build: every task is done or blocked, and every scenario belongs to a task. */
export function finishedProblems(log: BuildLog, file: string, scenarios: ReadonlyMap<string, { file: string; line: number }>): Problem[] {
  const problems: Problem[] = [];
  for (const t of log.tasks.values()) {
    if (t.status !== 'done' && t.status !== 'blocked') problems.push({ file, line: t.line, message: `${t.task} is ${t.status}: log it done, or blocked with a comment` });
  }
  const covered = new Set([...log.tasks.values()].flatMap((t) => t.scenarios));
  for (const [id, at] of scenarios) if (!covered.has(id)) problems.push({ file: at.file, line: at.line, message: `scenario ${id} belongs to no task in build-log.jsonl` });
  return problems;
}
