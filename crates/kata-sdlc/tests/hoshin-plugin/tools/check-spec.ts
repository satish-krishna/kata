// The check for the spec skill: checks intent.md and spec.md. See checks/cli.ts for its usage.
import { runAsProcess } from './checks/cli.ts';

runAsProcess('spec');
