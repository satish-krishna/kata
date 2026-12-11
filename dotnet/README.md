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

`Kata.Workflows` needs `Shokunin.Workflows` 0.4.1 or later. Both steps carry the `StepMetadata` Shokunin requires at registration, so they show in Studio's step palette under **Agents**.

In a host built with `Shokunin.Hosting` (`AddShokuninWeb` or `AddShokunin`), register the steps on the Shokunin builder and the services with `AddKataWorkflows()`. Shokunin builds the `IStepTypeRegistry` from its `AddStep` calls, so do not register a `StepTypeRegistry` of your own: it would replace Shokunin's and drop every other step.

```csharp
using Kata.Workflows;

builder.Services.AddKataWorkflows(); // binds the "Kata" config section lazily (boot-safe when absent)

builder.AddShokuninWeb(shokunin =>
{
    foreach (var (logicalName, stepType) in KataStepTypes.All)
    {
        shokunin.AddStep(logicalName, stepType);
    }
});
```

In a host that wires the engine by hand, without `Shokunin.Hosting`, merge `KataStepTypes.All` into the one `StepTypeRegistry` you build:

```csharp
services.AddKataWorkflows();

var stepMap = new Dictionary<string, Type>(KataStepTypes.All)
{
    // plus your own domain steps
};
services.AddSingleton<IStepTypeRegistry>(new StepTypeRegistry(stepMap));
```

If your `nuget.config` maps package patterns to sources, map `Kata.*` to the GitHub Packages source as well as `Shokunin.*`, or `Kata.Workflows` is looked up on nuget.org and the restore fails.

Configuration (`appsettings.json` or environment variables), all optional:

```json
{
  "Kata": {
    "BinaryPath": "/optional/path/to/kata",
    "Workdir": "/optional/default/base/dir",
    "RunSpecFileName": "optional-run-spec-file-name.json",
    "HoshinPluginPath": "/optional/path/to/hoshin"
  }
}
```

`RunSpecFileName` names the run-spec file written into the workdir instead of the generated `.kata-run-spec.<runId>.json`. `HoshinPluginPath` is the hoshin plugin folder (2.0.0 or later) that `IKataChanges` checks run with; empty, `kata changes` finds the plugin the catalog finds.

The package ships the `kata` binary for `linux-x64`, `linux-arm64`, `osx-x64`, `osx-arm64` and `win-x64` (`runtimes/<rid>/native/kata[.exe]`, built from the same tag as the package). With `BinaryPath` empty, runs, validations and previews use the one for the machine (`KataBinary.Resolve`); set `BinaryPath` to use another build. The Linux binaries are built on Ubuntu 22.04, so they need glibc 2.35 or later; OpenSSL is linked into every binary except the Windows one, which needs none.

The run-spec file a run is given (`<workdir>/.kata-run-spec.<runId>.json`) is removed once the run ends, however it ends.

## Steps

### `kata-validate` (`KataValidateStep`)

Preflight-validates a `KataRunSpec` via `kata validate <spec>` without spawning Claude. Writes `{ valid, status, exitCode, errors }` where `status` is `"valid"`, `"invalid"`, or `"error"`.

### `kata-launch` (`KataLaunchStep`)

Starts `kata run <spec-file>` asynchronously on a background task and returns `{ correlationKey }`. Pair it with Shokunin's built-in `waitFor` step listening for `kata.done` on `$.kata.correlationKey`:

```json
{
  "id": "agent-task",
  "version": 1,
  "metadata": { "displayName": "Agent task", "description": "Validates a Kata run-spec, runs it, and waits for the outcome.", "category": "Agents" },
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

## Run preview (`IKataPreviewer`)

`IKataPreviewer.PreviewAsync(spec)` runs `kata preview <spec>` and returns what a run of the spec would start with, without starting Claude: the items it is given (skills, plugins, MCP servers, hooks, context files, each with its source and whether it can be switched off), the settings and environment variables it gets, the items `given` names that are missing, and any settings file that could not be read. `KataPreviewResult.Preview` is the engine's JSON object as printed, the same one the Workbench shows before a run, so a host can pass it to `@satish-krishna/kata-runner` unchanged. `AddKataWorkflows()` registers it as `InProcessKataPreviewer`.

## Streaming runs (`IKataRunner`)

`IKataRunner` starts a run a host can watch and steer while it works, with no workflow engine involved. `AddKataWorkflows()` registers it as `ProcessKataRunner`; `kata-launch` uses the same runner in headless mode.

```csharp
await using var run = await runner.StartAsync(new KataRunRequest(spec, runId));

await foreach (var ev in run.ReadEventsAsync(ct))
{
    relay.Publish(ev.RawJson); // the line exactly as kata printed it, never parsed

    if (ev.AsAskRequest() is { } ask)               // Kata's ask_user tool
    {
        var answers = await AskOperator(ask);        // one inner list per question
        await run.AnswerAsync(ask.Id, answers);
    }
    else if (ev.AsPermissionRequest() is { } check) // Kata's approve_tool tool
    {
        await run.DecideAsync(check.Id, allow: await Approve(check), reason: "needs review");
    }
}

var outcome = await run.Completion; // the same KataOutcome kata.done carries
```

- `ReadEventsAsync` yields every event in order and ends after the terminal one. Read it to the end, or dispose the run.
- `KataRunRequest.EventBufferSize` (default 1,024) is how far the reader may fall behind, not how many events a run has. When the reader is that far behind, the runner stops reading stdout until it catches up: no event is dropped, and the engine waits on its own output meanwhile. Control calls go to stdin and never wait on this buffer.
- Each event costs one forward scan of its line for `type`, which Kata prints first. `RawJson` is the line as printed; `Data` parses it on first access. The outcome fold parses only `run.diff` and the terminal events.
- `AnswerAsync`, `DecideAsync`, `SayAsync` and `CancelAsync` write the stdin control lines `answer`, `decide`, `say` and `cancel`. `CancelAsync` kills the process tree if the engine has not exited after the grace period (10 seconds by default).
- `KataRunRequest.Interactive` is `true` by default. Set it to `false` to close stdin at start: a question then ends the run with exit 123, and the control calls throw.
- `StartAsync` throws `KataRunStartException` when `Kata:BinaryPath` is not set and no bundled binary fits the machine, or the binary cannot start.

## Repository changes and tickets (`IKataChanges`)

`IKataChanges` wraps `kata changes <verb>` for a hoshin repository (the AI-SDLC mode): `ReadyAsync`, `RepoAsync`, `ShowAsync`, `ContextAsync`, `DiffAsync`, `SetAsync` (accept or reject an intent, spec or plan), `DeleteAsync` (a change whose build has not started), `RunSpecAsync` (the run-spec of a hoshin skill run, which you then start with `IKataRunner`) and `CheckAsync`. `AddKataWorkflows()` registers it as `InProcessKataChanges`. Each call returns a `KataChangesResult` with `Ok`, the engine's JSON `Answer` as printed, the `ExitCode` and the `Errors`; a host can pass the answers to the `@satish-krishna/kata-runner` change screens unchanged.

Each system uses one ticket tracker, Jira or a GitHub project, named in its `intent/<system>/tracker.json`. The ticket calls (`TicketStatusAsync`, `TicketShowAsync`, `TicketMovesAsync`, `TicketMoveAsync`, `TicketWhoamiAsync`, `TicketSetupAsync`, and the `RunSpecAsync` overload) take a `KataTicketAccess(Enabled, JiraEmail)`. It reaches `kata` as the environment variables `KATA_TICKETS_ENABLED` (`1` or `0`) and `KATA_JIRA_EMAIL` (Jira Cloud only). No token is ever part of it: `kata` reads it from the OS credential store or from `KATA_JIRA_TOKEN` or `KATA_GITHUB_TOKEN`, and `TicketLoginAsync(tracker, host, token)` hands a token to the binary on standard input. `TicketSetupAsync` takes the `TrackerSetup` JSON the change screens send (`{"tracker":"jira",..}` or `{"tracker":"github",..}`).
