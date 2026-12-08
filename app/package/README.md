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

Load `@satish-krishna/kata-runner/styles.css` once, and let Tailwind scan the package (`@source "../node_modules/@satish-krishna/kata-runner";`).

## Theming

The screens are themed through `--kr-color-*` and `--kr-radius-*` custom properties. A host sets any of them on `:root` (and under its dark-theme selector) to apply its brand; dialogs and menus open in an overlay outside the screen, so set them on `:root` rather than on `kata-runner-screen`. Each one left unset falls back to the host's spartan token, so a spartan host is branded with no overrides at all.

| Token | What it colours | Falls back to |
|---|---|---|
| `--kr-color-background` | The screen behind everything | `--background` |
| `--kr-color-chrome` | The run list rail and the pane headers | `--card` |
| `--kr-color-panel` | The observe pane | `--card` mixed into `--background` |
| `--kr-color-card` | Cards: questions, permission checks, the outcome | `--card` |
| `--kr-color-inset` | Inputs, code blocks, tool output | `--muted` |
| `--kr-color-hover`, `--kr-color-active` | Hovered and selected rows | `--accent`, `--secondary` |
| `--kr-color-text`, `--kr-color-text-muted` | Text, and labels and hints | `--foreground`, `--muted-foreground` |
| `--kr-color-border`, `--kr-color-border-strong` | Dividers, and input outlines | `--border`, `--input` |
| `--kr-color-accent`, `--kr-color-on-accent` | Links, the selected run, focus, and text on the accent | `--primary`, `--primary-foreground` |
| `--kr-color-ring` | The focus ring | `--ring` |
| `--kr-color-success`, `--kr-color-warning`, `--kr-color-danger` | Run states and tool results | `--success`, `--warning`, `--destructive` |
| `--kr-radius-xs` … `--kr-radius-xl` | Corner radii (3, 5, 7, 10 and 14 px by default) | Kata's own |

Fonts come from the host's `--font-sans` and `--font-mono`. The spartan primitives inside the screens (buttons, the question form, menus) read the spartan tokens directly, so a host that themes those already has them branded.

The backend port, in `KataRunnerBackend`:

| Method | What the host does |
|---|---|
| `list()`, `changes()` | The runs it holds, and a signal when one starts, changes state or ends |
| `catalog(workdir)` | `kata catalog` run in that folder |
| `validate(spec)` | `kata validate` on the run-spec |
| `preview(spec)` | `kata preview` on the run-spec: what the run would start with, shown before every start |
| `start(spec)` | `kata run`, kept open for the control lines |
| `events(runId)` | The run's events from its first one, completing after the terminal event |
| `answer`, `decide`, `say`, `cancel` | The engine's `answer`, `decide`, `say` and `cancel` stdin lines |

In .NET, `Kata.Workflows`' `IKataRunner` gives a host the run calls over one `kata run` process, and `IKataPreviewer` gives `preview`. Built from `app/` in the Kata repository with `npm run build:lib`.

## The change screens

`KataChangesScreen` is the hoshin 3.x repository mode, laid out like a desktop agent app: a sidebar (what needs the person, the knowledge base of every repository's context folder and the system's `policies.md`, the changes, the agent manager), one tab row over the middle (the change's conversation, then intent, spec, plan, build and review, marked done, current or ahead), a composer that previews every run before it starts, and one tool pane (changed files, checks or runs) beside or below the middle that expands to the whole window. Mount it under `provideKataChanges({ backend, runner, host })`; `runner` is the `KataRunnerBackend` above, and `backend` is `KataChangesBackend`:

| Method | What the host does |
|---|---|
| `ready(workdir)` | `kata changes ready` |
| `repo(folder)` | `kata changes repo` |
| `show(root, system, change)` | `kata changes show` |
| `context(root)` | `kata changes context`: every system's knowledge base, by system |
| `diff(root, system, change)` | `kata changes diff`: the branch's changed files against the default branch, with hunks and each task's files |
| `set(root, system, change, action)` | `kata changes set` |
| `check(root, system, change)` | `kata changes check` |
| `runSpec(root, request)` | `kata changes runspec` |

In .NET, `IKataChanges` gives a host each of these (`ContextAsync` and `DiffAsync` for the two reads above).
