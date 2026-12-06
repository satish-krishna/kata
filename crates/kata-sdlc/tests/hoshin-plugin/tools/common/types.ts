// The types the checks share: problems, a read spec, exit codes.

/** The layout versions this program reads. */
export const READS_LAYOUTS: readonly number[] = [1, 2];

/** One thing wrong with a document: where it is and what it is. */
export type Problem = { file: string; line: number; message: string };

export type ParsedScenario = {
  id: string;
  title: string;
  outline: boolean;
  steps: string[];
  examples: string[][] | null;
  line: number;
};

export type ParsedRequirement = {
  id: string;
  title: string;
  from: string[];
  scenarios: ParsedScenario[];
  line: number;
};

export type ParsedSpec = { requirements: ParsedRequirement[] };

export type ReadResult = { kind: 'spec'; layout: number; document: ParsedSpec; problems: Problem[] };

/** The program's exit codes. */
export const EXIT = { PASS: 0, PROBLEMS: 1, COULD_NOT_RUN: 2 } as const;

/** Thrown when the program cannot run on a file at all; the CLI maps it to exit 2. */
export class CouldNotRun extends Error {}
