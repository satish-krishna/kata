# @satish-krishna/kata-runner

Kata's run screens for a host other than the Kata Workbench: compose a run-spec, start it, and follow it live, with its questions (Kata's `ask_user` tool), permission checks (`approve_tool`), messages to the agent and cancel. The screens are the Workbench's own compose and observe panes, folded by the same reducer.

The host implements `KataRunnerBackend` over its own wire and mounts `KataRunnerScreen` under `provideKataRunner`:

```ts
import { KataRunnerScreen, provideKataRunner } from '@satish-krishna/kata-runner';

const injector = createEnvironmentInjector(
  [provideKataRunner({ backend: myBackend, host: { selectedRunId, onRunSelected, notify } })],
  parentInjector,
);
// mount KataRunnerScreen with that injector
```

Load `@satish-krishna/kata-runner/styles.css` once, and let Tailwind scan the package (`@source "../node_modules/@satish-krishna/kata-runner";`). Every colour comes from the host's spartan tokens (`--background`, `--foreground`, `--card`, `--muted`, `--primary`, `--border`, `--success`, `--warning`, `--destructive`), so a white-labelled host keeps its brand.

The backend port, in `KataRunnerBackend`:

| Method | What the host does |
|---|---|
| `list()`, `changes()` | The runs it holds, and a signal when one starts, changes state or ends |
| `catalog(workdir)` | `kata catalog` run in that folder |
| `validate(spec)` | `kata validate` on the run-spec |
| `start(spec)` | `kata run`, kept open for the control lines |
| `events(runId)` | The run's events from its first one, completing after the terminal event |
| `answer`, `decide`, `say`, `cancel` | The engine's `answer`, `decide`, `say` and `cancel` stdin lines |

In .NET, `Kata.Workflows`' `IKataRunner` gives a host all of these over one `kata run` process. Built from `app/` in the Kata repository with `npm run build:lib`.
