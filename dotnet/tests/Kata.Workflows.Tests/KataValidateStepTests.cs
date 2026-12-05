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
/// Proves <see cref="InProcessKataValidator"/> and <see cref="KataValidateStep"/> against Kata's
/// frozen <c>kata validate &lt;spec&gt;</c> exit-code contract (0=valid, 1=invalid, 2=error).
/// </summary>
public sealed class KataValidateStepTests
{
    private static readonly string FakeKataBinaryPath = Path.Combine(
        AppContext.BaseDirectory,
        "fixtures",
        OperatingSystem.IsWindows() ? "fake-kata.cmd" : "fake-kata.sh");

    private static ServiceProvider BuildHost(Action<KataOptions> configure)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddWorkflow();
        services.AddSingleton<IBinderRegistry>(new BinderRegistry());
        services.AddSingleton<IStepTypeRegistry>(new StepTypeRegistry(new Dictionary<string, Type>(KataStepTypes.All)));
        services.AddSingleton<IStepSchemaProvider>(new StepSchemaProvider());
        services.AddSingleton<IStepErrorPolicyStore>(new StepErrorPolicyStore());
        services.AddSingleton<ShokuninDefinitionLoader>();
        services.AddKataWorkflows(configure);

        return services.BuildServiceProvider();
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

    [Theory]
    [InlineData(@"C:\tools\kata.exe")]
    [InlineData(@"C:\fixtures\fake-kata.cmd")]
    public void BuildStartInfo_invokes_kata_validate_with_spec_file(string binaryPath)
    {
        const string specPath = @"C:\temp\kata-validate-1.json";
        var isWrapped = binaryPath.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase);

        var psi = InProcessKataValidator.BuildStartInfo(binaryPath, specPath);

        psi.FileName.Should().Be(isWrapped ? "cmd.exe" : binaryPath);
        psi.RedirectStandardInput.Should().BeTrue();
        psi.RedirectStandardOutput.Should().BeTrue();
        psi.RedirectStandardError.Should().BeTrue();

        var expectedArgs = isWrapped
            ? new[] { "/c", binaryPath, "validate", specPath }
            : new[] { "validate", specPath };
        psi.ArgumentList.Should().Equal(expectedArgs);
    }

    [Theory]
    [InlineData("validate-ok", true, "valid", 0, 0)]
    [InlineData("validate-invalid", false, "invalid", 1, 2)]
    [InlineData("validate-error", false, "error", 2, 1)]
    public async Task Validate_step_maps_kata_validate_exit_codes_and_errors_into_workflow_data(
        string fakeMode,
        bool expectedValid,
        string expectedStatus,
        int expectedExitCode,
        int expectedErrorCount)
    {
        const string json = """
        {
          "id": "kata-validate-only",
          "version": 1,
          "metadata": { "displayName": "Kata test workflow", "description": "Test fixture for Kata.Workflows.", "category": "Tests" },
          "steps": [
            { "id": "validate", "stepType": "kata-validate", "inputPath": "$.spec", "outputPath": "$.validation" }
          ]
        }
        """;

        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", fakeMode);
        try
        {
            using var provider = BuildHost(o => o.BinaryPath = FakeKataBinaryPath);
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
                        ["task"] = "check tests",
                        ["workdir"] = Path.GetTempPath(),
                    },
                };

                var workflowId = await host.StartWorkflow("kata-validate-only", seed);
                var instance = await WaitForCompletionOrTimeout(persistence, workflowId, TimeSpan.FromSeconds(15));

                instance.Status.Should().Be(WorkflowStatus.Complete);

                var validation = instance.Data.Should().BeOfType<JsonObject>().Subject["validation"]!.AsObject();
                validation["valid"]!.GetValue<bool>().Should().Be(expectedValid);
                validation["status"]!.GetValue<string>().Should().Be(expectedStatus);
                validation["exitCode"]!.GetValue<int>().Should().Be(expectedExitCode);
                validation["errors"]!.AsArray().Should().HaveCount(expectedErrorCount);
            }
            finally
            {
                host.Stop();
            }
        }
        finally
        {
            Environment.SetEnvironmentVariable("KATA_FAKE_MODE", null);
        }
    }

    [Fact]
    public async Task Validator_returns_error_when_BinaryPath_is_blank()
    {
        using var provider = BuildHost(o => o.BinaryPath = "");
        var validator = provider.GetRequiredService<IKataValidator>();

        var result = await validator.ValidateAsync(new KataRunSpec { Task = "t", Workdir = "/repo" });

        result.Valid.Should().BeFalse();
        result.Status.Should().Be(KataValidationStatus.Error);
        result.ExitCode.Should().BeNull();
        result.Errors.Should().ContainSingle(e => e.Contains("BinaryPath"));
    }
}
