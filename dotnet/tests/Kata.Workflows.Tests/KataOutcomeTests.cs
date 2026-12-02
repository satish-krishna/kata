using System.Text.Json.Nodes;
using FluentAssertions;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// Proves <see cref="KataOutcome"/> adheres to Shokunin ADR-0035: global <c>camelCase</c> property
/// names and strict <c>camelCase</c> string-only enums, with deep-cloned <see cref="KataOutcome.Verdict"/>.
/// </summary>
public sealed class KataOutcomeTests
{
    [Theory]
    [InlineData(KataExitStatus.Completed, "completed")]
    [InlineData(KataExitStatus.Budget, "budget")]
    [InlineData(KataExitStatus.AnswerTimeout, "answerTimeout")]
    [InlineData(KataExitStatus.Timeout, "timeout")]
    [InlineData(KataExitStatus.TurnCap, "turnCap")]
    [InlineData(KataExitStatus.Cancelled, "cancelled")]
    [InlineData(KataExitStatus.Error, "error")]
    public void Build_serializes_exit_status_as_camelCase_string(KataExitStatus status, string expected)
    {
        var json = KataOutcome.Build(status);

        json["exit"]!.GetValue<string>().Should().Be(expected);
    }

    [Fact]
    public void ToJsonObject_detaches_verdict_node_and_preserves_rich_fields()
    {
        var verdict = new JsonObject { ["severity"] = "high" };
        var container = new JsonObject { ["attached"] = verdict };
        _ = container;

        var json = KataOutcome.Build(
            KataExitStatus.Completed,
            verdict: verdict,
            result: "done",
            exitCode: 0,
            numTurns: 3,
            costUsd: 0.07,
            durationMs: 2500);

        json["exit"]!.GetValue<string>().Should().Be("completed");
        json["exitCode"]!.GetValue<int>().Should().Be(0);
        json["isError"]!.GetValue<bool>().Should().BeFalse();
        json["result"]!.GetValue<string>().Should().Be("done");
        json["numTurns"]!.GetValue<int>().Should().Be(3);
        json["costUsd"]!.GetValue<double>().Should().Be(0.07);
        json["durationMs"]!.GetValue<long>().Should().Be(2500);
        json["verdict"]!["severity"]!.GetValue<string>().Should().Be("high");
    }
}
