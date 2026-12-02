namespace Kata.Workflows;

/// <summary>
/// Normalized outcome status mapped from <c>kata run</c>'s frozen exit-code contract
/// (<c>CONTRACTS.md</c> §3). Serialized by <c>ShokuninJsonOptions.Default</c> as strict
/// <c>camelCase</c> strings: <c>completed</c>, <c>budget</c>, <c>answerTimeout</c>,
/// <c>timeout</c>, <c>turnCap</c>, <c>cancelled</c>, <c>error</c>.
/// </summary>
public enum KataExitStatus
{
    /// <summary>Exit code 0: the run finished on its own.</summary>
    Completed,

    /// <summary>Exit code 122: budget ceiling reached (<c>leash.max_budget_usd</c>).</summary>
    Budget,

    /// <summary>
    /// Exit code 123: nobody answered -- an unanswered <c>ask.requested</c> or undecided
    /// <c>permission.requested</c> exceeded <c>interactive.answer_timeout_secs</c>, or the engine's
    /// stdin was closed (EOF) so no answer could ever arrive.
    /// </summary>
    AnswerTimeout,

    /// <summary>Exit code 124: wall-clock timeout (<c>leash.timeout_secs</c>, or 1800s default).</summary>
    Timeout,

    /// <summary>Exit code 125: turn cap reached (<c>leash.max_turns</c>).</summary>
    TurnCap,

    /// <summary>Exit code 130: run cancelled.</summary>
    Cancelled,

    /// <summary>
    /// Any other exit code (including 1, 2, a process that could not be started, or a required
    /// verdict file that was missing or malformed).
    /// </summary>
    Error,
}
