using System.Text.Json.Nodes;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Shokunin.Workflows.Binding;
using Shokunin.Workflows.ErrorHandling;
using Shokunin.Workflows.Loading;
using Shokunin.Workflows.Schemas;
using WorkflowCore.Interface;
using WorkflowCore.Models;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// Proves <see cref="KataLaunchStep"/> binds a full Kata v4 run-spec from workflow data, invokes
/// <see cref="IKataLauncher"/> with a deterministic correlation key, and writes camelCase
/// <c>correlationKey</c> back to workflow data for downstream <c>waitFor</c> steps.
/// </summary>
public sealed class KataLaunchStepTests
{
    private sealed class RecordingKataLauncher : IKataLauncher
    {
        public KataLaunchRequest? LastRequest { get; private set; }

        public string? LastKey { get; private set; }

        public void Launch(KataLaunchRequest request, string correlationKey)
        {
            LastRequest = request;
            LastKey = correlationKey;
        }
    }

    private static async Task<WorkflowInstance> WaitForCompletionOrTimeout(
        IPersistenceProvider persistence,
        string workflowId,
        TimeSpan timeout)
    {
        var deadline = DateTime.UtcNow + timeout;
        WorkflowInstance? instance = null;
        while (DateTime.UtcNow < deadline)
        {
            instance = await persistence.GetWorkflowInstance(workflowId);
            if (instance.Status is WorkflowStatus.Complete or WorkflowStatus.Terminated)
            {
                return instance;
            }

            await Task.Delay(100);
        }

        return instance ?? throw new InvalidOperationException("Workflow instance was never persisted.");
    }

    private static ServiceProvider BuildHost(RecordingKataLauncher launcher)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddWorkflow();
        services.AddSingleton<IBinderRegistry>(new BinderRegistry());
        services.AddSingleton<IStepTypeRegistry>(new StepTypeRegistry(new Dictionary<string, Type>(KataStepTypes.All)));
        services.AddSingleton<IStepSchemaProvider>(new StepSchemaProvider());
        services.AddSingleton<IStepErrorPolicyStore>(new StepErrorPolicyStore());
        services.AddSingleton<ShokuninDefinitionLoader>();
        services.AddSingleton<IKataLauncher>(launcher);
        services.AddKataWorkflows(_ => { });

        return services.BuildServiceProvider();
    }

    [Fact]
    public async Task Launch_step_binds_v4_spec_calls_launcher_and_writes_correlation_key_to_data()
    {
        const string json = """
        {
          "id": "kata-launch-only",
          "version": 1,
          "metadata": { "displayName": "Kata test workflow", "description": "Test fixture for Kata.Workflows.", "category": "Tests" },
          "steps": [
            { "id": "launch", "stepType": "kata-launch", "inputPath": "$.spec", "outputPath": "$.kata" }
          ]
        }
        """;

        var launcher = new RecordingKataLauncher();

        using var provider = BuildHost(launcher);
        var host = provider.GetRequiredService<IWorkflowHost>();
        var workflowRegistry = provider.GetRequiredService<IWorkflowRegistry>();
        var persistence = provider.GetRequiredService<IPersistenceProvider>();
        var loader = provider.GetRequiredService<ShokuninDefinitionLoader>();

        workflowRegistry.RegisterWorkflow(loader.Load(json));

        host.Start();
        try
        {
            var seed = new JsonObject
            {
                ["spec"] = new JsonObject
                {
                    ["task"] = "Fix auth regression",
                    ["workdir"] = "/repo",
                    ["skills"] = new JsonArray("triage-alert"),
                    ["model"] = new JsonObject { ["id"] = "opus" },
                    ["leash"] = new JsonObject
                    {
                        ["maxTurns"] = 8,
                        ["timeoutSecs"] = 600,
                        ["maxBudgetUsd"] = 1.5,
                        ["isolation"] = "worktree",
                    },
                    ["permissions"] = new JsonObject
                    {
                        ["mode"] = "prompt",
                        ["unmatched"] = "deny",
                        ["allow"] = new JsonArray("Read"),
                    },
                    ["requireVerdict"] = true,
                    ["verdictFile"] = "out/verdict.json",
                    ["fullPayloads"] = true,
                },
            };

            var workflowId = await host.StartWorkflow("kata-launch-only", seed);
            var instance = await WaitForCompletionOrTimeout(persistence, workflowId, TimeSpan.FromSeconds(10));

            instance.Status.Should().Be(WorkflowStatus.Complete);

            var data = instance.Data.Should().BeOfType<JsonObject>().Subject;

            launcher.LastRequest.Should().NotBeNull();
            var spec = launcher.LastRequest!.Spec;
            spec.Task.Should().Be("Fix auth regression");
            spec.Workdir.Should().Be("/repo");
            spec.Skills.Should().ContainSingle().Which.Should().Be("triage-alert");
            spec.Model!.Id.Should().Be("opus");
            spec.Leash!.MaxTurns.Should().Be(8);
            spec.Leash.TimeoutSecs.Should().Be(600);
            spec.Leash.MaxBudgetUsd.Should().Be(1.5);
            spec.Leash.Isolation.Should().Be(KataIsolation.Worktree);
            spec.Permissions!.Mode.Should().Be(KataPermissionMode.Prompt);
            spec.Permissions.Unmatched.Should().Be(KataUnmatchedPolicy.Deny);
            spec.Permissions.Allow.Should().ContainSingle().Which.Should().Be("Read");

            launcher.LastRequest.RequireVerdict.Should().BeTrue();
            launcher.LastRequest.VerdictFile.Should().Be("out/verdict.json");
            launcher.LastRequest.FullPayloads.Should().BeTrue();

            var correlationKey = data["kata"]!["correlationKey"]!.GetValue<string>();
            correlationKey.Should().NotBeNullOrEmpty();
            launcher.LastKey.Should().Be(correlationKey);
        }
        finally
        {
            host.Stop();
        }
    }

    [Fact]
    public void StepSchemaProvider_exports_valid_camelCase_schemas_for_KataLaunchStep_and_KataValidateStep()
    {
        var provider = new StepSchemaProvider();

        var launchSchema = provider.GetSchema(typeof(KataLaunchStep));
        launchSchema.Should().NotBeNull();
        launchSchema!.Input["properties"]!.AsObject().ContainsKey("task").Should().BeTrue();
        launchSchema.Input["properties"]!.AsObject().ContainsKey("leash").Should().BeTrue();
        launchSchema.Output["properties"]!.AsObject().ContainsKey("correlationKey").Should().BeTrue();

        var validateSchema = provider.GetSchema(typeof(KataValidateStep));
        validateSchema.Should().NotBeNull();
        validateSchema!.Input["properties"]!.AsObject().ContainsKey("task").Should().BeTrue();
        validateSchema.Output["properties"]!.AsObject().ContainsKey("status").Should().BeTrue();
        validateSchema.EnumValuesAt("$.status").Should().BeEquivalentTo(["valid", "invalid", "error"]);
    }
}
