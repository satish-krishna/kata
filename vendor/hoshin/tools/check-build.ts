// The check for the build skill: checks intent.md, spec.md, plan.md, build-log.jsonl and the tests that ran. See checks/cli.ts for its usage.
import { runAsProcess } from './checks/cli.ts';

runAsProcess('build');
