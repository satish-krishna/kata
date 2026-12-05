using FluentAssertions;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// <see cref="KataEvent"/> reads a line's <c>type</c> with a forward scan and parses the rest only
/// when asked; <see cref="KataEventFold"/> parses only the events that carry outcome fields.
/// </summary>
public sealed class KataEventTests
{
    [Fact]
    public void TryParse_reads_the_type_and_keeps_the_line_unchanged()
    {
        const string line = """{"type":"assistant.text","text":"hello"}""";

        var ev = KataEvent.TryParse(line);

        ev!.Type.Should().Be("assistant.text");
        ev.RawJson.Should().BeSameAs(line);
        ev.Data["text"]!.GetValue<string>().Should().Be("hello");
    }

    [Fact]
    public void TryParse_finds_a_type_that_is_not_the_first_property()
    {
        var ev = KataEvent.TryParse("""{"id":"q1","nested":{"type":"inner"},"type":"ask.requested","questions":[]}""");

        ev!.Type.Should().Be("ask.requested");
    }

    [Fact]
    public void TryParse_finds_a_late_type_in_a_line_longer_than_the_scan_prefix()
    {
        var line = "{\"output\":\"" + new string('y', 5000) + "\",\"type\":\"tool.result\"}";

        KataEvent.TryParse(line)!.Type.Should().Be("tool.result");
    }

    [Fact]
    public void TryParse_reads_a_long_line_with_the_type_first()
    {
        var line = "{\"type\":\"tool.result\",\"output\":\"" + new string('y', 5000) + "\"}";

        var ev = KataEvent.TryParse(line)!;

        ev.Type.Should().Be("tool.result");
        ev.Data["output"]!.GetValue<string>().Should().HaveLength(5000);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("not json")]
    [InlineData("[1,2]")]
    [InlineData("""{"kind":"no type"}""")]
    [InlineData("""{"type":42}""")]
    public void TryParse_returns_null_for_lines_that_are_not_events(string line)
    {
        KataEvent.TryParse(line).Should().BeNull();
    }

    [Fact]
    public void Fold_ignores_events_without_outcome_fields_and_reads_the_terminal_one()
    {
        var fold = new KataEventFold();

        fold.Add(KataEvent.TryParse("""{"type":"assistant.text","text":"x"}""")!);
        fold.Add(KataEvent.TryParse("""{"type":"run.completed","exit_code":0,"is_error":false,"num_turns":3,"duration_ms":10,"result":"done"}""")!);

        var summary = fold.ToSummary();
        summary.TerminalEventType.Should().Be("run.completed");
        summary.NumTurns.Should().Be(3);
        summary.Result.Should().Be("done");
    }

    [Fact]
    public void EventBufferSize_must_be_at_least_one()
    {
        var make = () => new KataRunRequest(new KataRunSpec(), "r") { EventBufferSize = 0 };

        make.Should().Throw<ArgumentOutOfRangeException>();
    }
}
