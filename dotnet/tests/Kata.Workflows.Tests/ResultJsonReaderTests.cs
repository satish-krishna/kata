using FluentAssertions;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// Proves <see cref="ResultJsonReader"/>'s defined failure modes: missing, malformed, and
/// non-object JSON files all return <see langword="null"/> with a populated error message and never
/// throw.
/// </summary>
public sealed class ResultJsonReaderTests
{
    private static string NewTempDir()
    {
        var dir = Path.Combine(Path.GetTempPath(), "kata-result-json-tests-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        return dir;
    }

    [Fact]
    public void Read_returns_the_verdict_for_a_well_formed_result_json()
    {
        var dir = NewTempDir();
        try
        {
            File.WriteAllText(
                Path.Combine(dir, "result.json"),
                """{ "severity": "high", "recommendedAction": "escalate" }""");

            var verdict = ResultJsonReader.Read(dir, out var error);

            error.Should().BeNull();
            verdict.Should().NotBeNull();
            verdict!["severity"]!.GetValue<string>().Should().Be("high");
            verdict["recommendedAction"]!.GetValue<string>().Should().Be("escalate");
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void Read_supports_a_custom_relative_verdict_filename()
    {
        var dir = NewTempDir();
        try
        {
            Directory.CreateDirectory(Path.Combine(dir, "out"));
            File.WriteAllText(
                Path.Combine(dir, "out", "verdict.json"),
                """{ "approved": true }""");

            var verdict = ResultJsonReader.Read(dir, Path.Combine("out", "verdict.json"), out var error);

            error.Should().BeNull();
            verdict.Should().NotBeNull();
            verdict!["approved"]!.GetValue<bool>().Should().BeTrue();
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void Read_reports_a_defined_error_when_verdict_file_is_missing()
    {
        var dir = NewTempDir();
        try
        {
            var verdict = ResultJsonReader.Read(dir, out var error);

            verdict.Should().BeNull();
            error.Should().NotBeNullOrWhiteSpace();
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void Read_reports_a_defined_error_when_verdict_file_is_malformed()
    {
        var dir = NewTempDir();
        try
        {
            File.WriteAllText(Path.Combine(dir, "result.json"), "{ this is not valid json ");

            var verdict = ResultJsonReader.Read(dir, out var error);

            verdict.Should().BeNull();
            error.Should().NotBeNullOrWhiteSpace();
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void Read_reports_a_defined_error_when_verdict_file_is_not_a_json_object()
    {
        var dir = NewTempDir();
        try
        {
            File.WriteAllText(Path.Combine(dir, "result.json"), "[1, 2, 3]");

            var verdict = ResultJsonReader.Read(dir, out var error);

            verdict.Should().BeNull();
            error.Should().NotBeNullOrWhiteSpace();
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }
}
