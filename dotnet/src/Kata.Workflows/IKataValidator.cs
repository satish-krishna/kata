namespace Kata.Workflows;

/// <summary>
/// Normalized validation outcome mapped from <c>kata validate</c>'s frozen exit-code contract
/// (<c>CONTRACTS.md</c> §3): 0 = <see cref="Valid"/>, 1 = <see cref="Invalid"/>,
/// 2 (or failed start) = <see cref="Error"/>.
/// Serialized by <c>ShokuninJsonOptions.Default</c> as strict <c>camelCase</c> strings.
/// </summary>
public enum KataValidationStatus
{
    Valid,
    Invalid,
    Error,
}

/// <summary>Result of running <c>kata validate &lt;spec&gt;</c>.</summary>
public sealed record KataValidationResult(
    bool Valid,
    KataValidationStatus Status,
    int? ExitCode,
    string[] Errors);

/// <summary>
/// Pure preflight seam wrapping <c>kata validate &lt;spec&gt;</c> (<c>CONTRACTS.md</c> §4):
/// validates a <see cref="KataRunSpec"/> without spawning Claude or starting a run.
/// </summary>
public interface IKataValidator
{
    Task<KataValidationResult> ValidateAsync(
        KataRunSpec spec,
        string? correlationKey = null,
        CancellationToken cancellationToken = default);
}
