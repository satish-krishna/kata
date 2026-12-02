using System.Buffers;
using System.Text.Json;
using System.Text.Json.Nodes;
using Corvus.Text.Json;
using FluentAssertions;
using Xunit;
using CorvusJsonSchema = Corvus.Text.Json.Validator.JsonSchema;

namespace Kata.Workflows.Tests;

/// <summary>
/// Proves <see cref="KataRunSpecWriter"/> produces valid <c>schema = 1</c> JSON files conforming
/// to the repository's drift-gated <c>schema/kata-runspec.schema.json</c>.
/// </summary>
public sealed class KataRunSpecWriterTests
{
    private static readonly Lazy<CorvusJsonSchema> RunSpecSchema = new(() =>
    {
        var schemaPath = Path.Combine(AppContext.BaseDirectory, "schema", "kata-runspec.schema.json");
        var text = File.ReadAllText(schemaPath);
        return CorvusJsonSchema.FromText(
            text,
            canonicalUri: "urn:kata:runspec-schema",
            options: new CorvusJsonSchema.Options(allowFileSystemAndHttpResolution: false));
    });

    private static string NewTempDir()
    {
        var dir = Path.Combine(Path.GetTempPath(), "kata-run-spec-writer-tests-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    private static void AssertValidAgainstRunSpecSchema(JsonObject runSpec)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using (var writer = new System.Text.Json.Utf8JsonWriter(buffer))
        {
            runSpec.WriteTo(writer);
        }

        using var collector = JsonSchemaResultsCollector.Create(JsonSchemaResultsLevel.Detailed);
        var valid = RunSpecSchema.Value.Validate(buffer.WrittenMemory, collector);
        var errors = collector.EnumerateResults()
            .Where(r => !r.IsMatch)
            .Select(r => $"{r.GetDocumentEvaluationLocationText()} {r.GetMessageText()}".Trim())
            .Distinct()
            .ToArray();

        valid.Should().BeTrue("generated run-spec must satisfy schema/kata-runspec.schema.json; errors: " + string.Join("; ", errors));
    }

    [Fact]
    public void Write_produces_a_minimal_schema_1_run_spec_and_omits_unset_leash_limits()
    {
        var dir = NewTempDir();
        try
        {
            var spec = new KataRunSpec
            {
                Task = "Fix the failing auth test",
                Workdir = dir,
                Skills = ["triage-alert", "read-only"],
                Leash = new KataLeash
                {
                    TimeoutSecs = 600,
                },
            };
            var filePath = Path.Combine(dir, KataRunSpecWriter.DefaultFileNameFor("wf-instance-1::launch"));

            var returnedPath = KataRunSpecWriter.Write(spec, dir, "wf-instance-1::launch", filePath);

            returnedPath.Should().Be(filePath);
            File.Exists(filePath).Should().BeTrue();

            var written = JsonNode.Parse(File.ReadAllText(filePath))!.AsObject();
            AssertValidAgainstRunSpecSchema(written);

            written["schema"]!.GetValue<int>().Should().Be(1);
            written["name"]!.GetValue<string>().Should().Be("wf-instance-1--launch");
            written["task"]!.GetValue<string>().Should().Be("Fix the failing auth test");
            written["workdir"]!.GetValue<string>().Should().Be(dir);
            written["skills"]!.Deserialize<string[]>().Should().BeEquivalentTo(["triage-alert", "read-only"]);
            written["leash"]!["timeout_secs"]!.GetValue<int>().Should().Be(600);

            // Unset max_turns means unbounded in Kata v4 -- must be omitted rather than clamped to 1.
            written["leash"]!.AsObject().ContainsKey("max_turns").Should().BeFalse();
            written["leash"]!.AsObject().ContainsKey("max_budget_usd").Should().BeFalse();
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void BuildRunSpec_serializes_every_v4_runspec_section_and_satisfies_schema()
    {
        var spec = new KataRunSpec
        {
            Name = "custom-run-name",
            Description = "Full v4 run spec",
            Task = "Implement the change",
            Context = "Extra context prepended",
            Workdir = "/repo",
            Identity = new KataIdentity
            {
                Mode = KataIdentityMode.Replace,
                SystemPrompt = "You are a strict reviewer.",
            },
            Skills = ["review"],
            Plugins = new Dictionary<string, KataPluginConfig>
            {
                ["hoshin"] = new() { Mcp = true, Env = ["GH_TOKEN"] },
            },
            Model = new KataModel { Id = "opus" },
            Leash = new KataLeash
            {
                MaxTurns = 12,
                TimeoutSecs = 900,
                MaxBudgetUsd = 2.5,
                Isolation = KataIsolation.Worktree,
            },
            Auth = new KataAuth
            {
                Bare = true,
                TokenEnv = "ANTHROPIC_API_KEY",
            },
            Interactive = new KataInteractive
            {
                Enabled = false,
                AnswerTimeoutSecs = 30,
            },
            Permissions = new KataPermissions
            {
                Mode = KataPermissionMode.Prompt,
                Unmatched = KataUnmatchedPolicy.Deny,
                Allow = ["Read", "Bash(git *)"],
                Deny = ["Bash(rm *)"],
            },
            Given = new KataGiven
            {
                Build = true,
                Hooks = ["user:hook:PreToolUse:*:0123456789abcdef"],
                Skills = [],
                Plugins = [],
                Instructions = ["project-local:instruction:CLAUDE.local.md"],
                ToolServers = [],
                RequiredPlugins = ["hoshin"],
            },
            Env = new Dictionary<string, string>
            {
                ["FOO"] = "bar",
            },
            EnvRemove = ["OLD_KEY"],
        };

        var runSpec = KataRunSpecWriter.BuildRunSpec(spec, "/repo", "corr-1");
        AssertValidAgainstRunSpecSchema(runSpec);

        runSpec["name"]!.GetValue<string>().Should().Be("custom-run-name");
        runSpec["description"]!.GetValue<string>().Should().Be("Full v4 run spec");
        runSpec["context"]!.GetValue<string>().Should().Be("Extra context prepended");
        runSpec["identity"]!["mode"]!.GetValue<string>().Should().Be("replace");
        runSpec["identity"]!["system_prompt"]!.GetValue<string>().Should().Be("You are a strict reviewer.");
        runSpec["plugins"]!["hoshin"]!["mcp"]!.GetValue<bool>().Should().BeTrue();
        runSpec["plugins"]!["hoshin"]!["env"]!.Deserialize<string[]>().Should().Equal("GH_TOKEN");
        runSpec["model"]!["id"]!.GetValue<string>().Should().Be("opus");
        runSpec["leash"]!["max_turns"]!.GetValue<int>().Should().Be(12);
        runSpec["leash"]!["timeout_secs"]!.GetValue<int>().Should().Be(900);
        runSpec["leash"]!["max_budget_usd"]!.GetValue<double>().Should().Be(2.5);
        runSpec["leash"]!["isolation"]!.GetValue<string>().Should().Be("worktree");
        runSpec["auth"]!["bare"]!.GetValue<bool>().Should().BeTrue();
        runSpec["auth"]!["token_env"]!.GetValue<string>().Should().Be("ANTHROPIC_API_KEY");
        runSpec["interactive"]!["enabled"]!.GetValue<bool>().Should().BeFalse();
        runSpec["interactive"]!["answer_timeout_secs"]!.GetValue<int>().Should().Be(30);
        runSpec["permissions"]!["mode"]!.GetValue<string>().Should().Be("prompt");
        runSpec["permissions"]!["unmatched"]!.GetValue<string>().Should().Be("deny");
        runSpec["permissions"]!["allow"]!.Deserialize<string[]>().Should().Equal("Read", "Bash(git *)");
        runSpec["permissions"]!["deny"]!.Deserialize<string[]>().Should().Equal("Bash(rm *)");
        runSpec["given"]!["build"]!.GetValue<bool>().Should().BeTrue();
        runSpec["given"]!["required_plugins"]!.Deserialize<string[]>().Should().Equal("hoshin");
        runSpec["env"]!["FOO"]!.GetValue<string>().Should().Be("bar");
        runSpec["env_remove"]!.Deserialize<string[]>().Should().Equal("OLD_KEY");
    }

    [Fact]
    public void BuildRunSpec_omits_unmatched_under_auto_mode_when_unset()
    {
        var spec = new KataRunSpec
        {
            Task = "t",
            Workdir = "/repo",
            Permissions = new KataPermissions
            {
                Mode = KataPermissionMode.Auto,
            },
        };

        var runSpec = KataRunSpecWriter.BuildRunSpec(spec, "/repo", "corr-auto");
        AssertValidAgainstRunSpecSchema(runSpec);

        runSpec["permissions"]!["mode"]!.GetValue<string>().Should().Be("auto");
        runSpec["permissions"]!.AsObject().ContainsKey("unmatched").Should().BeFalse();
    }

    [Fact]
    public void BuildRunSpec_defaults_a_null_skills_array_to_empty_rather_than_null()
    {
        var spec = new KataRunSpec { Task = "t", Workdir = "/repo", Skills = null! };

        var runSpec = KataRunSpecWriter.BuildRunSpec(spec, "/repo", "corr-1");
        AssertValidAgainstRunSpecSchema(runSpec);

        runSpec["skills"]!.Deserialize<string[]>().Should().BeEmpty();
    }

    [Theory]
    [InlineData("wf-1::launch", "wf-1--launch")]
    [InlineData("already-safe_123", "already-safe_123")]
    [InlineData("", "kata-run")]
    [InlineData(null, "kata-run")]
    public void SanitizeName_produces_a_non_empty_slug_safe_name(string? correlationKey, string expected)
    {
        KataRunSpecWriter.SanitizeName(correlationKey).Should().Be(expected);
    }
}
