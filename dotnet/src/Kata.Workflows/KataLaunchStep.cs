using Shokunin.Workflows.Metadata;
using Shokunin.Workflows.Steps;
using WorkflowCore.Interface;

namespace Kata.Workflows;

/// <summary>
/// Input DTO <see cref="KataLaunchStep"/> binds from workflow data at its <c>inputPath</c>:
/// mirrors Kata's full <c>schema = 1</c> run-spec plus optional launch-level verdict and payload
/// controls. Bound via <c>ShokuninJsonOptions.Default</c> (<c>camelCase</c>, strict string enums).
/// </summary>
public sealed class KataLaunchIn
{
    public string? Name { get; set; }

    public string? Description { get; set; }

    public string Task { get; set; } = "";

    public string? Context { get; set; }

    public string Workdir { get; set; } = "";

    public KataIdentity? Identity { get; set; }

    public string[] Skills { get; set; } = [];

    public Dictionary<string, KataPluginConfig>? Plugins { get; set; }

    public KataModel? Model { get; set; }

    public KataLeash? Leash { get; set; }

    public KataAuth? Auth { get; set; }

    public KataInteractive? Interactive { get; set; }

    public KataPermissions? Permissions { get; set; }

    public KataGiven? Given { get; set; }

    public Dictionary<string, string>? Env { get; set; }

    public string[]? EnvRemove { get; set; }

    /// <summary>
    /// Optional structured verdict filename relative to <see cref="Workdir"/> (or absolute).
    /// Setting this implies the verdict file is required on a completed run.
    /// </summary>
    public string? VerdictFile { get; set; }

    /// <summary>
    /// When <see langword="true"/>, a completed run (exit 0) whose verdict file (default
    /// <c>result.json</c>) is missing or malformed is mapped to <see cref="KataExitStatus.Error"/>.
    /// When <see langword="false"/> (default), <c>result.json</c> is read opportunistically if present.
    /// </summary>
    public bool RequireVerdict { get; set; }

    /// <summary>
    /// When <see langword="true"/>, passes <c>--full-payloads</c> to <c>kata run</c>.
    /// </summary>
    public bool FullPayloads { get; set; }

    public KataRunSpec ToRunSpec() => new()
    {
        Name = Name,
        Description = Description,
        Task = Task,
        Context = Context,
        Workdir = Workdir,
        Identity = Identity,
        Skills = Skills,
        Plugins = Plugins,
        Model = Model,
        Leash = Leash,
        Auth = Auth,
        Interactive = Interactive,
        Permissions = Permissions,
        Given = Given,
        Env = Env,
        EnvRemove = EnvRemove,
    };
}

/// <summary>
/// Output DTO <see cref="KataLaunchStep"/> writes to workflow data at its <c>outputPath</c>.
/// <c>ShokuninJsonOptions.Default</c> applies <c>camelCase</c> globally, so
/// <see cref="CorrelationKey"/> lands at e.g. <c>$.kata.correlationKey</c>.
/// </summary>
public sealed class KataLaunchOut
{
    public string CorrelationKey { get; set; } = "";
}

/// <summary>
/// DI-constructed Shokunin workflow step (<c>kata-launch</c>): binds a Kata run-spec from workflow
/// data, computes a deterministic correlation key (<c>{workflowId}::{stepExternalId}</c>), starts
/// the run via <see cref="IKataLauncher"/>, and writes the key back to workflow data so a
/// downstream <c>waitFor</c> step on <c>kata.done</c> binds its <c>EventKey</c> from it.
/// </summary>
public sealed class KataLaunchStep : SchemaStep<KataLaunchIn, KataLaunchOut>, IStepMetadata
{
    /// <summary>
    /// Step metadata Shokunin requires at registration (from <c>Shokunin.Workflows</c> 0.4) and
    /// shows in Studio's step palette.
    /// </summary>
    public static StepMetadata Metadata { get; } = new(
        DisplayName: "Kata Launch",
        Description: "Starts a headless Kata coding-agent run from a run-spec in workflow data and returns a correlation key; pair it with a waitFor step on kata.done to receive the run's outcome.",
        Category: "Agents",
        Tags: ["kata", "agent", "claude"],
        Version: "1.0.0");

    private readonly IKataLauncher _launcher;

    public KataLaunchStep(IKataLauncher launcher)
    {
        _launcher = launcher;
    }

    protected override Task<KataLaunchOut> Execute(KataLaunchIn input, IStepExecutionContext ctx)
    {
        var key = $"{ctx.Workflow.Id}::{ctx.Step.ExternalId}";

        _launcher.Launch(
            new KataLaunchRequest(
                input.ToRunSpec(),
                input.VerdictFile,
                input.RequireVerdict,
                input.FullPayloads),
            key);

        return Task.FromResult(new KataLaunchOut { CorrelationKey = key });
    }
}
