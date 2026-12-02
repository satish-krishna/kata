using System.Diagnostics;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using WorkflowCore.Interface;

namespace Kata.Workflows;

/// <summary>
/// Spawns the <c>kata</c> binary as a child process on a background task (so
/// <see cref="KataLaunchStep"/> never blocks a workflow thread on a minutes-long agent run),
/// closes stdin immediately for headless safety (Kata v3.0.0+ <c>ask_user</c> contract), parses
/// stdout NDJSON <c>KataEvent</c> lines, maps the exit code via <see cref="KataExitCodeMapper"/>,
/// reads an optional or required structured verdict JSON file, and publishes the resulting
/// <see cref="KataOutcome"/> on <c>kata.done</c>.
/// </summary>
/// <remarks>
/// <para>
/// <b>Boot safety:</b> <see cref="KataOptions"/> is read lazily inside <see cref="RunAsync"/> via
/// <c>IOptions&lt;KataOptions&gt;.Value</c> -- never in the constructor -- so a host boots cleanly
/// even when the <c>"Kata"</c> configuration section is absent.
/// </para>
/// <para>
/// <b>Never-hang contract:</b> every code path through <see cref="RunAsync"/> ends in exactly one
/// <c>PublishEvent("kata.done", ...)</c> call, including missing <c>BinaryPath</c>, a process that
/// fails to start, a non-zero exit, and a missing/malformed required verdict file.
/// </para>
/// <para>
/// <b>Headless stdin contract (Kata v3.0.0+):</b> every Kata run wires <c>ask_user</c>, and an
/// unanswered question pauses until answered or stdin hits EOF (exit 123). Closing redirected
/// <c>StandardInput</c> immediately after starting the child ensures a headless workflow run
/// terminates promptly with <see cref="KataExitStatus.AnswerTimeout"/> instead of hanging.
/// </para>
/// </remarks>
public sealed class InProcessKataLauncher : IKataLauncher
{
    private readonly IWorkflowHost _host;
    private readonly IOptions<KataOptions> _options;
    private readonly ILogger<InProcessKataLauncher> _logger;

    public InProcessKataLauncher(
        IWorkflowHost host,
        IOptions<KataOptions> options,
        ILogger<InProcessKataLauncher> logger)
    {
        _host = host;
        _options = options;
        _logger = logger;
    }

    public void Launch(KataLaunchRequest request, string correlationKey)
    {
        ArgumentNullException.ThrowIfNull(request);

        // Fire-and-forget by design: KataLaunchStep must return promptly, not block for the
        // length of an agent run. RunAsync catches every exception so nothing escapes unobserved.
        _ = Task.Run(() => RunAsync(request, correlationKey));
    }

    private async Task RunAsync(KataLaunchRequest request, string correlationKey)
    {
        var outcome = new KataOutcome
        {
            Exit = KataExitStatus.Error,
            IsError = true,
        };

        try
        {
            var options = _options.Value;

            if (string.IsNullOrWhiteSpace(options.BinaryPath))
            {
                _logger.LogError(
                    "Kata:BinaryPath is not configured; publishing an error outcome for {CorrelationKey}.",
                    correlationKey);
                outcome.ErrorMessage = "Kata:BinaryPath is not configured.";
            }
            else
            {
                var workdir = ResolveWorkdir(options, request.Spec);
                var runSpecFileName = string.IsNullOrWhiteSpace(options.RunSpecFileName)
                    ? KataRunSpecWriter.DefaultFileNameFor(correlationKey)
                    : options.RunSpecFileName;
                var runSpecPath = KataRunSpecWriter.Write(
                    request.Spec,
                    workdir,
                    correlationKey,
                    Path.Combine(workdir, runSpecFileName));

                var psi = BuildStartInfo(options.BinaryPath, workdir, runSpecPath, request.FullPayloads);

                using var process = new Process { StartInfo = psi };
                var started = TryStart(process, options.BinaryPath, correlationKey, out var startError);

                if (!started)
                {
                    outcome.ErrorMessage = startError;
                }
                else
                {
                    // Close stdin immediately (Kata v3.0.0+ contract): delivers EOF so an
                    // unanswerable ask.requested or permission.requested exits 123 immediately
                    // instead of hanging indefinitely.
                    CloseStandardInputSafely(process);

                    // Drain redirected pipes concurrently with the exit wait to prevent OS pipe
                    // buffer deadlocks on chatty runs.
                    var stdoutTask = process.StandardOutput.ReadToEndAsync();
                    var stderrTask = process.StandardError.ReadToEndAsync();

                    await process.WaitForExitAsync().ConfigureAwait(false);
                    var stdout = await stdoutTask.ConfigureAwait(false);
                    var stderr = await stderrTask.ConfigureAwait(false);

                    var exitCode = process.ExitCode;
                    var exitStatus = KataExitCodeMapper.Map(exitCode);
                    var events = KataEventStreamParser.Parse(stdout);

                    outcome = new KataOutcome
                    {
                        Exit = exitStatus,
                        ExitCode = exitCode,
                        IsError = exitStatus != KataExitStatus.Completed || events.IsError,
                        Result = events.Result,
                        ErrorMessage = events.ErrorMessage,
                        NumTurns = events.NumTurns,
                        CostUsd = events.CostUsd,
                        DurationMs = events.DurationMs,
                        Diff = events.Diff,
                    };

                    if (exitStatus != KataExitStatus.Completed
                        && string.IsNullOrWhiteSpace(outcome.ErrorMessage)
                        && !string.IsNullOrWhiteSpace(stderr))
                    {
                        outcome.ErrorMessage = stderr.Trim();
                    }

                    if (exitStatus == KataExitStatus.Completed)
                    {
                        ApplyVerdict(outcome, workdir, request, correlationKey);
                    }
                }
            }
        }
        catch (Exception ex)
        {
            // Last-resort safety net on the fire-and-forget background task: never let an exception
            // strand the parked workflow forever.
            _logger.LogError(ex, "Unhandled failure launching kata for {CorrelationKey}.", correlationKey);
            outcome = new KataOutcome
            {
                Exit = KataExitStatus.Error,
                IsError = true,
                ErrorMessage = ex.Message,
            };
        }

        try
        {
            await _host.PublishEvent(
                KataStepTypes.DoneEventName,
                correlationKey,
                outcome.ToJsonObject()).ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to publish {EventName} for {CorrelationKey}.", KataStepTypes.DoneEventName, correlationKey);
        }
    }

    private void ApplyVerdict(
        KataOutcome outcome,
        string workdir,
        KataLaunchRequest request,
        string correlationKey)
    {
        var verdictRequired = request.RequireVerdict || !string.IsNullOrWhiteSpace(request.VerdictFile);
        var verdictFile = string.IsNullOrWhiteSpace(request.VerdictFile)
            ? ResultJsonReader.DefaultFileName
            : request.VerdictFile;

        if (!verdictRequired)
        {
            // Opportunistic read: if the default result.json exists and is a valid JSON object,
            // attach it; if it does not exist, a completed Kata v4 run succeeds without one.
            var defaultPath = Path.Combine(workdir, verdictFile);
            if (!File.Exists(defaultPath))
            {
                return;
            }

            var optionalVerdict = ResultJsonReader.Read(workdir, verdictFile, out var optionalError);
            if (optionalVerdict is not null)
            {
                outcome.Verdict = optionalVerdict;
            }
            else
            {
                _logger.LogWarning(
                    "Optional verdict file was present but unreadable for {CorrelationKey}: {Error}",
                    correlationKey,
                    optionalError);
            }

            return;
        }

        var read = ResultJsonReader.Read(workdir, verdictFile, out var readError);
        if (read is null)
        {
            _logger.LogError(
                "kata exited 0 but required verdict file '{VerdictFile}' was unreadable for {CorrelationKey}: {Error}",
                verdictFile,
                correlationKey,
                readError);
            outcome.Exit = KataExitStatus.Error;
            outcome.IsError = true;
            outcome.ErrorMessage = readError;
            outcome.Verdict = null;
        }
        else
        {
            outcome.Verdict = read;
        }
    }

    private bool TryStart(Process process, string binaryPath, string correlationKey, out string? error)
    {
        try
        {
            if (process.Start())
            {
                error = null;
                return true;
            }

            error = $"Failed to start kata binary '{binaryPath}'.";
            _logger.LogError("Failed to start kata binary '{BinaryPath}' for {CorrelationKey}.", binaryPath, correlationKey);
            return false;
        }
        catch (Exception ex)
        {
            error = ex.Message;
            _logger.LogError(ex, "Failed to start kata binary '{BinaryPath}' for {CorrelationKey}.", binaryPath, correlationKey);
            return false;
        }
    }

    private static void CloseStandardInputSafely(Process process)
    {
        try
        {
            process.StandardInput.Close();
        }
        catch (IOException)
        {
            // Child already exited before stdin closed.
        }
        catch (InvalidOperationException)
        {
            // StandardInput not available.
        }
    }

    internal static string ResolveWorkdir(KataOptions options, KataRunSpec spec)
    {
        if (string.IsNullOrWhiteSpace(options.Workdir)
            || string.IsNullOrWhiteSpace(spec.Workdir)
            || Path.IsPathRooted(spec.Workdir))
        {
            return spec.Workdir;
        }

        return Path.Combine(options.Workdir, spec.Workdir);
    }

    /// <summary>
    /// Builds the child-process start info against Kata's frozen CLI contract:
    /// <c>kata run &lt;run-spec-file&gt; [--full-payloads]</c>. Wraps <c>.cmd</c>/<c>.bat</c>
    /// fixtures through <c>cmd.exe /c</c> because Win32 <c>CreateProcess</c> cannot execute batch
    /// scripts directly with <c>UseShellExecute = false</c>. Redirects stdin so headless runs can
    /// close it immediately (EOF -> exit 123 on unanswerable prompts).
    /// </summary>
    public static ProcessStartInfo BuildStartInfo(
        string binaryPath,
        string workdir,
        string runSpecPath,
        bool fullPayloads = false)
    {
        var isWindowsScript = binaryPath.EndsWith(".cmd", StringComparison.OrdinalIgnoreCase)
            || binaryPath.EndsWith(".bat", StringComparison.OrdinalIgnoreCase);

        var psi = new ProcessStartInfo
        {
            FileName = isWindowsScript ? "cmd.exe" : binaryPath,
            WorkingDirectory = workdir,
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

        psi.ArgumentList.Add("run");
        psi.ArgumentList.Add(runSpecPath);

        if (fullPayloads)
        {
            psi.ArgumentList.Add("--full-payloads");
        }

        return psi;
    }
}
