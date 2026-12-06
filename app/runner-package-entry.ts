/**
 * Public API of `@satish-krishna/kata-runner`: Kata's run screens for a host other than the Workbench.
 *
 * ```ts
 * createEnvironmentInjector([provideKataRunner({ backend, host })], parent);
 * // then mount KataRunnerScreen, and load '@satish-krishna/kata-runner/styles.css'
 * ```
 *
 * The host implements `KataRunnerBackend` over its own wire; Dojo's lives in its shell.
 */
export { KataRunnerScreen } from './src/app/runner/runner-screen';
export {
  KATA_RUNNER_BACKEND,
  KATA_RUNNER_DEFAULT_WORKDIR,
  KATA_RUNNER_HOST,
  provideKataRunner,
  type KataRunInfo,
  type KataRunnerBackend,
  type KataRunnerConfig,
  type KataRunnerHost,
} from './src/app/runner/runner-backend';
export { defaultSpec } from './src/app/lib/spec';
export type { KataEvent, RunState } from './src/app/lib/events';
export type { RunSpec } from './src/bindings/RunSpec';
export type { CatalogEntry } from './src/bindings/CatalogEntry';
