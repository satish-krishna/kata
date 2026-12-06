// Reads test results files, TRX (dotnet test) and JUnit XML (Karma, Jest, Vitest, Jasmine, and most other runners),
// into one list of test runs: each test's full name and whether it passed, failed or was skipped.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CouldNotRun } from '../common/types.ts';

export type Outcome = 'passed' | 'failed' | 'skipped';
export type TestRun = { name: string; outcome: Outcome; file: string };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decodes the five XML entities and numeric character references. */
export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? whole;
  });
}

/** The attributes of one start tag, decoded. */
function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[m[1] as string] = decodeXml(m[3] ?? m[4] ?? '');
  return out;
}

/** TRX: each `UnitTestResult` carries the test's display name and its outcome. */
function readTrx(xml: string, file: string): TestRun[] {
  const runs: TestRun[] = [];
  for (const m of xml.matchAll(/<UnitTestResult\b([^>]*)>/g)) {
    const a = attributes(m[1] as string);
    const outcome = a['outcome'] === 'Passed' ? 'passed' : a['outcome'] === 'Failed' || a['outcome'] === 'Error' || a['outcome'] === 'Timeout' || a['outcome'] === 'Aborted' ? 'failed' : 'skipped';
    runs.push({ name: a['testName'] ?? '', outcome, file });
  }
  return runs;
}

/** JUnit: each `testcase`, its `classname` and `name` joined; a `skipped` child skips it, a `failure` or `error` child fails it. */
function readJUnit(xml: string, file: string): TestRun[] {
  const runs: TestRun[] = [];
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const a = attributes(m[1] as string);
    const body = m[3] ?? '';
    const outcome = /<(failure|error)\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed';
    runs.push({ name: [a['classname'], a['name']].filter((x) => x !== undefined && x !== '').join(' '), outcome, file });
  }
  return runs;
}

/** Reads one results file, telling TRX from JUnit by its root element. */
export function readResultsFile(file: string): TestRun[] {
  let xml: string;
  try {
    xml = readFileSync(file, 'utf8');
  } catch (e) {
    throw new CouldNotRun(`${file}: cannot read the file: ${(e as NodeJS.ErrnoException).code ?? e}`);
  }
  if (/<TestRun\b/.test(xml)) return readTrx(xml, file);
  if (/<testsuites?\b/.test(xml)) return readJUnit(xml, file);
  throw new CouldNotRun(`${file}: not a TRX or JUnit XML results file`);
}

/** The results files under a path: the path itself when it is a file, else every `.trx` and `.xml` below it. */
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
    else if (/\.(trx|xml)$/i.test(entry.name)) out.push(p);
  }
  return out.sort();
}

/** Reads every results file under each path. A folder's `.xml` file that is neither TRX nor JUnit is passed over. */
export function readResults(paths: readonly string[]): { runs: TestRun[]; files: string[] } {
  const runs: TestRun[] = [];
  const files: string[] = [];
  for (const path of paths) {
    const direct = statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
    for (const f of resultsFiles(path)) {
      if (!direct && !/\.trx$/i.test(f) && !/<testsuites?\b/.test(readFileSync(f, 'utf8'))) continue;
      runs.push(...readResultsFile(f));
      files.push(f);
    }
  }
  return { runs, files };
}
