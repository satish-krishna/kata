// Checks one change folder: the shape of intent.md, spec.md and plan.md, the spec's tracing to the intent, the plan's
// tasks to the spec's scenarios, and, given test results, the link from every scenario to a test that passed. A build log, build-log.jsonl, is held to its
// shape whenever it is there, and at the end of a build to every task finished and every scenario in a task. The spec
// is read by documents/spec.ts.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Problem } from '../common/types.ts';
import { splitDoc } from '../documents/doc.ts';
import { parseFrontMatter } from '../documents/front-matter.ts';
import { readSpec } from '../documents/spec.ts';
import { finishedProblems, readBuildLog } from './build-log.ts';
import { readContext } from './context.ts';
import { fieldText, placeholderProblems, readIntent, statusProblem } from './intent.ts';
import { readPlan } from './plan.ts';
import { readResults } from './results.ts';
import { readReview } from './review.ts';
import { traceProblems } from './trace.ts';

/**
 * `intent` reads the intent alone; `documents`, the default, the intent, the spec and the plan when it is there; `plan`
 * also requires the plan and an accepted spec; `results` adds the tests that ran and requires an accepted plan.
 */
export type CheckOptions = { only?: 'intent' | 'documents' | 'plan'; results?: readonly string[] };
export type CheckResult = { change: string; problems: Problem[]; read: string[]; scenarios: number; resultsFiles: string[]; tests: number };

const DECISION_SOURCE = /^D\d+$/;

export function checkChange(dir: string, options: CheckOptions = {}): CheckResult {
  const change = basename(dir.replace(/[\\/]+$/, ''));
  const problems: Problem[] = [];
  const read: string[] = [];
  const intentFile = join(dir, 'intent.md');
  const specFile = join(dir, 'spec.md');
  let decisions: Set<string> | null = null;
  if (existsSync(intentFile)) {
    const intent = readIntent(readFileSync(intentFile, 'utf8'), intentFile);
    problems.push(...intent.problems);
    decisions = intent.decisions;
    read.push('intent.md');
  } else {
    problems.push({ file: intentFile, line: 0, message: 'the change has no intent.md' });
  }
  if (options.only === 'intent') return { change, problems, read, scenarios: 0, resultsFiles: [], tests: 0 };
  const reviewFile = join(dir, 'review.md');
  if (existsSync(reviewFile)) {
    problems.push(...readReview(readFileSync(reviewFile, 'utf8'), reviewFile, change));
    read.push('review.md');
  }
  const logFile = join(dir, 'build-log.jsonl');
  const hasLog = existsSync(logFile);
  const planFile = join(dir, 'plan.md');
  const hasPlan = existsSync(planFile);
  if (!existsSync(specFile)) {
    if (hasPlan) {
      problems.push(...readPlan(readFileSync(planFile, 'utf8'), planFile, change, null).problems);
      problems.push({ file: planFile, line: 0, message: 'plan.md is there, but the change has no spec.md to plan from' });
      read.push('plan.md');
    }
    if (options.only === 'plan' && !hasPlan) problems.push({ file: planFile, line: 0, message: 'the change has no plan.md' });
    if (hasLog) {
      problems.push(...readBuildLog(readFileSync(logFile, 'utf8'), logFile, null).problems);
      read.push('build-log.jsonl');
    }
    if (options.results !== undefined) problems.push({ file: specFile, line: 0, message: 'test results were given, but the change has no spec.md to check them against' });
    return { change, problems, read, scenarios: 0, resultsFiles: [], tests: 0 };
  }
  const text = readFileSync(specFile, 'utf8');
  const { data } = parseFrontMatter(text, specFile);
  if (data['layout'] !== 2) problems.push({ file: specFile, line: 1, message: 'front matter lacks layout: 2' });
  const status = fieldText(data, 'status');
  if (status === null) problems.push({ file: specFile, line: 1, message: 'front matter lacks status' });
  problems.push(...statusProblem(specFile, status));
  const spec = readSpec(text, specFile);
  problems.push(...spec.problems);
  read.push('spec.md');
  const requirements = spec.kind === 'spec' ? spec.document.requirements : [];
  for (const r of requirements) {
    const name = r.id === '' ? 'requirement' : `requirement ${r.id}`;
    if (r.from.length === 0) problems.push({ file: specFile, line: r.line, message: `${name} has no @from:<source> tag tracing it to the intent` });
    if (decisions === null) continue;
    for (const d of r.from.filter((s) => DECISION_SOURCE.test(s) && !decisions.has(s))) {
      problems.push({ file: specFile, line: r.line, message: `${name} cites @from:${d}, but the intent's Decisions record no ${d}` });
    }
  }
  const doc = splitDoc(text);
  problems.push(...placeholderProblems(specFile, doc.lines, doc.fenced, 0));
  const scenarios = requirements.reduce((n, r) => n + r.scenarios.length, 0);
  const ids = new Map(requirements.flatMap((r) => r.scenarios.filter((x) => x.id !== '').map((x) => [x.id, { file: specFile, line: x.line }] as const)));
  const log = hasLog ? readBuildLog(readFileSync(logFile, 'utf8'), logFile, new Set(ids.keys())) : null;
  if (log !== null) {
    problems.push(...log.problems);
    read.push('build-log.jsonl');
  }
  const plan = hasPlan ? readPlan(readFileSync(planFile, 'utf8'), planFile, change, ids) : null;
  if (plan !== null) {
    problems.push(...plan.problems);
    read.push('plan.md');
  }
  if (options.only === 'plan') {
    if (plan === null) problems.push({ file: planFile, line: 0, message: 'the change has no plan.md' });
    if (status !== 'accepted') problems.push({ file: specFile, line: 1, message: `the spec is ${status ?? 'without a status'}: plan from an accepted spec` });
  }
  if (options.results === undefined) return { change, problems, read, scenarios, resultsFiles: [], tests: 0 };
  if (status !== 'accepted') problems.push({ file: specFile, line: 1, message: `the spec is ${status ?? 'without a status'}: build from an accepted spec` });
  if (plan === null) problems.push({ file: planFile, line: 0, message: 'the change has no plan.md: build from an accepted plan' });
  else if (plan.status !== 'accepted') problems.push({ file: planFile, line: 1, message: `the plan is ${plan.status ?? 'without a status'}: build from an accepted plan` });
  if (plan !== null && log !== null) {
    for (const t of plan.tasks) if (!log.tasks.has(t.task)) problems.push({ file: planFile, line: t.line, message: `${t.task} of plan.md is not in build-log.jsonl` });
  }
  const { runs, files } = readResults(options.results);
  if (files.length === 0) problems.push({ file: options.results.join(', '), line: 0, message: 'no CTRF results file found' });
  problems.push(...traceProblems(change, specFile, requirements, runs));
  if (log === null) problems.push({ file: logFile, line: 0, message: 'the build logged no tasks: append each task\'s status to build-log.jsonl' });
  else problems.push(...finishedProblems(log, logFile, ids));
  return { change, problems, read, scenarios, resultsFiles: files, tests: runs.length };
}

const nameOf = (path: string): string => basename(path.replace(/[\\/]+$/, ''));

/** Checks a change's review.md alone. */
export function checkReview(dir: string): CheckResult {
  const change = nameOf(dir);
  const file = join(dir, 'review.md');
  const empty = { change, scenarios: 0, resultsFiles: [], tests: 0 };
  if (!existsSync(file)) return { ...empty, problems: [{ file, line: 0, message: 'the change has no review.md' }], read: [] };
  return { ...empty, problems: readReview(readFileSync(file, 'utf8'), file, change), read: ['review.md'] };
}

/** Checks one context file, or every `.md` file of a context folder. */
export function checkContext(path: string): CheckResult {
  const files = statSync(path).isDirectory() ? readdirSync(path).filter((f) => f.endsWith('.md')).sort().map((f) => join(path, f)) : [path];
  const problems: Problem[] = files.length === 0 ? [{ file: path, line: 0, message: 'the folder holds no context file' }] : [];
  for (const f of files) problems.push(...readContext(readFileSync(f, 'utf8'), f));
  return { change: nameOf(path), problems, read: files.map((f) => basename(f)), scenarios: 0, resultsFiles: [], tests: 0 };
}

/** One problem as the checker prints it: `<file>:<line>: <message>`, without the line when it is 0. */
export const formatProblem = (p: Problem): string => (p.line > 0 ? `${p.file}:${p.line}: ${p.message}` : `${p.file}: ${p.message}`);
