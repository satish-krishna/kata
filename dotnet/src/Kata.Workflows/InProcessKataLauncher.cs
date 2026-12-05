using System.Diagnostics;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using WorkflowCore.Interface;

namespace Kata.Workflows;

/// <summary>
/// The Shokunin adapter over <see cref="IKataRunner"/>: starts a headless run on a background task
/// (so <see cref="KataLaunchStep"/> never blocks a workflow thread on a minutes-long agent run),
/// drains its events, and publishes the resulting <see cref="KataOutcome"/> on <c>kata.done</c>.
/// The runner closes stdin at start for headless safety (Kata v3.0.0+ <c>ask_user</c> contract),
/// maps the exit code via <see cref="KataExitCodeMapper"/> and reads the optional or required
/// structured verdict JSON file.
/// </summary>
/// <remarks>
/// <para>
/// <b>Boot safety:</b> <see cref="KataOptions"/> is read lazily when a run starts via
/// <c>IOptions&lt;KataOptions&gt;.Value</c> -- never in the constructor -- so a host boots cleanly
/// even when the <c>"Kata"</c> configuration section is absent.
/// </para>
/// <para>
/// <b>Never-hang contract:</b> every code path through a launch ends in exactly one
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
    private readonly IKataRunner _runner;
    private readonly ILogger<InProcessKataLauncher> _logger;

    /// <param name="host">The workflow host <c>kata.done</c> is published to.</param>
    /// <param name="options">Kata settings, read when a run starts.</param>
    /// <param name="logger">Logger.</param>
    /// <param name="runner">
    /// The runner that starts the process; DI supplies the registered <see cref="IKataRunner"/>.
    /// When <see langword="null"/>, a <see cref="ProcessKataRunner"/> over <paramref name="options"/>.
    /// </param>
    public InProcessKataLauncher(
        IWorkflowHost host,
        IOptions<KataOptions> options,
        ILogger<InProcessKataLauncher> logger,
        IKataRunner? runner = null)
    {
        _host = host;
        _logger = logger;
        _runner = runner ?? new ProcessKataRunner(options, NullLogger<ProcessKataRunner>.Instance);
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
        KataOutcome outcome;

        try
        {
            // Headless (Kata v3.0.0+ contract): stdin is closed at start, so an unanswerable
            // ask.requested or permission.requested exits 123 instead of hanging.
            var runRequest = new KataRunRequest(request.Spec, correlationKey)
            {
                Interactive = false,
                FullPayloads = request.FullPayloads,
                VerdictFile = request.VerdictFile,
                RequireVerdict = request.RequireVerdict,
            };

            await using var run = await _runner.StartAsync(runRequest).ConfigureAwait(false);

            // Drain the stream so the bounded event buffer never holds the engine up.
            await foreach (var _ in run.ReadEventsAsync().ConfigureAwait(false))
            {
            }

            outcome = await run.Completion.ConfigureAwait(false);
        }
        catch (KataRunStartException ex)
        {
            _logger.LogError(
                "Kata run for {CorrelationKey} did not start: {Error}; publishing an error outcome.",
                correlationKey,
                ex.Message);
            outcome = new KataOutcome
            {
                Exit = KataExitStatus.Error,
                IsError = true,
                ErrorMessage = ex.Message,
            };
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
