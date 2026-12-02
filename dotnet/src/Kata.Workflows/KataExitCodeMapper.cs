namespace Kata.Workflows;

/// <summary>
/// Maps <c>kata run</c>'s frozen exit-code contract (<c>CONTRACTS.md</c> §3) to
/// <see cref="KataExitStatus"/>. Pure and side-effect-free so it is unit-testable in isolation.
/// </summary>
public static class KataExitCodeMapper
{
    /// <summary>
    /// 0=completed, 122=budget, 123=answerTimeout, 124=timeout, 125=turnCap, 130=cancelled.
    /// Anything else maps to <see cref="KataExitStatus.Error"/>.
    /// </summary>
    public static KataExitStatus Map(int exitCode) => exitCode switch
    {
        0 => KataExitStatus.Completed,
        122 => KataExitStatus.Budget,
        123 => KataExitStatus.AnswerTimeout,
        124 => KataExitStatus.Timeout,
        125 => KataExitStatus.TurnCap,
        130 => KataExitStatus.Cancelled,
        _ => KataExitStatus.Error,
    };
}
