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
/// End-to-end process tests for <see cref="InProcessKataLauncher"/> using the cross-platform
/// <c>fake-kata</c> fixture: proves NDJSON event parsing, optional vs required verdict reading,
/// headless stdin EOF closing (exit 123), CLI argument shape, and the never-hang contract.
/// </summary>
public sealed class InProcessKataLauncherTests
{
    private static readonly string FakeKataBinaryPath = Path.Combine(
        AppContext.BaseDirectory,
        "fixtures",
        OperatingSystem.IsWindows() ? "fake-kata.cmd" : "fake-kata.sh");

    private const string LaunchAndWaitWorkflowJson = """
    {
      "id": "kata-launch-and-wait",
      "version": 1,
      "metadata": { "displayName": "Kata test workflow", "description": "Test fixture for Kata.Workflows.", "category": "Tests" },
      "steps": [
        { "id": "launch", "stepType": "kata-launch", "inputPath": "$.spec", "outputPath": "$.kata", "next": "wait" },
        { "id": "wait", "stepType": "noop", "waitFor": { "event": "kata.done", "key": "$.kata.correlationKey" }, "outputPath": "$.outcome" }
      ]
    }
    """;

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

    private static async Task<WorkflowInstance> RunWorkflowToCompletion(
        ServiceProvider provider,
        JsonObject seed,
        TimeSpan timeout)
    {
        var host = provider.GetRequiredService<IWorkflowHost>();
        var workflowRegistry = provider.GetRequiredService<IWorkflowRegistry>();
        var persistence = provider.GetRequiredService<IPersistenceProvider>();
        var loader = provider.GetRequiredService<ShokuninDefinitionLoader>();

        workflowRegistry.RegisterWorkflow(loader.Load(LaunchAndWaitWorkflowJson));

        host.Start();
        try
        {
            var workflowId = await host.StartWorkflow("kata-launch-and-wait", seed);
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
        finally
        {
            host.Stop();
        }
    }

    [Theory]
    [InlineData(@"C:\tools\kata.exe", false)]
    [InlineData(@"C:\tools\kata.exe", true)]
    [InlineData(@"C:\fixtures\fake-kata.cmd", false)]
    [InlineData(@"C:\fixtures\fake-kata.cmd", true)]
    public void BuildStartInfo_invokes_kata_run_with_spec_file_and_redirects_stdin(
        string binaryPath,
        bool fullPayloads)
    {
        const string workdir = @"C:\work\run-1";
        const string specPath = @"C:\work\run-1\.kata-run-spec.test.json";
        var isWrapped = binaryPath.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase);

        var psi = InProcessKataLauncher.BuildStartInfo(binaryPath, workdir, specPath, fullPayloads);

        psi.FileName.Should().Be(isWrapped ? "cmd.exe" : binaryPath);
        psi.WorkingDirectory.Should().Be(workdir);
        psi.RedirectStandardInput.Should().BeTrue("headless runs must close stdin to avoid hanging on ask.requested");
        psi.RedirectStandardOutput.Should().BeTrue();
        psi.RedirectStandardError.Should().BeTrue();
        psi.UseShellExecute.Should().BeFalse();

        var expectedArgs = new List<string>();
        if (isWrapped)
        {
            expectedArgs.Add("/c");
            expectedArgs.Add(binaryPath);
        }

        expectedArgs.Add("run");
        expectedArgs.Add(specPath);
        if (fullPayloads)
        {
            expectedArgs.Add("--full-payloads");
        }

        psi.ArgumentList.Should().Equal(expectedArgs);
        psi.ArgumentList.Should().NotContain(["--task", "--workdir", "--skills", "--max-turns", "--timeout"]);
    }

    [Fact]
    public async Task Real_launcher_parses_ndjson_events_and_verdict_from_spawned_fixture()
    {
        File.Exists(FakeKataBinaryPath).Should().BeTrue();
        var workdir = Path.Combine(Path.GetTempPath(), "kata-e2e-verdict-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(workdir);
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", "completed-with-verdict");

        try
        {
            using var provider = BuildHost(o => o.BinaryPath = FakeKataBinaryPath);
            var seed = new JsonObject
            {
                ["spec"] = new JsonObject
                {
                    ["task"] = "triage-alert",
                    ["workdir"] = workdir,
                    ["skills"] = new JsonArray("triage-alert"),
                    ["leash"] = new JsonObject { ["maxTurns"] = 8, ["timeoutSecs"] = 600 },
                },
            };

            var instance = await RunWorkflowToCompletion(provider, seed, TimeSpan.FromSeconds(15));
            instance.Status.Should().Be(WorkflowStatus.Complete);

            var data = instance.Data.Should().BeOfType<JsonObject>().Subject;
            var outcome = data["outcome"]!.AsObject();

            outcome["exit"]!.GetValue<string>().Should().Be("completed");
            outcome["exitCode"]!.GetValue<int>().Should().Be(0);
            outcome["isError"]!.GetValue<bool>().Should().BeFalse();
            outcome["result"]!.GetValue<string>().Should().Be("triage complete");
            outcome["numTurns"]!.GetValue<int>().Should().Be(4);
            outcome["costUsd"]!.GetValue<double>().Should().Be(0.12);
            outcome["durationMs"]!.GetValue<long>().Should().Be(3400);

            var diff = outcome["diff"]!.AsObject();
            diff["branch"]!.GetValue<string>().Should().Be("kata/test-1");
            diff["insertions"]!.GetValue<int>().Should().Be(10);
            diff["deletions"]!.GetValue<int>().Should().Be(3);

            var verdict = outcome["verdict"]!.AsObject();
            verdict["severity"]!.GetValue<string>().Should().Be("high");
            verdict["recommendedAction"]!.GetValue<string>().Should().Be("escalate");
        }
        finally
        {
            Environment.SetEnvironmentVariable("KATA_FAKE_MODE", null);
            Directory.Delete(workdir, recursive: true);
        }
    }

    [Fact]
    public async Task Completed_run_without_result_json_succeeds_when_verdict_is_not_required()
    {
        var workdir = Path.Combine(Path.GetTempPath(), "kata-e2e-noverdict-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(workdir);
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", "completed-no-verdict");

        try
        {
            using var provider = BuildHost(o => o.BinaryPath = FakeKataBinaryPath);
            var seed = new JsonObject
            {
                ["spec"] = new JsonObject
                {
                    ["task"] = "run checks",
                    ["workdir"] = workdir,
                },
            };

            var instance = await RunWorkflowToCompletion(provider, seed, TimeSpan.FromSeconds(15));
            instance.Status.Should().Be(WorkflowStatus.Complete);

            var outcome = instance.Data.Should().BeOfType<JsonObject>().Subject["outcome"]!.AsObject();
            outcome["exit"]!.GetValue<string>().Should().Be("completed");
            outcome["isError"]!.GetValue<bool>().Should().BeFalse();
            outcome["result"]!.GetValue<string>().Should().Be("all checks green");
            outcome["verdict"].Should().BeNull();
        }
        finally
        {
            Environment.SetEnvironmentVariable("KATA_FAKE_MODE", null);
            Directory.Delete(workdir, recursive: true);
        }
    }

    [Fact]
    public async Task Completed_run_without_result_json_maps_to_error_when_requireVerdict_is_true()
    {
        var workdir = Path.Combine(Path.GetTempPath(), "kata-e2e-reqverdict-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(workdir);
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", "completed-no-verdict");

        try
        {
            using var provider = BuildHost(o => o.BinaryPath = FakeKataBinaryPath);
            var seed = new JsonObject
            {
                ["spec"] = new JsonObject
                {
                    ["task"] = "triage",
                    ["workdir"] = workdir,
                    ["requireVerdict"] = true,
                },
            };

            var instance = await RunWorkflowToCompletion(provider, seed, TimeSpan.FromSeconds(15));
            instance.Status.Should().Be(WorkflowStatus.Complete);

            var outcome = instance.Data.Should().BeOfType<JsonObject>().Subject["outcome"]!.AsObject();
            outcome["exit"]!.GetValue<string>().Should().Be("error");
            outcome["isError"]!.GetValue<bool>().Should().BeTrue();
            outcome["errorMessage"]!.GetValue<string>().Should().Contain("Verdict file not found");
            outcome["verdict"].Should().BeNull();
        }
        finally
        {
            Environment.SetEnvironmentVariable("KATA_FAKE_MODE", null);
            Directory.Delete(workdir, recursive: true);
        }
    }

    [Fact]
    public async Task Launcher_closes_child_stdin_so_unanswerable_prompts_exit_123_answerTimeout()
    {
        var workdir = Path.Combine(Path.GetTempPath(), "kata-e2e-eof-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(workdir);
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", "require-stdin-eof");

        try
        {
            using var provider = BuildHost(o => o.BinaryPath = FakeKataBinaryPath);
            var seed = new JsonObject
            {
                ["spec"] = new JsonObject
                {
                    ["task"] = "asks a question",
                    ["workdir"] = workdir,
                },
            };

            var instance = await RunWorkflowToCompletion(provider, seed, TimeSpan.FromSeconds(15));
            instance.Status.Should().Be(WorkflowStatus.Complete);

            var outcome = instance.Data.Should().BeOfType<JsonObject>().Subject["outcome"]!.AsObject();
            outcome["exit"]!.GetValue<string>().Should().Be("answerTimeout");
            outcome["exitCode"]!.GetValue<int>().Should().Be(123);
            outcome["isError"]!.GetValue<bool>().Should().BeTrue();
            outcome["errorMessage"]!.GetValue<string>().Should().Contain("ask.requested");
        }
        finally
        {
            Environment.SetEnvironmentVariable("KATA_FAKE_MODE", null);
            Directory.Delete(workdir, recursive: true);
        }
    }

    [Fact]
    public async Task Launch_publishes_error_outcome_when_binary_cannot_start()
    {
        var missingPath = Path.Combine(
            Path.GetTempPath(),
            "kata-binary-that-does-not-exist-" + Guid.NewGuid().ToString("N") + ".exe");

        using var provider = BuildHost(o => o.BinaryPath = missingPath);
        var seed = new JsonObject
        {
            ["spec"] = new JsonObject
            {
                ["task"] = "triage",
                ["workdir"] = Path.GetTempPath(),
            },
        };

        var instance = await RunWorkflowToCompletion(provider, seed, TimeSpan.FromSeconds(15));
        instance.Status.Should().Be(WorkflowStatus.Complete);

        var outcome = instance.Data.Should().BeOfType<JsonObject>().Subject["outcome"]!.AsObject();
        outcome["exit"]!.GetValue<string>().Should().Be("error");
        outcome["isError"]!.GetValue<bool>().Should().BeTrue();
        outcome["errorMessage"]!.GetValue<string>().Should().NotBeNullOrWhiteSpace();
        outcome["verdict"].Should().BeNull();
    }

    [Fact]
    public async Task Launch_publishes_error_outcome_when_BinaryPath_is_blank()
    {
        using var provider = BuildHost(o => o.BinaryPath = "");
        var seed = new JsonObject
        {
            ["spec"] = new JsonObject
            {
                ["task"] = "triage",
                ["workdir"] = Path.GetTempPath(),
            },
        };

        var instance = await RunWorkflowToCompletion(provider, seed, TimeSpan.FromSeconds(15));
        instance.Status.Should().Be(WorkflowStatus.Complete);

        var outcome = instance.Data.Should().BeOfType<JsonObject>().Subject["outcome"]!.AsObject();
        outcome["exit"]!.GetValue<string>().Should().Be("error");
        outcome["errorMessage"]!.GetValue<string>().Should().Contain("BinaryPath");
    }
}
