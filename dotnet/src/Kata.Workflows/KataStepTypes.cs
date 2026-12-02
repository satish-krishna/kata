namespace Kata.Workflows;

/// <summary>
/// Canonical logical step-type identifiers and event names for Kata workflow steps.
/// Register <see cref="All"/> (or merge it into your host's <c>StepTypeRegistry</c>) alongside
/// <see cref="KataWorkflowsServiceCollectionExtensions.AddKataWorkflows(Microsoft.Extensions.DependencyInjection.IServiceCollection, string)"/>.
/// </summary>
public static class KataStepTypes
{
    /// <summary>Step type id for <see cref="KataLaunchStep"/>.</summary>
    public const string Launch = "kata-launch";

    /// <summary>Step type id for <see cref="KataValidateStep"/>.</summary>
    public const string Validate = "kata-validate";

    /// <summary>External event name published when a Kata run finishes.</summary>
    public const string DoneEventName = "kata.done";

    /// <summary>All step-type mappings shipped by <c>Kata.Workflows</c>.</summary>
    public static IReadOnlyDictionary<string, Type> All { get; } = new Dictionary<string, Type>
    {
        [Launch] = typeof(KataLaunchStep),
        [Validate] = typeof(KataValidateStep),
    };
}
