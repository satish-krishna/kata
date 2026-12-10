using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Kata.Workflows;

/// <summary>
/// Runs <c>kata changes &lt;verb&gt; ...</c> with the configured or bundled binary and reads its JSON
/// answer.
/// </summary>
public sealed class InProcessKataChanges : IKataChanges
{
    private readonly IOptions<KataOptions> _options;
    private readonly ILogger<InProcessKataChanges> _logger;

    public InProcessKataChanges(IOptions<KataOptions> options, ILogger<InProcessKataChanges> logger)
    {
        _options = options;
        _logger = logger;
    }

    public Task<KataChangesResult> ReadyAsync(string? workdir = null, CancellationToken cancellationToken = default)
    {
        var args = new List<string> { "ready" };
        if (!string.IsNullOrWhiteSpace(workdir))
        {
            args.Add("--workdir");
            args.Add(workdir);
        }

        AddPlugin(args);
        return RunAsync(args, cancellationToken);
    }

    public Task<KataChangesResult> RepoAsync(string folder, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(folder);
        return RunAsync(["repo", folder], cancellationToken);
    }

    public Task<KataChangesResult> ShowAsync(string folder, string system, string change, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(folder);
        ArgumentException.ThrowIfNullOrWhiteSpace(system);
        ArgumentException.ThrowIfNullOrWhiteSpace(change);
        return RunAsync(["show", folder, system, change], cancellationToken);
    }

    public Task<KataChangesResult> ContextAsync(string folder, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(folder);
        return RunAsync(["context", folder], cancellationToken);
    }

    public Task<KataChangesResult> DiffAsync(string folder, string system, string change, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(folder);
        ArgumentException.ThrowIfNullOrWhiteSpace(system);
        ArgumentException.ThrowIfNullOrWhiteSpace(change);
        return RunAsync(["diff", folder, system, change], cancellationToken);
    }

    public Task<KataChangesResult> SetAsync(string folder, string system, string change, KataChangeEdit edit, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(folder);
        ArgumentException.ThrowIfNullOrWhiteSpace(system);
        ArgumentException.ThrowIfNullOrWhiteSpace(change);
        return RunAsync(["set", folder, system, change, EditWord(edit)], cancellationToken);
    }

    public Task<KataChangesResult> DeleteAsync(string folder, string system, string change, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(folder);
        ArgumentException.ThrowIfNullOrWhiteSpace(system);
        ArgumentException.ThrowIfNullOrWhiteSpace(change);
        return RunAsync(["delete", folder, system, change], cancellationToken);
    }

    public Task<KataChangesResult> RunSpecAsync(string folder, JsonObject request, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(folder);
        ArgumentNullException.ThrowIfNull(request);
        return RunAsync(["runspec", folder, request.ToJsonString()], cancellationToken);
    }

    public Task<KataChangesResult> CheckAsync(string folder, string system, string change, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(folder);
        ArgumentException.ThrowIfNullOrWhiteSpace(system);
        ArgumentException.ThrowIfNullOrWhiteSpace(change);
        var args = new List<string> { "check", folder, system, change };
        AddPlugin(args);
        return RunAsync(args, cancellationToken);
    }

    /// <summary>The word <c>kata changes set</c> takes for <paramref name="edit"/>.</summary>
    public static string EditWord(KataChangeEdit edit) => edit switch
    {
        KataChangeEdit.AcceptIntent => "accept-intent",
        KataChangeEdit.RejectIntent => "reject-intent",
        KataChangeEdit.AcceptSpec => "accept-spec",
        KataChangeEdit.RejectSpec => "reject-spec",
        KataChangeEdit.AcceptPlan => "accept-plan",
        KataChangeEdit.RejectPlan => "reject-plan",
        _ => throw new ArgumentOutOfRangeException(nameof(edit), edit, "Unknown change edit."),
    };

    private void AddPlugin(List<string> args)
    {
        var plugin = _options.Value.HoshinPluginPath;
        if (!string.IsNullOrWhiteSpace(plugin))
        {
            args.Add("--plugin");
            args.Add(plugin);
        }
    }

    private async Task<KataChangesResult> RunAsync(IReadOnlyList<string> args, CancellationToken cancellationToken)
    {
        var binaryPath = KataBinary.Resolve(_options.Value);
        if (binaryPath is null)
        {
            _logger.LogError("No kata binary configured or bundled; cannot run kata changes.");
            return Failed(null, KataBinary.NotFoundMessage);
        }

        using var process = new Process { StartInfo = BuildStartInfo(binaryPath, args) };
        try
        {
            if (!process.Start())
            {
                return Failed(null, $"Failed to start kata binary '{binaryPath}'.");
            }
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to start kata binary '{BinaryPath}' for kata changes.", binaryPath);
            return Failed(null, ex.Message);
        }

        try
        {
            process.StandardInput.Close();
        }
        catch (Exception ex) when (ex is IOException or InvalidOperationException)
        {
            // Child exited before stdin closed.
        }

        var stdoutTask = process.StandardOutput.ReadToEndAsync(cancellationToken);
        var stderrTask = process.StandardError.ReadToEndAsync(cancellationToken);
        await process.WaitForExitAsync(cancellationToken).ConfigureAwait(false);
        var stdout = await stdoutTask.ConfigureAwait(false);
        var stderr = await stderrTask.ConfigureAwait(false);

        if (process.ExitCode != 0)
        {
            return new KataChangesResult(false, null, process.ExitCode, ErrorLines(stderr));
        }

        try
        {
            if (JsonNode.Parse(stdout) is { } answer)
            {
                return new KataChangesResult(true, answer, 0, []);
            }
        }
        catch (JsonException)
        {
        }

        return new KataChangesResult(false, null, 0, ["kata changes did not print JSON."]);
    }

    /// <summary><c>kata changes &lt;args&gt;</c>, with the batch-file handling the other callers use.</summary>
    internal static ProcessStartInfo BuildStartInfo(string binaryPath, IReadOnlyList<string> args)
    {
        var isWindowsScript = binaryPath.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase)
            || binaryPath.EndsWith(".bat", StringComparison.OrdinalIgnoreCase);

        var psi = new ProcessStartInfo
        {
            FileName = isWindowsScript ? "cmd.exe" : binaryPath,
            UseShellExecute = false,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };

        if (isWindowsScript)
        {
            psi.ArgumentList.Add("/c");
            psi.ArgumentList.Add(binaryPath);
        }

        psi.ArgumentList.Add("changes");
        foreach (var arg in args)
        {
            psi.ArgumentList.Add(arg);
        }

        return psi;
    }

    private static KataChangesResult Failed(int? exitCode, string error) => new(false, null, exitCode, [error]);

    private static string[] ErrorLines(string stderr) =>
        string.IsNullOrWhiteSpace(stderr)
            ? ["kata changes failed."]
            : stderr.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}
