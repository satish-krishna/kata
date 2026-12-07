// The checks' command line. Each skill has its own entry in tools/ (check-context.ts, check-intent.ts, check-spec.ts,
// check-plan.ts, check-build.ts, check-review.ts), which Node 22.18 or later, or Bun, runs as it is:
//
//   check-context.ts <context folder> [--json]                                 a repository's or a system's context
//   check-intent.ts  <change folder> [--json]                                  the intent
//   check-spec.ts    <change folder> [--json]                                  the intent and the spec
//   check-plan.ts    <change folder> [--json]                                  and the plan
//   check-build.ts   <change folder> --results <file or folder>... [--json]   and the tests that ran
//   check-review.ts  <change folder> [--json]                                  the review
//   check-<kind>.ts --hook                 (a Claude Code Stop hook: reads the hook's JSON on stdin)
//
// Exit 0: no problems. Exit 1: problems, one per line. Exit 2: the checker could not run.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CouldNotRun, EXIT, type Problem } from '../common/types.ts';
import { parseFrontMatter } from '../documents/front-matter.ts';
import { checkChange, checkContext, checkReview, formatProblem } from './check.ts';
import { fieldText } from './intent.ts';
import { resultsFiles } from './results.ts';

/** Where the build writes test results for the Stop hook to read, from the repository root. */
export const RESULTS_DIR = '.hoshin/results';

export type Kind = 'context' | 'intent' | 'spec' | 'plan' | 'build' | 'review';

const usage = (kind: Kind): string => `usage: check-${kind}.ts ${kind === 'context' ? '<context folder>' : '<change folder>'}${kind === 'build' ? ' --results <file or folder>...' : ''} [--json] | check-${kind}.ts --hook`;

/** A path in a repository's context folder, from the repository root: `intent/<system>/context/<repository>/...`, or a
 * context file of the single-file layout, `intent/<system>/context/<repository>.md`. Group 1 is what the check takes. */
const CONTEXT_PATH = /^(intent\/[^/]+\/context\/(?:[^/]+\.md$|[^/]+(?=\/)))/;

type Io = { out: (s: string) => void; err: (s: string) => void; stdin: () => string };

function git(cwd: string, args: string[]): string | null {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** The paths a branch changes against its base, uncommitted and untracked files included, from the repository root. */
export function changedPaths(root: string): string[] {
  const base = ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master'].find((b) => git(root, ['rev-parse', '--verify', '--quiet', b]) !== null);
  const since = base === undefined ? null : git(root, ['merge-base', 'HEAD', base]);
  const tracked = git(root, since === null ? ['diff', '--name-only', 'HEAD'] : ['diff', '--name-only', since]) ?? '';
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard']) ?? '';
  return [...new Set([...tracked.split('\n'), ...untracked.split('\n')].filter((p) => p !== ''))].sort();
}

/** The change folders, `intent/<system>/<change>`, that hold an intent.md and that the paths touch. */
export function changeFolders(root: string, paths: readonly string[]): string[] {
  const found = new Set<string>();
  for (const p of paths) {
    const m = /^(intent\/[^/]+\/[^/]+)\//.exec(p);
    if (m && existsSync(join(root, m[1] as string, 'intent.md'))) found.add(m[1] as string);
  }
  return [...found].sort();
}

/** The problems a Stop hook blocks on. `spec` checks the documents; `build` also checks the tests that ran. */
export function hookProblems(kind: Kind, root: string): Problem[] {
  const paths = changedPaths(root);
  const problems: Problem[] = [];
  if (kind === 'context') {
    const targets = new Set(paths.map((x) => CONTEXT_PATH.exec(x)?.[1]).filter((x): x is string => x !== undefined && existsSync(join(root, x))));
    for (const p of [...targets].sort()) problems.push(...checkContext(join(root, p)).problems);
    return problems;
  }
  if (kind === 'review') {
    for (const folder of changeFolders(root, paths).filter((x) => existsSync(join(root, x, 'review.md')))) problems.push(...checkReview(join(root, folder)).problems);
    return problems;
  }
  const code = paths.filter((p) => !p.startsWith('intent/') && !p.startsWith('.hoshin/'));
  for (const folder of changeFolders(root, paths)) {
    const dir = join(root, folder);
    const specFile = join(dir, 'spec.md');
    const accepted = existsSync(specFile) && fieldText(parseFrontMatter(readFileSync(specFile, 'utf8'), specFile).data, 'status') === 'accepted';
    if (kind !== 'build' || !accepted || code.length === 0) {
      problems.push(...checkChange(dir, { only: kind === 'intent' ? 'intent' : 'documents' }).problems);
      continue;
    }
    const results = join(root, RESULTS_DIR);
    const files = existsSync(results) ? resultsFiles(results) : [];
    if (files.length === 0) {
      problems.push({ file: RESULTS_DIR, line: 0, message: `no test results: run the tests with a CTRF reporter writing to ${RESULTS_DIR}` });
      continue;
    }
    const newestResult = Math.max(...files.map((f) => statSync(f).mtimeMs));
    const stale = code.find((p) => existsSync(join(root, p)) && statSync(join(root, p)).mtimeMs > newestResult);
    if (stale !== undefined) {
      problems.push({ file: RESULTS_DIR, line: 0, message: `the test results are older than ${stale}: run the tests again` });
      continue;
    }
    problems.push(...checkChange(dir, { results: [results] }).problems);
  }
  return problems;
}

function runHook(kind: Kind, io: Io): number {
  let input: { cwd?: string; stop_hook_active?: boolean; agent_id?: unknown; hook_event_name?: unknown } = {};
  try {
    input = JSON.parse(io.stdin() || '{}');
  } catch {
    input = {};
  }
  // A Stop hook that blocks again while Claude is already answering one would loop; CI still holds the line.
  if (input.stop_hook_active === true) return EXIT.PASS;
  // A subagent the skill dispatched, such as the build's implementer, stops after its own part; the check waits for
  // the session that runs the skill.
  if (input.agent_id !== undefined || input.hook_event_name === 'SubagentStop') return EXIT.PASS;
  const root = git(input.cwd ?? process.cwd(), ['rev-parse', '--show-toplevel']);
  if (root === null) return EXIT.PASS;
  let problems: Problem[];
  try {
    problems = hookProblems(kind, root);
  } catch (e) {
    // A document the check cannot read (front matter that is not YAML) blocks like a problem: a hook always exits 0.
    if (!(e instanceof CouldNotRun)) throw e;
    io.out(JSON.stringify({ decision: 'block', reason: `hoshin check could not run: ${e.message}. Fix it before you finish, or say why you cannot and stop again.` }));
    return EXIT.PASS;
  }
  if (problems.length === 0) return EXIT.PASS;
  const reason = `hoshin check found ${problems.length} problem${problems.length === 1 ? '' : 's'}. Fix them before you finish, or say why you cannot and stop again:\n${problems.map(formatProblem).join('\n')}`;
  io.out(JSON.stringify({ decision: 'block', reason }));
  return EXIT.PASS;
}

export function main(kind: Kind, argv: readonly string[], io: Io): number {
  try {
    if (argv[0] === '--hook') {
      if (argv.length > 1) throw new CouldNotRun(usage(kind));
      return runHook(kind, io);
    }
    let folder: string | null = null;
    const results: string[] = [];
    let json = false;
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i] as string;
      if (a === '--json') json = true;
      else if (a === '--results' && kind === 'build') {
        const v = argv[++i];
        if (v === undefined) throw new CouldNotRun('--results needs a file or folder');
        results.push(resolve(v));
      } else if (a.startsWith('-')) throw new CouldNotRun(`unknown option ${a}`);
      else if (folder === null) folder = a;
      else throw new CouldNotRun(kind === 'context' ? 'give one context folder' : 'give one change folder');
    }
    if (folder === null || (kind === 'build' && results.length === 0)) throw new CouldNotRun(usage(kind));
    if (kind === 'context' && !existsSync(folder)) throw new CouldNotRun(`${folder}: no such context folder`);
    if (kind !== 'context' && (!existsSync(folder) || !statSync(folder).isDirectory())) throw new CouldNotRun(`${folder}: no such change folder`);
    const r =
      kind === 'context' ? checkContext(folder)
      : kind === 'review' ? checkReview(folder)
      : checkChange(folder, kind === 'build' ? { results } : { only: kind === 'intent' ? 'intent' : kind === 'plan' ? 'plan' : 'documents' });
    if (json) {
      io.out(JSON.stringify(r));
    } else {
      for (const p of r.problems) io.out(formatProblem(p));
      const tests = results.length > 0 ? `, and ${r.tests} test results in ${r.resultsFiles.length} file${r.resultsFiles.length === 1 ? '' : 's'} prove every scenario` : '';
      io.out(r.problems.length === 0 ? `hoshin check: ${r.read.join(', ')} read with no problems${tests}` : `hoshin check: ${r.problems.length} problem${r.problems.length === 1 ? '' : 's'}`);
    }
    return r.problems.length === 0 ? EXIT.PASS : EXIT.PROBLEMS;
  } catch (e) {
    if (!(e instanceof CouldNotRun)) throw e;
    io.err(`hoshin check: ${e.message}`);
    return EXIT.COULD_NOT_RUN;
  }
}

/** Runs the checker as a process: what each check-<kind>.ts entry in tools/ calls. */
export function runAsProcess(kind: Kind): void {
  process.exitCode = main(kind, process.argv.slice(2), {
    out: (s) => process.stdout.write(`${s}\n`),
    err: (s) => process.stderr.write(`${s}\n`),
    stdin: () => readFileSync(0, 'utf8'),
  });
}
