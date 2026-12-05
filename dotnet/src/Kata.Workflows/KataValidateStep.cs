using Shokunin.Workflows.Metadata;
using Shokunin.Workflows.Steps;
using WorkflowCore.Interface;

namespace Kata.Workflows;

/// <summary>
/// Output DTO <see cref="KataValidateStep"/> writes to workflow data at its <c>outputPath</c>.
/// Workflows can branch on <see cref="Status"/> (<c>"valid"</c>, <c>"invalid"</c>, <c>"error"</c>)
/// via <c>outcomeFrom</c>.
/// </summary>
public sealed class KataValidateOut
{
    public bool Valid { get; set; }

    public KataValidationStatus Status { get; set; }

    public int? ExitCode { get; set; }

    public string[] Errors { get; set; } = [];
}

/// <summary>
/// DI-constructed Shokunin workflow step (<c>kata-validate</c>): preflight-validates a
/// <see cref="KataRunSpec"/> through <see cref="IKataValidator"/> (<c>kata validate &lt;spec&gt;</c>)
/// without spawning Claude or starting a run.
/// </summary>
public sealed class KataValidateStep : SchemaStep<KataRunSpec, KataValidateOut>, IStepMetadata
{
    /// <summary>
    /// Step metadata Shokunin requires at registration (from <c>Shokunin.Workflows</c> 0.4) and
    /// shows in Studio's step palette.
    /// </summary>
    public static StepMetadata Metadata { get; } = new(
        DisplayName: "Kata Validate",
        Description: "Checks a Kata run-spec with kata validate without starting Claude, and writes valid, status, exitCode and errors to workflow data.",
        Category: "Agents",
        Tags: ["kata", "agent", "validation"],
        Version: "1.0.0");

    private readonly IKataValidator _validator;

    public KataValidateStep(IKataValidator validator)
    {
        _validator = validator;
    }

    protected override async Task<KataValidateOut> Execute(KataRunSpec input, IStepExecutionContext ctx)
    {
        var key = $"{ctx.Workflow.Id}::{ctx.Step.ExternalId}";
        var result = await _validator.ValidateAsync(input, key, ctx.CancellationToken).ConfigureAwait(false);

        return new KataValidateOut
        {
            Valid = result.Valid,
            Status = result.Status,
            ExitCode = result.ExitCode,
            Errors = result.Errors,
        };
    }
}
