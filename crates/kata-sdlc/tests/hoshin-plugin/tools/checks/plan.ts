// Reads a change's plan.md: the tasks the build carries out, `## T<n>: <title>` in order, each naming the scenarios
// it proves on a `Scenarios:` line, then its tests (`### Tests`), each named with `<change>/<scenario ID>`, before its
// implementation steps (`### Steps`).
import type { Problem } from '../common/types.ts';
import { splitDoc } from '../documents/doc.ts';
import { parseFrontMatter } from '../documents/front-matter.ts';
import { idsIn } from './trace.ts';
import { fieldText, placeholderProblems, statusProblem } from './intent.ts';

/** The front matter fields a plan must fill. */
export const PLAN_FIELDS = ['title', 'system', 'date', 'status'] as const;

export type PlanTask = { task: string; title: string; scenarios: string[]; line: number };
export type Plan = { status: string | null; tasks: PlanTask[]; problems: Problem[] };

const TASK = /^##\s+(T\d+):\s*(.*?)\s*$/;
const SCENARIOS = /^\s*Scenarios:\s*(.*?)\s*$/;
const SCENARIO_ID = /^R\d+\.\d+$/;

/** `scenarios` is the spec's scenario IDs and the lines they are on, or null when there is no spec to hold the plan to. */
export function readPlan(text: string, file: string, change: string, scenarios: ReadonlyMap<string, { file: string; line: number }> | null): Plan {
  const { data, bodyLine } = parseFrontMatter(text, file);
  const problems: Problem[] = [];
  const at = (line: number, message: string): void => {
    problems.push({ file, line, message });
  };
  for (const f of PLAN_FIELDS) if (fieldText(data, f) === null) at(1, `front matter lacks ${f}`);
  const status = fieldText(data, 'status');
  problems.push(...statusProblem(file, status));

  const doc = splitDoc(text);
  const headings = doc.lines.map((_l, i) => (doc.heading[i] ? i : -1)).filter((i) => i >= 0);
  if (!headings.some((i) => /^#\s+Plan:\s*\S/.test(doc.lines[i] as string))) at(bodyLine, 'there is no `# Plan: <title>` heading');

  const tops = headings.filter((i) => /^#{1,2}\s/.test(doc.lines[i] as string));
  const tasks: PlanTask[] = [];
  for (const start of tops) {
    const m = TASK.exec(doc.lines[start] as string);
    if (m === null) continue;
    const task = m[1] as string;
    const line = start + 1;
    const end = tops.find((i) => i > start) ?? doc.lines.length;
    if (task !== `T${tasks.length + 1}`) at(line, `${task} should be T${tasks.length + 1}: tasks are numbered T1, T2, … in order`);
    if (m[2] === '') at(line, `${task} has no title`);

    const subs = headings.filter((i) => i > start && i < end && /^###\s/.test(doc.lines[i] as string));
    const firstSub = subs[0] ?? end;
    const listed: string[] = [];
    let hasLine = false;
    for (let i = start + 1; i < firstSub; i++) {
      const s = doc.fenced[i] ? null : SCENARIOS.exec(doc.lines[i] as string);
      if (s === null || s === undefined) continue;
      hasLine = true;
      for (const id of (s[1] as string).split(/[,\s]+/).filter((x) => x !== '')) {
        if (!SCENARIO_ID.test(id)) at(i + 1, `${task} lists ${id}, which is not a scenario ID such as R1.1`);
        else if (scenarios !== null && !scenarios.has(id)) at(i + 1, `${task} lists ${id}, which is not a scenario of the spec`);
        else listed.push(id);
      }
    }
    if (!hasLine || listed.length === 0) at(line, `${task} names no scenario: add a \`Scenarios: R1.1, R1.2\` line under its heading`);

    const section = (title: string): { at: number; body: string[] } | null => {
      const k = subs.findIndex((i) => new RegExp(`^###\\s+${title}\\s*$`).test(doc.lines[i] as string));
      if (k < 0) return null;
      const from = subs[k] as number;
      return { at: from, body: doc.lines.slice(from + 1, subs[k + 1] ?? end) };
    };
    const tests = section('Tests');
    const steps = section('Steps');
    if (tests === null) at(line, `${task} has no \`### Tests\` section`);
    if (steps === null) at(line, `${task} has no \`### Steps\` section`);
    if (tests !== null && steps !== null && steps.at < tests.at) at(steps.at + 1, `${task} lists its steps before its tests: write the tests first`);
    for (const s of [tests, steps]) {
      if (s !== null && s.body.every((l) => l.trim() === '')) at(s.at + 1, `${task}'s \`${(doc.lines[s.at] as string).trim()}\` section is empty`);
    }
    if (tests !== null) {
      const named = new Set(tests.body.flatMap((l) => idsIn(l, change)));
      for (const id of listed) if (!named.has(id)) at(tests.at + 1, `${task}'s tests name no test with ${change}/${id}`);
      for (const id of named) if (!listed.includes(id)) at(tests.at + 1, `${task}'s tests name ${change}/${id}, which the task does not list`);
    }
    tasks.push({ task, title: m[2] as string, scenarios: listed, line });
  }
  if (tasks.length === 0) at(bodyLine, 'the plan has no task: add a `## T1: <title>` section');
  if (scenarios !== null) {
    const covered = new Set(tasks.flatMap((t) => t.scenarios));
    for (const [id, where] of scenarios) if (!covered.has(id)) problems.push({ file: where.file, line: where.line, message: `scenario ${id} belongs to no task in plan.md` });
  }
  problems.push(...placeholderProblems(file, doc.lines, doc.fenced, 0));
  return { status, tasks, problems };
}
