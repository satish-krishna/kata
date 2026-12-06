using System.Diagnostics;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Kata.Workflows;

/// <summary>
/// Runs <c>kata validate &lt;spec-file&gt;</c> against a temporary <c>schema = 1</c> JSON spec
/// file and cleans up the temporary file on every path. Maps exit codes per <c>CONTRACTS.md</c> §3:
/// 0 -> <see cref="KataValidationStatus.Valid"/>, 1 -> <see cref="KataValidationStatus.Invalid"/>,
/// 2 or any launch error -> <see cref="KataValidationStatus.Error"/>.
/// </summary>
public sealed class InProcessKataValidator : IKataValidator
{
    private readonly IOptions<KataOptions> _options;
    private readonly ILogger<InProcessKataValidator> _logger;

    public InProcessKataValidator(
        IOptions<KataOptions> options,
        ILogger<InProcessKataValidator> logger)
    {
        _options = options;
        _logger = logger;
    }

    public async Task<KataValidationResult> ValidateAsync(
        KataRunSpec spec,
        string? correlationKey = null,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(spec);

        var options = _options.Value;
        var binaryPath = KataBinary.Resolve(options);
        if (binaryPath is null)
        {
            _logger.LogError("No kata binary configured or bundled; cannot run kata validate.");
            return new KataValidationResult(
                Valid: false,
                Status: KataValidationStatus.Error,
                ExitCode: null,
                Errors: [KataBinary.NotFoundMessage]);
        }

        var workdir = InProcessKataLauncher.ResolveWorkdir(options, spec);
        var tempSpecPath = Path.Combine(
            Path.GetTempPath(),
            $"kata-validate-{Guid.NewGuid():N}.json");

        try
        {
            KataRunSpecWriter.Write(spec, workdir, correlationKey ?? "validate", tempSpecPath);

            var psi = BuildStartInfo(binaryPath, tempSpecPath);
            using var process = new Process { StartInfo = psi };

            try
            {
                if (!process.Start())
                {
                    return new KataValidationResult(
                        Valid: false,
                        Status: KataValidationStatus.Error,
                        ExitCode: null,
                        Errors: [$"Failed to start kata binary '{binaryPath}'."]);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to start kata binary '{BinaryPath}' for validation.", binaryPath);
                return new KataValidationResult(
                    Valid: false,
                    Status: KataValidationStatus.Error,
                    ExitCode: null,
                    Errors: [ex.Message]);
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
            _ = await stdoutTask.ConfigureAwait(false);
            var stderr = await stderrTask.ConfigureAwait(false);

            var exitCode = process.ExitCode;
            var status = exitCode switch
            {
                0 => KataValidationStatus.Valid,
                1 => KataValidationStatus.Invalid,
                _ => KataValidationStatus.Error,
            };

            var errors = status == KataValidationStatus.Valid
                ? []
                : ParseErrors(stderr);

            return new KataValidationResult(
                Valid: status == KataValidationStatus.Valid,
                Status: status,
                ExitCode: exitCode,
                Errors: errors);
        }
        finally
        {
            TryDeleteTempFile(tempSpecPath);
        }
    }

    public static ProcessStartInfo BuildStartInfo(string binaryPath, string runSpecPath) =>
        BuildStartInfo(binaryPath, "validate", runSpecPath);

    /// <summary><c>kata &lt;verb&gt; &lt;run-spec-file&gt;</c>, with the same batch-file handling.</summary>
    internal static ProcessStartInfo BuildStartInfo(string binaryPath, string verb, string runSpecPath)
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

        psi.ArgumentList.Add(verb);
        psi.ArgumentList.Add(runSpecPath);

        return psi;
    }

    private static string[] ParseErrors(string stderr)
    {
        if (string.IsNullOrWhiteSpace(stderr))
        {
            return [];
        }

        return stderr
            .Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    }

    private static void TryDeleteTempFile(string path)
    {
        try
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
        catch (IOException)
        {
            // Best-effort cleanup of temp file.
        }
        catch (UnauthorizedAccessException)
        {
            // Best-effort cleanup of temp file.
        }
    }
}
