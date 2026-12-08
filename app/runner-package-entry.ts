/**
 * Public API of `@satish-krishna/kata-runner`: Kata's run screens for a host other than the Workbench.
 *
 * ```ts
 * createEnvironmentInjector([provideKataRunner({ backend, host })], parent);
 * // then mount KataRunnerScreen, and load '@satish-krishna/kata-runner/styles.css'
 * ```
 *
 * The host implements `KataRunnerBackend` over its own wire; Dojo's lives in its shell. The change screens for hoshin
 * 2.x (`KataChangesScreen`) mount the same way under `provideKataChanges({ backend, runner, host })`, where `backend`
 * calls `kata changes` (`IKataChanges` in Kata.Workflows) and `runner` is the host's `KataRunnerBackend`.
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
export { KataChangesScreen } from './src/app/runner/changes-screen';
export {
  KATA_CHANGES_BACKEND,
  KATA_CHANGES_HOST,
  KATA_CHANGES_RUNNER,
  provideKataChanges,
  type KataChangeRef,
  type KataChangesBackend,
  type KataChangesConfig,
  type KataChangesHost,
} from './src/app/runner/changes-backend';
export type { HoshinAction } from './src/bindings/HoshinAction';
export type { HoshinChangeView } from './src/bindings/HoshinChangeView';
export type { HoshinCheck } from './src/bindings/HoshinCheck';
export type { HoshinDiff } from './src/bindings/HoshinDiff';
export type { HoshinKnowledge } from './src/bindings/HoshinKnowledge';
export type { HoshinReadiness } from './src/bindings/HoshinReadiness';
export type { HoshinRepoView } from './src/bindings/HoshinRepoView';
export type { HoshinRunRequest } from './src/bindings/HoshinRunRequest';
export { defaultSpec } from './src/app/lib/spec';
export type { KataEvent, RunState } from './src/app/lib/events';
export type { RunSpec } from './src/bindings/RunSpec';
export type { CatalogEntry } from './src/bindings/CatalogEntry';
