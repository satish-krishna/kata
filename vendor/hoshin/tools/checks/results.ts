// Reads test results files in CTRF, the Common Test Report Format (https://ctrf.io), into one list of test runs: each
// test's name and whether it passed, failed or was skipped. .NET, Jest and Vitest write CTRF through a reporter, and
// `libtest-to-ctrf.ts` turns Rust's test output into it.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CouldNotRun } from '../common/types.ts';

export type Outcome = 'passed' | 'failed' | 'skipped';
export type TestRun = { name: string; outcome: Outcome; file: string };

/** A CTRF status as an outcome: `passed` passes, `skipped` and `pending` skip, and `failed`, `other` or anything else fails. */
function outcomeOf(status: unknown): Outcome {
  if (status === 'passed') return 'passed';
  if (status === 'skipped' || status === 'pending') return 'skipped';
  return 'failed';
}

/** The tests of a parsed CTRF report, or null when the value is not one: an object whose `results.tests` is a list. */
function ctrfTests(report: unknown): unknown[] | null {
  if (typeof report !== 'object' || report === null) return null;
  const results = (report as { results?: unknown }).results;
  if (typeof results !== 'object' || results === null) return null;
  const tests = (results as { tests?: unknown }).tests;
  return Array.isArray(tests) ? tests : null;
}

/** Parses a file's text as a CTRF report; null when it is not JSON or not CTRF. */
function parseCtrf(text: string): unknown[] | null {
  try {
    return ctrfTests(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Reads one CTRF results file. Each test's `name` is its name, and its `status` its outcome. */
export function readResultsFile(file: string): TestRun[] {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    throw new CouldNotRun(`${file}: cannot read the file: ${(e as NodeJS.ErrnoException).code ?? e}`);
  }
  const tests = parseCtrf(text);
  if (tests === null) throw new CouldNotRun(`${file}: not a CTRF results file`);
  return tests.map((t) => {
    const test = (typeof t === 'object' && t !== null ? t : {}) as { name?: unknown; status?: unknown };
    return { name: typeof test.name === 'string' ? test.name : '', outcome: outcomeOf(test.status), file };
  });
}

/** The results files under a path: the path itself when it is a file, else every `.json` file below it. */
export function resultsFiles(path: string): string[] {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    throw new CouldNotRun(`${path}: no such results file or folder`);
  }
  if (stat.isFile()) return [path];
  const out: string[] = [];
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.git')) continue;
    const p = join(path, entry.name);
    if (entry.isDirectory()) out.push(...resultsFiles(p));
    else if (/\.json$/i.test(entry.name)) out.push(p);
  }
  return out.sort();
}

/** Reads every results file under each path. A folder's `.json` file that is not CTRF is passed over. */
export function readResults(paths: readonly string[]): { runs: TestRun[]; files: string[] } {
  const runs: TestRun[] = [];
  const files: string[] = [];
  for (const path of paths) {
    const direct = statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
    for (const f of resultsFiles(path)) {
      if (!direct && parseCtrf(readFileSync(f, 'utf8')) === null) continue;
      runs.push(...readResultsFile(f));
      files.push(f);
    }
  }
  return { runs, files };
}
