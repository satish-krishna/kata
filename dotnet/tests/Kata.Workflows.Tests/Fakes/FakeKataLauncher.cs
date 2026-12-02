using System.Text.Json.Nodes;
using WorkflowCore.Interface;

namespace Kata.Workflows.Tests.Fakes;

/// <summary>
/// Test double for <see cref="IKataLauncher"/>: captures the last request and publishes a
/// configurable <see cref="KataOutcome"/> asynchronously so workflows exercise the real
/// <c>waitFor</c> park/resume flow without spawning an external binary.
/// </summary>
public sealed class FakeKataLauncher : IKataLauncher
{
    private readonly IWorkflowHost _host;

    public KataExitStatus Exit { get; set; } = KataExitStatus.Completed;

    public JsonObject? Verdict { get; set; }

    public string? Result { get; set; }

    public KataLaunchRequest? LastRequest { get; private set; }

    public string? LastCorrelationKey { get; private set; }

    public FakeKataLauncher(IWorkflowHost host)
    {
        _host = host;
    }

    public void Launch(KataLaunchRequest request, string correlationKey)
    {
        LastRequest = request;
        LastCorrelationKey = correlationKey;

        _ = Task.Run(async () =>
        {
            await Task.Delay(TimeSpan.FromMilliseconds(200)).ConfigureAwait(false);
            await _host.PublishEvent(
                KataStepTypes.DoneEventName,
                correlationKey,
                KataOutcome.Build(Exit, Verdict, Result)).ConfigureAwait(false);
        });
    }
}
