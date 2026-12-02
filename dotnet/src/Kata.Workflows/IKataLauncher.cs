namespace Kata.Workflows;

/// <summary>
/// Parameters handed to <see cref="IKataLauncher.Launch"/>: the Kata <c>schema = 1</c> run-spec
/// plus launch-time orchestration options (verdict file reading and <c>--full-payloads</c>).
/// </summary>
public sealed record KataLaunchRequest(
    KataRunSpec Spec,
    string? VerdictFile = null,
    bool RequireVerdict = false,
    bool FullPayloads = false);

/// <summary>
/// The Kata orchestration seam: starts a Kata run for a given <see cref="KataLaunchRequest"/> and
/// correlation key. Implementations must eventually call
/// <c>host.PublishEvent(KataStepTypes.DoneEventName, correlationKey, outcome.ToJsonObject())</c>
/// to resume the workflow parked on the <c>waitFor</c> step.
/// </summary>
public interface IKataLauncher
{
    /// <summary>
    /// Launch a Kata run asynchronously. The implementation must never block the workflow step for
    /// the duration of the agent run and must publish exactly one <c>kata.done</c> event on every
    /// code path so the parked workflow is never left hanging.
    /// </summary>
    void Launch(KataLaunchRequest request, string correlationKey);
}
