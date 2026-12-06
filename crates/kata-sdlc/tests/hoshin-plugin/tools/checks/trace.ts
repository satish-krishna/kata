// The link between a spec and the tests that ran: every scenario is proved by at least one test that passed, and
// every test that names a scenario names one the spec has. A test names a scenario by carrying `<change>/<scenario ID>`
// in its name, which every results format keeps.
import type { ParsedRequirement, Problem } from '../common/types.ts';
import type { TestRun } from './results.ts';

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The scenario and requirement IDs a test name carries for this change. */
export function idsIn(name: string, change: string): string[] {
  const re = new RegExp(`(?<![\\w-])${escape(change)}/(R\\d+(?:\\.\\d+)?)(?![\\w]|\\.\\d)`, 'g');
  return [...new Set([...name.matchAll(re)].map((m) => m[1] as string))];
}

export function traceProblems(change: string, specFile: string, requirements: readonly ParsedRequirement[], runs: readonly TestRun[]): Problem[] {
  const problems: Problem[] = [];
  const scenarios = new Map<string, { line: number; passed: number; failed: number; skipped: number }>();
  for (const r of requirements) for (const s of r.scenarios) if (s.id !== '') scenarios.set(s.id, { line: s.line, passed: 0, failed: 0, skipped: 0 });
  const requirementIds = new Set(requirements.map((r) => r.id));
  const reported = new Set<string>();
  const once = (key: string, p: Problem): void => {
    if (reported.has(key)) return;
    reported.add(key);
    problems.push(p);
  };
  for (const run of runs) {
    for (const id of idsIn(run.name, change)) {
      const tally = scenarios.get(id);
      if (tally === undefined) {
        const message = requirementIds.has(id)
          ? `test "${run.name}" names requirement ${change}/${id}; name the scenario it proves, such as ${change}/${id}.1`
          : `test "${run.name}" names ${change}/${id}, which is not a scenario of the spec: the test drifted from it, or the spec lost a scenario`;
        once(`${run.name}|${id}`, { file: run.file, line: 0, message });
        continue;
      }
      tally[run.outcome]++;
      if (run.outcome === 'failed') once(`${run.name}|failed`, { file: run.file, line: 0, message: `test "${run.name}" for ${change}/${id} failed` });
    }
  }
  for (const [id, t] of scenarios) {
    if (t.passed > 0) continue;
    const ran = t.failed + t.skipped;
    const message = ran === 0
      ? `scenario ${id} is proved by no test that ran (name a test with ${change}/${id} and run it)`
      : `scenario ${id} has no passing test: ${t.failed} failed, ${t.skipped} skipped`;
    problems.push({ file: specFile, line: t.line, message });
  }
  return problems;
}
