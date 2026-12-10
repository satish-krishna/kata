// Turns Rust's libtest JSON test events into a CTRF report the build check reads. cargo-nextest writes those events
// with `--message-format libtest-json` (experimental: it needs NEXTEST_EXPERIMENTAL_LIBTEST_JSON=1), and libtest
// itself writes them on nightly with `-Z unstable-options --format json`. A Rust test's name is a path of
// identifiers, which cannot hold `greet-by-name/R1.1`, so a test names a scenario in snake case instead,
// `greet_by_name_r1_1`, and this adds the scenario ID to the name: `tests::greet_by_name_r1_1 [greet-by-name/R1.1]`.
// The earlier form with two underscores, `greet_by_name__r1_1`, is read too; rustc's non_snake_case lint warns on it.
import { readFileSync, writeFileSync } from 'node:fs';
import { CouldNotRun, EXIT } from '../common/types.ts';

type Status = 'passed' | 'failed' | 'skipped';
export type CtrfTest = { name: string; status: Status; duration: number };

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The name with `[<change>/R<n>.<m>]` added for each `<change in snake case>_r<n>_<m>` (or `__r`) in it. */
export function withScenarioIds(name: string, change: string): string {
  const snake = escape(change.replace(/-/g, '_'));
  const re = new RegExp(`(?:^|(?<=[^A-Za-z0-9_]|__))${snake}__?r(\\d+)(?:_(\\d+))?(?![0-9])`, 'gi');
  const ids = [...new Set([...name.matchAll(re)].map((m) => `${change}/R${m[1]}${m[2] === undefined ? '' : `.${m[2]}`}`))];
  return ids.length === 0 ? name : `${name} ${ids.map((id) => `[${id}]`).join(' ')}`;
}

/**
 * The tests in libtest JSON lines: `ok` passes, `failed` fails, `ignored` skips, and a test that started and never
 * ended fails. A retry, which nextest names `<test>#<attempt>`, replaces the attempt before it. Other lines are skipped.
 */
export function readLibtest(text: string, change: string): CtrfTest[] {
  const tests = new Map<string, CtrfTest>();
  for (const line of text.split(/\r?\n/)) {
    let event: { type?: unknown; event?: unknown; name?: unknown; exec_time?: unknown };
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof event !== 'object' || event === null || event.type !== 'test' || typeof event.name !== 'string') continue;
    const name = event.name.replace(/#\d+$/, '');
    const duration = typeof event.exec_time === 'number' ? Math.round(event.exec_time * 1000) : 0;
    const status: Status | null = event.event === 'ok' ? 'passed' : event.event === 'failed' ? 'failed' : event.event === 'ignored' ? 'skipped' : event.event === 'started' ? 'failed' : null;
    if (status === null) continue;
    tests.set(name, { name: withScenarioIds(name, change), status, duration });
  }
  return [...tests.values()];
}

/** A CTRF report of the tests. */
export function ctrfReport(tests: readonly CtrfTest[], now: number): object {
  const count = (s: Status): number => tests.filter((t) => t.status === s).length;
  return {
    reportFormat: 'CTRF',
    specVersion: '0.0.0',
    results: {
      tool: { name: 'libtest' },
      summary: { tests: tests.length, passed: count('passed'), failed: count('failed'), skipped: count('skipped'), pending: 0, other: 0, start: now, stop: now },
      tests,
    },
  };
}

const USAGE = 'usage: libtest-to-ctrf.ts --change <change> [--out <file>]   (libtest JSON on standard input)';

type Io = { out: (s: string) => void; err: (s: string) => void; stdin: () => string };

export function main(argv: readonly string[], io: Io): number {
  try {
    let change: string | null = null;
    let out: string | null = null;
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i] as string;
      const v = argv[i + 1];
      if ((a === '--change' || a === '--out') && v !== undefined) {
        if (a === '--change') change = v;
        else out = v;
        i++;
      } else throw new CouldNotRun(USAGE);
    }
    if (change === null || change === '') throw new CouldNotRun(USAGE);
    const json = JSON.stringify(ctrfReport(readLibtest(io.stdin(), change), Date.now()), null, 2);
    if (out === null) io.out(json);
    else writeFileSync(out, `${json}\n`);
    return EXIT.PASS;
  } catch (e) {
    if (!(e instanceof CouldNotRun)) throw e;
    io.err(`libtest-to-ctrf: ${e.message}`);
    return EXIT.COULD_NOT_RUN;
  }
}

/** Runs the converter as a process: what libtest-to-ctrf.ts in tools/ calls. */
export function runAsProcess(): void {
  process.exitCode = main(process.argv.slice(2), {
    out: (s) => process.stdout.write(`${s}\n`),
    err: (s) => process.stderr.write(`${s}\n`),
    stdin: () => readFileSync(0, 'utf8'),
  });
}
