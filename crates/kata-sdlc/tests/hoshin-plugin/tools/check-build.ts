// The check for the build-to-spec skill: checks intent.md, spec.md, build-log.jsonl and the tests that ran. See checks/cli.ts for its usage.
import { runAsProcess } from './checks/cli.ts';

runAsProcess('build');
