namespace Kata.Workflows;

/// <summary>
/// What to run: a Kata <c>schema = 1</c> run-spec plus how the host wants to drive it.
/// </summary>
/// <param name="Spec">The run-spec.</param>
/// <param name="RunId">
/// The host's id for this run. It names the run-spec file written into the workdir
/// (<c>.kata-run-spec.&lt;id&gt;.json</c> unless <see cref="KataOptions.RunSpecFileName"/> is set),
/// which is removed once the run ends, and appears in logs.
/// </param>
public sealed record KataRunRequest(KataRunSpec Spec, string RunId)
{
    /// <summary>
    /// When <see langword="true"/> (the default), the engine's stdin stays open so the host can
    /// answer <c>ask.requested</c>, decide <c>permission.requested</c>, send messages and cancel.
    /// When <see langword="false"/>, stdin is closed at start: a question or permission check that
    /// would pause the run ends it at once with exit 123, and the control calls throw.
    /// </summary>
    public bool Interactive { get; init; } = true;

    /// <summary>
    /// How many events may wait for the reader (default 1,024). It is not a limit on how many
    /// events a run has: the reader takes them as they come. Only when the reader falls this far
    /// behind does the runner stop reading stdout until it catches up, so no event is ever dropped
    /// and the engine waits on its own output meanwhile. Control calls are not affected: they go
    /// to stdin and never pass through this buffer.
    /// </summary>
    public int EventBufferSize
    {
        get => _eventBufferSize;
        init => _eventBufferSize = value >= 1
            ? value
            : throw new ArgumentOutOfRangeException(nameof(EventBufferSize), "Must be at least 1.");
    }

    private readonly int _eventBufferSize = 1024;

    /// <summary>Passes <c>--full-payloads</c> to <c>kata run</c>.</summary>
    public bool FullPayloads { get; init; }

    /// <summary>
    /// Structured verdict file relative to the workdir (or absolute). Setting it makes the verdict
    /// required on a completed run.
    /// </summary>
    public string? VerdictFile { get; init; }

    /// <summary>
    /// When <see langword="true"/>, a completed run whose verdict file (default <c>result.json</c>)
    /// is missing or malformed ends as <see cref="KataExitStatus.Error"/>.
    /// </summary>
    public bool RequireVerdict { get; init; }
}

/// <summary>
/// Starts Kata runs a host can watch and steer while they work: live events, answers to the
/// <c>ask_user</c> tool, decisions for the <c>approve_tool</c> tool, messages and cancel. It has
/// no workflow-engine dependency, so any .NET host can use it; <see cref="InProcessKataLauncher"/>
/// is the Shokunin adapter over it.
/// </summary>
public interface IKataRunner
{
    /// <summary>
    /// Writes the run-spec and starts <c>kata run</c>. Returns once the process has started.
    /// </summary>
    /// <exception cref="KataRunStartException">
    /// <c>Kata:BinaryPath</c> is not configured and no bundled binary fits the platform, or the
    /// binary could not be started.
    /// </exception>
    Task<IKataRun> StartAsync(KataRunRequest request, CancellationToken cancellationToken = default);
}

/// <summary>
/// One started Kata run. Read <see cref="ReadEventsAsync"/> to the end (or dispose the run): events
/// wait in a bounded buffer (<see cref="KataRunRequest.EventBufferSize"/>), and a reader that stops
/// reading makes the engine wait rather than lose events.
/// </summary>
public interface IKataRun : IAsyncDisposable
{
    /// <summary>The <see cref="KataRunRequest.RunId"/> this run was started with.</summary>
    string RunId { get; }

    /// <summary>
    /// The run's events in order, as the engine prints them, ending after the terminal event
    /// (or when stdout closes). It can be read once.
    /// </summary>
    IAsyncEnumerable<KataEvent> ReadEventsAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Completes when the process has exited and its output is read, with the same outcome a
    /// Shokunin workflow receives on <c>kata.done</c>. Never faults.
    /// </summary>
    Task<KataOutcome> Completion { get; }

    /// <summary>
    /// Answers a pending <c>ask.requested</c> (the <c>ask_user</c> tool): one inner list per
    /// question, in order; the chosen option labels for <c>select</c> and <c>confirm</c>, a single
    /// typed string for <c>text</c>, and an empty list for a skipped optional question. Writes
    /// <c>answer &lt;id&gt; &lt;json&gt;</c>; the engine echoes <c>ask.answered</c>.
    /// </summary>
    Task AnswerAsync(
        string askId,
        IReadOnlyList<IReadOnlyList<string>> answers,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Settles a pending <c>permission.requested</c> (the <c>approve_tool</c> tool). The reason is
    /// what Claude sees on a denial; line breaks in it become spaces. Writes
    /// <c>decide &lt;id&gt; allow|deny [reason]</c>; the engine answers with <c>permission.decided</c>.
    /// </summary>
    Task DecideAsync(
        string permissionId,
        bool allow,
        string? reason = null,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Sends a message to the agent while it works. <paramref name="messageId"/> must be new within
    /// the run. Writes <c>say &lt;id&gt; &lt;json-string&gt;</c>; the engine answers with
    /// <c>message.sent</c> and <c>message.read</c>, or <c>message.refused</c>.
    /// </summary>
    Task SayAsync(string messageId, string text, CancellationToken cancellationToken = default);

    /// <summary>
    /// Asks the engine to cancel (it stops Claude, cleans up and ends with <c>run.cancelled</c>,
    /// exit 130), then kills the process tree if it has not exited within
    /// <paramref name="grace"/> (default 10 seconds). On a non-interactive run, whose stdin is
    /// closed, it kills at once. Completes when the process has exited.
    /// </summary>
    Task CancelAsync(TimeSpan? grace = null);
}

/// <summary>A Kata run could not be started.</summary>
public sealed class KataRunStartException : Exception
{
    public KataRunStartException(string message)
        : base(message)
    {
    }

    public KataRunStartException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
