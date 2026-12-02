# Kata.Workflows

Shokunin workflow steps for launching and validating [Kata](https://github.com/satish-krishna/kata) coding-agent runs (`kata-launch`, `kata-validate`), built on `Shokunin.Workflows` (`net10.0`, `System.Text.Json`, ADR-0026/ADR-0035).

## Installing

`Kata.Workflows` and its dependency `Shokunin.Workflows` are published to GitHub Packages:

```
https://nuget.pkg.github.com/satish-krishna/index.json
```

Export a GitHub token with `read:packages` scope (`SHOKUNIN_NUGET_TOKEN`) and configure `nuget.config`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
    <add key="satish-krishna-github" value="https://nuget.pkg.github.com/satish-krishna/index.json" />
  </packageSources>
  <packageSourceCredentials>
    <satish-krishna-github>
      <add key="Username" value="satish-krishna" />
      <add key="ClearTextPassword" value="%SHOKUNIN_NUGET_TOKEN%" />
    </satish-krishna-github>
  </packageSourceCredentials>
</configuration>
```

Then install the package:

```bash
dotnet add package Kata.Workflows
```

## Wiring into a Shokunin host

Register the steps and services in DI via `AddKataWorkflows()`, and merge `KataStepTypes.All` into your `StepTypeRegistry`:

```csharp
using Kata.Workflows;
using Shokunin.Workflows.Loading;

services.AddKataWorkflows(); // binds "Kata" config section lazily (boot-safe when absent)

var stepMap = new Dictionary<string, Type>(KataStepTypes.All)
{
    // plus your own domain steps
};
services.AddSingleton<IStepTypeRegistry>(new StepTypeRegistry(stepMap));
```

Configuration (`appsettings.json` or environment variables):

```json
{
  "Kata": {
    "BinaryPath": "/path/to/kata",
    "Workdir": "/optional/default/base/dir"
  }
}
```

## Steps

### `kata-validate` (`KataValidateStep`)

Preflight-validates a `KataRunSpec` via `kata validate <spec>` without spawning Claude. Writes `{ valid, status, exitCode, errors }` where `status` is `"valid"`, `"invalid"`, or `"error"`.

### `kata-launch` (`KataLaunchStep`)

Starts `kata run <spec-file>` asynchronously on a background task and returns `{ correlationKey }`. Pair it with Shokunin's built-in `waitFor` step listening for `kata.done` on `$.kata.correlationKey`:

```json
{
  "id": "agent-task",
  "version": 1,
  "steps": [
    { "id": "validate", "stepType": "kata-validate", "inputPath": "$.spec", "outputPath": "$.validation", "outcomeFrom": "$.validation.status", "outcomes": { "valid": "launch" }, "default": "reject" },
    { "id": "launch", "stepType": "kata-launch", "inputPath": "$.spec", "outputPath": "$.kata", "next": "wait" },
    { "id": "wait", "stepType": "noop", "waitFor": { "event": "kata.done", "key": "$.kata.correlationKey" }, "outputPath": "$.outcome" }
  ]
}
```

When the run finishes, `InProcessKataLauncher` closes stdin (so headless `ask_user` prompts exit 123 rather than hanging), parses Kata's NDJSON stdout events (`run.diff`, `run.completed`, `run.error`, `run.cancelled`), optionally reads `<workdir>/result.json` (or fails with `error` when `requireVerdict: true` / `verdictFile` is set and missing/malformed), and publishes a `KataOutcome` to `kata.done`:

- `exit`: `"completed"` (0), `"budget"` (122), `"answerTimeout"` (123), `"timeout"` (124), `"turnCap"` (125), `"cancelled"` (130), or `"error"` (anything else)
- `exitCode`, `isError`, `result`, `errorMessage`, `numTurns`, `costUsd`, `durationMs`
- `diff`: `{ worktree, branch, files, insertions, deletions, byType }` (when `run.diff` was emitted)
- `verdict`: parsed JSON object from `result.json` / `verdictFile` (when present)
