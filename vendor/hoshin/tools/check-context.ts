// The check for the context skill: checks a system's context files. See checks/cli.ts for its usage.
import { runAsProcess } from './checks/cli.ts';

runAsProcess('context');
