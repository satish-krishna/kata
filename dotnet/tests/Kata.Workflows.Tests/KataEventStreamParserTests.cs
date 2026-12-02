using FluentAssertions;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// Proves <see cref="KataEventStreamParser"/> parses Kata's frozen NDJSON event stream
/// (<c>CONTRACTS.md</c> §2) and tolerates blank or non-JSON lines without throwing.
/// </summary>
public sealed class KataEventStreamParserTests
{
    [Fact]
    public void Parse_extracts_diff_and_completed_terminal_fields()
    {
        const string stdout = """
        {"type":"run.started","spec":"triage","model":"sonnet","workdir":"/repo","isolation":"worktree","worktree":"/tmp/wt","branch":"kata/triage-1"}
        {"type":"turn","n":1}
        not-valid-json-noise
        {"type":"run.diff","worktree":"/tmp/wt","branch":"kata/triage-1","files":[{"status":"M","path":"src/lib.rs"},{"status":"A","path":"tests/a.rs"}],"insertions":42,"deletions":7,"by_type":[{"file_type":"rs","files":2,"insertions":42,"deletions":7}]}
        {"type":"run.completed","exit_code":0,"is_error":false,"num_turns":5,"cost_usd":0.18,"duration_ms":12345,"result":"All tests passing."}
        """;

        var summary = KataEventStreamParser.Parse(stdout);

        summary.TerminalEventType.Should().Be("run.completed");
        summary.TerminalExitCode.Should().Be(0);
        summary.IsError.Should().BeFalse();
        summary.NumTurns.Should().Be(5);
        summary.CostUsd.Should().Be(0.18);
        summary.DurationMs.Should().Be(12345);
        summary.Result.Should().Be("All tests passing.");
        summary.ErrorMessage.Should().BeNull();

        summary.Diff.Should().NotBeNull();
        summary.Diff!.Worktree.Should().Be("/tmp/wt");
        summary.Diff.Branch.Should().Be("kata/triage-1");
        summary.Diff.Insertions.Should().Be(42);
        summary.Diff.Deletions.Should().Be(7);
        summary.Diff.Files.Should().HaveCount(2);
        summary.Diff.Files[0].Status.Should().Be("M");
        summary.Diff.Files[0].Path.Should().Be("src/lib.rs");
        summary.Diff.ByType.Should().ContainSingle();
        summary.Diff.ByType[0].FileType.Should().Be("rs");
    }

    [Fact]
    public void Parse_extracts_run_error_fields()
    {
        const string stdout = """
        {"type":"run.error","message":"budget ceiling reached","exit_code":122,"cost_usd":1.52,"duration_ms":9000}
        """;

        var summary = KataEventStreamParser.Parse(stdout);

        summary.TerminalEventType.Should().Be("run.error");
        summary.TerminalExitCode.Should().Be(122);
        summary.IsError.Should().BeTrue();
        summary.ErrorMessage.Should().Be("budget ceiling reached");
        summary.CostUsd.Should().Be(1.52);
        summary.DurationMs.Should().Be(9000);
    }

    [Fact]
    public void Parse_extracts_run_cancelled_fields()
    {
        const string stdout = """
        {"type":"run.cancelled","exit_code":130,"cost_usd":null,"duration_ms":4100}
        """;

        var summary = KataEventStreamParser.Parse(stdout);

        summary.TerminalEventType.Should().Be("run.cancelled");
        summary.TerminalExitCode.Should().Be(130);
        summary.IsError.Should().BeTrue();
        summary.CostUsd.Should().BeNull();
        summary.DurationMs.Should().Be(4100);
    }

    [Fact]
    public void Parse_returns_empty_for_null_or_blank_stdout()
    {
        KataEventStreamParser.Parse(null).Should().Be(KataEventSummary.Empty);
        KataEventStreamParser.Parse("   \n\n  ").Should().Be(KataEventSummary.Empty);
    }
}
