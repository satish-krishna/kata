using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Shokunin.Workflows.Binding;
using Shokunin.Workflows.ErrorHandling;
using Shokunin.Workflows.Loading;
using Shokunin.Workflows.Metadata;
using Shokunin.Workflows.Schemas;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// Proves <see cref="KataWorkflowsServiceCollectionExtensions.AddKataWorkflows(IServiceCollection, string)"/>
/// satisfies Shokunin's DI-primary step construction contract (ADR-0026) and boot-safety contract
/// when the <c>"Kata"</c> configuration section is absent.
/// </summary>
public sealed class KataWorkflowsRegistrationTests
{
    [Fact]
    public void AddKataWorkflows_passes_ValidateScopes_and_ValidateOnBuild_without_Kata_config_section()
    {
        var config = new ConfigurationBuilder().Build();
        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(config);
        services.AddLogging();
        services.AddWorkflow();
        services.AddSingleton<IBinderRegistry>(new BinderRegistry());
        services.AddSingleton<IStepTypeRegistry>(new StepTypeRegistry(new Dictionary<string, Type>(KataStepTypes.All)));
        services.AddSingleton<IStepSchemaProvider>(new StepSchemaProvider());
        services.AddSingleton<IStepErrorPolicyStore>(new StepErrorPolicyStore());
        services.AddSingleton<ShokuninDefinitionLoader>();
        services.AddKataWorkflows();

        using var provider = services.BuildServiceProvider(new ServiceProviderOptions
        {
            ValidateScopes = true,
            ValidateOnBuild = true,
        });

        provider.GetRequiredService<IKataLauncher>().Should().BeOfType<InProcessKataLauncher>();
        provider.GetRequiredService<IKataValidator>().Should().BeOfType<InProcessKataValidator>();
        provider.GetRequiredService<IKataChanges>().Should().BeOfType<InProcessKataChanges>();
        provider.GetRequiredService<KataLaunchStep>().Should().NotBeNull();
        provider.GetRequiredService<KataValidateStep>().Should().NotBeNull();
    }

    [Fact]
    public void Loader_accepts_workflow_referencing_both_kata_validate_and_kata_launch()
    {
        const string workflowJson = """
        {
          "id": "validate-then-launch",
          "version": 1,
          "metadata": { "displayName": "Kata test workflow", "description": "Test fixture for Kata.Workflows.", "category": "Tests" },
          "steps": [
            { "id": "validate", "stepType": "kata-validate", "inputPath": "$.spec", "outputPath": "$.validation", "next": "launch" },
            { "id": "launch", "stepType": "kata-launch", "inputPath": "$.spec", "outputPath": "$.kata", "next": "wait" },
            { "id": "wait", "stepType": "noop", "waitFor": { "event": "kata.done", "key": "$.kata.correlationKey" }, "outputPath": "$.outcome" }
          ]
        }
        """;

        var services = new ServiceCollection();
        services.AddLogging();
        services.AddWorkflow();
        services.AddSingleton<IBinderRegistry>(new BinderRegistry());
        services.AddSingleton<IStepTypeRegistry>(new StepTypeRegistry(new Dictionary<string, Type>(KataStepTypes.All)));
        services.AddSingleton<IStepSchemaProvider>(new StepSchemaProvider());
        services.AddSingleton<IStepErrorPolicyStore>(new StepErrorPolicyStore());
        services.AddSingleton<ShokuninDefinitionLoader>();
        services.AddKataWorkflows(_ => { });

        using var provider = services.BuildServiceProvider();
        var loader = provider.GetRequiredService<ShokuninDefinitionLoader>();

        var act = () => loader.Load(workflowJson);

        act.Should().NotThrow();
    }

    [Theory]
    [InlineData(KataStepTypes.Launch)]
    [InlineData(KataStepTypes.Validate)]
    public void Every_Kata_step_carries_the_StepMetadata_Shokunin_requires_at_registration(string logicalName)
    {
        var stepType = KataStepTypes.All[logicalName];

        var metadata = StepMetadataResolver.ResolveRequired(stepType, logicalName);

        metadata.DisplayName.Should().NotBeNullOrWhiteSpace();
        metadata.Description.Should().NotBeNullOrWhiteSpace();
        metadata.Category.Should().Be("Agents");
    }
}
