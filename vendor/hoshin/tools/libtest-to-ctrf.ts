// Turns Rust's libtest JSON test events, on standard input, into a CTRF report the build check reads. See checks/libtest.ts.
import { runAsProcess } from './checks/libtest.ts';

runAsProcess();
