using System.Text.Json;
using System.Text.Json.Nodes;
using Shokunin.Workflows.Json;

namespace Kata.Workflows;

/// <summary>
/// Outcome payload published on <see cref="KataStepTypes.DoneEventName"/> (<c>kata.done</c>) when
/// a Kata run finishes. Serializes through <see cref="ShokuninJsonOptions.Default"/> so every
/// property is <c>camelCase</c> and <see cref="Exit"/> is a strict <c>camelCase</c> string enum
/// (ADR-0035).
/// </summary>
public sealed class KataOutcome
{
    public KataExitStatus Exit { get; set; } = KataExitStatus.Error;

    public int? ExitCode { get; set; }

    public bool IsError { get; set; }

    public string? Result { get; set; }

    public string? ErrorMessage { get; set; }

    public int? NumTurns { get; set; }

    public double? CostUsd { get; set; }

    public long? DurationMs { get; set; }

    public KataDiffSummary? Diff { get; set; }

    public JsonObject? Verdict { get; set; }

    /// <summary>
    /// Converts this outcome into a detached <see cref="JsonObject"/> suitable for
    /// <c>IWorkflowHost.PublishEvent("kata.done", correlationKey, ...)</c>.
    /// </summary>
    public JsonObject ToJsonObject()
    {
        var copy = new KataOutcome
        {
            Exit = Exit,
            ExitCode = ExitCode,
            IsError = IsError,
            Result = Result,
            ErrorMessage = ErrorMessage,
            NumTurns = NumTurns,
            CostUsd = CostUsd,
            DurationMs = DurationMs,
            Diff = Diff,
            Verdict = Verdict?.DeepClone().AsObject(),
        };

        return JsonSerializer.SerializeToNode(copy, ShokuninJsonOptions.Default)!.AsObject();
    }

    /// <summary>
    /// Convenience factory for tests and fakes building a minimal outcome payload.
    /// </summary>
    public static JsonObject Build(
        KataExitStatus exit,
        JsonObject? verdict = null,
        string? result = null,
        string? errorMessage = null,
        int? exitCode = null,
        int? numTurns = null,
        double? costUsd = null,
        long? durationMs = null,
        KataDiffSummary? diff = null,
        bool? isError = null)
    {
        var outcome = new KataOutcome
        {
            Exit = exit,
            ExitCode = exitCode,
            IsError = isError ?? exit != KataExitStatus.Completed,
            Result = result,
            ErrorMessage = errorMessage,
            NumTurns = numTurns,
            CostUsd = costUsd,
            DurationMs = durationMs,
            Diff = diff,
            Verdict = verdict,
        };

        return outcome.ToJsonObject();
    }
}
