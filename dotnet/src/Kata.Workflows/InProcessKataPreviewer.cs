using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Kata.Workflows;

/// <summary>
/// Runs <c>kata preview &lt;spec-file&gt;</c> against a temporary <c>schema = 1</c> JSON spec file
/// and removes the file on every path.
/// </summary>
public sealed class InProcessKataPreviewer : IKataPreviewer
{
    private readonly IOptions<KataOptions> _options;
    private readonly ILogger<InProcessKataPreviewer> _logger;

    public InProcessKataPreviewer(IOptions<KataOptions> options, ILogger<InProcessKataPreviewer> logger)
    {
        _options = options;
        _logger = logger;
    }

    public async Task<KataPreviewResult> PreviewAsync(KataRunSpec spec, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(spec);

        var options = _options.Value;
        var binaryPath = KataBinary.Resolve(options);
        if (binaryPath is null)
        {
            _logger.LogError("No kata binary configured or bundled; cannot run kata preview.");
            return Failed(null, KataBinary.NotFoundMessage);
        }

        var workdir = InProcessKataLauncher.ResolveWorkdir(options, spec);
        var tempSpecPath = Path.Combine(Path.GetTempPath(), $"kata-preview-{Guid.NewGuid():N}.json");

        try
        {
            KataRunSpecWriter.Write(spec, workdir, "preview", tempSpecPath);

            using var process = new Process
            {
                StartInfo = InProcessKataValidator.BuildStartInfo(binaryPath, "preview", tempSpecPath),
            };

            try
            {
                if (!process.Start())
                {
                    return Failed(null, $"Failed to start kata binary '{binaryPath}'.");
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to start kata binary '{BinaryPath}' for a preview.", binaryPath);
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
                return new KataPreviewResult(false, null, process.ExitCode, ErrorLines(stderr));
            }

            try
            {
                if (JsonNode.Parse(stdout) is JsonObject preview)
                {
                    return new KataPreviewResult(true, preview, 0, []);
                }
            }
            catch (JsonException)
            {
            }

            return new KataPreviewResult(false, null, 0, ["kata preview did not print a JSON object."]);
        }
        finally
        {
            KataRunSpecWriter.TryDelete(tempSpecPath);
        }
    }

    private static KataPreviewResult Failed(int? exitCode, string error) => new(false, null, exitCode, [error]);

    private static string[] ErrorLines(string stderr) =>
        string.IsNullOrWhiteSpace(stderr)
            ? ["kata preview failed."]
            : stderr.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}
