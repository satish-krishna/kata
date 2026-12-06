using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// <see cref="InProcessKataPreviewer"/> against the <c>fake-kata</c> fixture, and how
/// <see cref="KataBinary"/> finds the binary the package ships.
/// </summary>
public sealed class KataPreviewerAndBinaryTests : IDisposable
{
    private static readonly string FakeKataBinaryPath = Path.Combine(
        AppContext.BaseDirectory,
        "fixtures",
        OperatingSystem.IsWindows() ? "fake-kata.cmd" : "fake-kata.sh");

    private readonly string _dir;

    public KataPreviewerAndBinaryTests()
    {
        _dir = Path.Combine(Path.GetTempPath(), "kata-preview-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_dir);
    }

    public void Dispose()
    {
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", null);
        Directory.Delete(_dir, recursive: true);
    }

    [Fact]
    public async Task Preview_returns_the_engine_preview_object()
    {
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", "completed-no-verdict");
        var before = TempPreviewFiles();

        var result = await Previewer(FakeKataBinaryPath).PreviewAsync(Spec());

        result.Ok.Should().BeTrue();
        result.ExitCode.Should().Be(0);
        result.Preview!["items"]![0]!["name"]!.GetValue<string>().Should().Be("triage");
        TempPreviewFiles().Should().BeSubsetOf(before);
    }

    [Fact]
    public async Task Preview_reports_the_engine_error_lines()
    {
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", "preview-error");

        var result = await Previewer(FakeKataBinaryPath).PreviewAsync(Spec());

        result.Ok.Should().BeFalse();
        result.ExitCode.Should().Be(2);
        result.Errors.Should().Equal("error: failed to parse run-spec JSON");
    }

    [Fact]
    public async Task Preview_fails_cleanly_when_the_binary_cannot_start()
    {
        var result = await Previewer(Path.Combine(_dir, "no-such-kata")).PreviewAsync(Spec());

        result.Ok.Should().BeFalse();
        result.ExitCode.Should().BeNull();
        result.Errors.Should().ContainSingle();
    }

    [Fact]
    public void BinaryPath_wins_over_the_bundled_binary()
    {
        KataBinary.Resolve(new KataOptions { BinaryPath = "/opt/kata" }).Should().Be("/opt/kata");
    }

    [Fact]
    public void Bundled_binary_is_found_under_runtimes_for_a_portable_build()
    {
        var native = Path.Combine(_dir, "runtimes", "linux-x64", "native");
        Directory.CreateDirectory(native);
        var binary = Path.Combine(native, KataBinary.FileName);
        File.WriteAllText(binary, "");

        KataBinary.FindBundled(_dir, "linux-x64").Should().Be(binary);
        KataBinary.FindBundled(_dir, "win-x64").Should().BeNull();

        if (!OperatingSystem.IsWindows())
        {
            File.GetUnixFileMode(binary).Should().HaveFlag(UnixFileMode.UserExecute);
        }
    }

    [Fact]
    public void Bundled_binary_beside_the_app_wins_for_a_runtime_specific_build()
    {
        var beside = Path.Combine(_dir, KataBinary.FileName);
        File.WriteAllText(beside, "");
        var native = Path.Combine(_dir, "runtimes", "linux-x64", "native");
        Directory.CreateDirectory(native);
        File.WriteAllText(Path.Combine(native, KataBinary.FileName), "");

        KataBinary.FindBundled(_dir, "linux-x64").Should().Be(beside);
    }

    private static InProcessKataPreviewer Previewer(string binaryPath) => new(
        Options.Create(new KataOptions { BinaryPath = binaryPath }),
        NullLogger<InProcessKataPreviewer>.Instance);

    private KataRunSpec Spec() => new() { Task = "test", Workdir = _dir };

    private static string[] TempPreviewFiles() =>
        Directory.GetFiles(Path.GetTempPath(), "kata-preview-*.json");
}
