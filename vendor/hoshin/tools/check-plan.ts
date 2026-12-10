// The check for the plan skill: checks intent.md, spec.md and plan.md. See checks/cli.ts for its usage.
import { runAsProcess } from './checks/cli.ts';

runAsProcess('plan');
