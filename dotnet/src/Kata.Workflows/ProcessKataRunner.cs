using System.Diagnostics;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Kata.Workflows;

/// <summary>
/// <see cref="IKataRunner"/> over the <c>kata</c> binary: spawns <c>kata run &lt;spec&gt;</c>, streams
/// its stdout events as they arrive, and writes the frozen stdin control lines
/// (<c>answer</c>, <c>decide</c>, <c>say</c>, <c>cancel</c>; <c>CONTRACTS.md</c> §4).
/// </summary>
/// <remarks>
/// <see cref="KataOptions"/> is read when a run starts, never at construction, so a host boots
/// without the <c>"Kata"</c> section.
/// </remarks>
public sealed class ProcessKataRunner : IKataRunner
{
    private readonly IOptions<KataOptions> _options;
    private readonly ILogger<ProcessKataRunner> _logger;

    public ProcessKataRunner(IOptions<KataOptions> options, ILogger<ProcessKataRunner> logger)
    {
        _options = options;
        _logger = logger;
    }

    public Task<IKataRun> StartAsync(KataRunRequest request, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(request.Spec);
        cancellationToken.ThrowIfCancellationRequested();

        var options = _options.Value;
        var binaryPath = KataBinary.Resolve(options);
        if (binaryPath is null)
        {
            _logger.LogError("No kata binary configured or bundled; cannot start run {RunId}.", request.RunId);
            throw new KataRunStartException(KataBinary.NotFoundMessage);
        }

        var workdir = InProcessKataLauncher.ResolveWorkdir(options, request.Spec);
        var runSpecFileName = string.IsNullOrWhiteSpace(options.RunSpecFileName)
            ? KataRunSpecWriter.DefaultFileNameFor(request.RunId)
            : options.RunSpecFileName;
        var runSpecPath = KataRunSpecWriter.Write(
            request.Spec,
            workdir,
            request.RunId,
            Path.Combine(workdir, runSpecFileName));

        var psi = InProcessKataLauncher.BuildStartInfo(
            binaryPath,
            workdir,
            runSpecPath,
            request.FullPayloads);

        var process = new Process { StartInfo = psi };
        try
        {
            if (!process.Start())
            {
                throw new KataRunStartException($"Failed to start kata binary '{binaryPath}'.");
            }
        }
        catch (Exception ex)
        {
            process.Dispose();
            KataRunSpecWriter.TryDelete(runSpecPath);
            _logger.LogError(ex, "Failed to start kata binary '{BinaryPath}' for {RunId}.", binaryPath, request.RunId);
            throw ex as KataRunStartException ?? new KataRunStartException(ex.Message, ex);
        }

        var run = new ProcessKataRun(process, request, workdir, runSpecPath, _logger);
        run.Begin();
        return Task.FromResult<IKataRun>(run);
    }
}

/// <summary>One running <c>kata run</c> child process.</summary>
internal sealed class ProcessKataRun : IKataRun
{

    private static readonly TimeSpan DefaultCancelGrace = TimeSpan.FromSeconds(10);

    private readonly Process _process;
    private readonly KataRunRequest _request;
    private readonly string _workdir;
    private readonly string _runSpecPath;
    private readonly ILogger _logger;
    private readonly Channel<KataEvent> _events;
    private readonly KataEventFold _fold = new();
    private readonly SemaphoreSlim _stdinLock = new(1, 1);
    private readonly CancellationTokenSource _stopDelivering = new();
    private readonly TaskCompletionSource<KataOutcome> _completion =
        new(TaskCreationOptions.RunContinuationsAsynchronously);

    private bool _stdinClosed;
    private int _readerTaken;
    private int _disposed;

    public ProcessKataRun(Process process, KataRunRequest request, string workdir, string runSpecPath, ILogger logger)
    {
        _process = process;
        _request = request;
        _workdir = workdir;
        _runSpecPath = runSpecPath;
        _logger = logger;
        _events = Channel.CreateBounded<KataEvent>(
            new BoundedChannelOptions(request.EventBufferSize)
            {
                FullMode = BoundedChannelFullMode.Wait,
                SingleReader = true,
                SingleWriter = true,
            });
    }

    public string RunId => _request.RunId;

    public Task<KataOutcome> Completion => _completion.Task;

    public void Begin()
    {
        if (!_request.Interactive)
        {
            // Headless: EOF on stdin makes an unanswerable ask.requested or permission.requested
            // end the run with 123 instead of waiting.
            CloseStdin();
        }

        _ = Task.Run(PumpAsync);
    }

    public IAsyncEnumerable<KataEvent> ReadEventsAsync(CancellationToken cancellationToken = default)
    {
        if (Interlocked.Exchange(ref _readerTaken, 1) == 1)
        {
            throw new InvalidOperationException("A run's events can be read once.");
        }

        return ReadAllAsync(cancellationToken);
    }

    public Task AnswerAsync(
        string askId,
        IReadOnlyList<IReadOnlyList<string>> answers,
        CancellationToken cancellationToken = default)
    {
        RequireToken(askId, nameof(askId));
        ArgumentNullException.ThrowIfNull(answers);
        return WriteControlLineAsync($"answer {askId} {JsonSerializer.Serialize(answers)}", cancellationToken);
    }

    public Task DecideAsync(
        string permissionId,
        bool allow,
        string? reason = null,
        CancellationToken cancellationToken = default)
    {
        RequireToken(permissionId, nameof(permissionId));
        var line = $"decide {permissionId} {(allow ? "allow" : "deny")}";
        var oneLineReason = reason?.ReplaceLineEndings(" ").Trim();
        if (!string.IsNullOrEmpty(oneLineReason))
        {
            line += " " + oneLineReason;
        }

        return WriteControlLineAsync(line, cancellationToken);
    }

    public Task SayAsync(string messageId, string text, CancellationToken cancellationToken = default)
    {
        RequireToken(messageId, nameof(messageId));
        ArgumentNullException.ThrowIfNull(text);

        // One JSON string keeps a message with line breaks on one control line.
        return WriteControlLineAsync($"say {messageId} {JsonSerializer.Serialize(text)}", cancellationToken);
    }

    public async Task CancelAsync(TimeSpan? grace = null)
    {
        if (HasExited())
        {
            await Completion.ConfigureAwait(false);
            return;
        }

        var sent = false;
        try
        {
            await WriteControlLineAsync("cancel", CancellationToken.None).ConfigureAwait(false);
            sent = true;
        }
        catch (InvalidOperationException)
        {
            // stdin is closed (headless run) or the process is gone: fall through to the kill.
        }

        if (sent)
        {
            using var timeout = new CancellationTokenSource(grace ?? DefaultCancelGrace);
            try
            {
                await _process.WaitForExitAsync(timeout.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                _logger.LogWarning("Kata run {RunId} did not exit after cancel; killing its process tree.", RunId);
            }
        }

        KillTree();
        await Completion.ConfigureAwait(false);
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) == 1)
        {
            return;
        }

        // Stop handing events to a reader that may be gone, so the pump keeps draining stdout.
        _stopDelivering.Cancel();

        if (!HasExited())
        {
            await CancelAsync(TimeSpan.FromSeconds(5)).ConfigureAwait(false);
        }

        await Completion.ConfigureAwait(false);
        _process.Dispose();
        _stdinLock.Dispose();
        _stopDelivering.Dispose();
    }

    private async IAsyncEnumerable<KataEvent> ReadAllAsync(
        [EnumeratorCancellation] CancellationToken cancellationToken)
    {
        await foreach (var ev in _events.Reader.ReadAllAsync(cancellationToken).ConfigureAwait(false))
        {
            yield return ev;
        }
    }

    private async Task PumpAsync()
    {
        KataOutcome outcome;
        try
        {
            var stderrTask = _process.StandardError.ReadToEndAsync();

            string? line;
            while ((line = await _process.StandardOutput.ReadLineAsync().ConfigureAwait(false)) is not null)
            {
                // One forward scan for the type; the line is parsed in full only for the
                // outcome-bearing events, or when a reader asks for Data.
                if (KataEvent.TryParse(line) is { } ev)
                {
                    _fold.Add(ev);
                    await DeliverAsync(ev).ConfigureAwait(false);
                }
            }

            var stderr = await stderrTask.ConfigureAwait(false);
            await _process.WaitForExitAsync().ConfigureAwait(false);
            CloseStdin();

            outcome = BuildOutcome(_process.ExitCode, stderr);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed while reading kata run {RunId}.", RunId);
            outcome = new KataOutcome
            {
                Exit = KataExitStatus.Error,
                IsError = true,
                ErrorMessage = ex.Message,
            };
        }

        // The engine read the spec at start; once it has exited nothing needs the file, and a host
        // that runs often must not fill the workdir with them.
        KataRunSpecWriter.TryDelete(_runSpecPath);

        _events.Writer.TryComplete();
        _completion.TrySetResult(outcome);
    }

    private async Task DeliverAsync(KataEvent ev)
    {
        if (_stopDelivering.IsCancellationRequested)
        {
            return;
        }

        try
        {
            await _events.Writer.WriteAsync(ev, _stopDelivering.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            // Disposed while the buffer was full: drop the rest and keep draining stdout.
        }
    }

    private KataOutcome BuildOutcome(int exitCode, string stderr)
    {
        var exitStatus = KataExitCodeMapper.Map(exitCode);
        var events = _fold.ToSummary();

        var outcome = new KataOutcome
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
            KataVerdict.Apply(outcome, _workdir, _request.VerdictFile, _request.RequireVerdict, _logger, RunId);
        }

        return outcome;
    }

    private async Task WriteControlLineAsync(string line, CancellationToken cancellationToken)
    {
        await _stdinLock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (_stdinClosed || HasExited())
            {
                throw new InvalidOperationException(
                    _request.Interactive
                        ? $"Kata run {RunId} has ended and takes no more control lines."
                        : $"Kata run {RunId} is not interactive: its stdin was closed at start.");
            }

            try
            {
                await _process.StandardInput.WriteAsync(line + "\n").ConfigureAwait(false);
                await _process.StandardInput.FlushAsync(cancellationToken).ConfigureAwait(false);
            }
            catch (IOException ex)
            {
                throw new InvalidOperationException($"Kata run {RunId} closed its stdin.", ex);
            }
        }
        finally
        {
            _stdinLock.Release();
        }
    }

    private void CloseStdin()
    {
        if (_stdinClosed)
        {
            return;
        }

        _stdinClosed = true;
        try
        {
            _process.StandardInput.Close();
        }
        catch (IOException)
        {
            // Child already exited.
        }
        catch (InvalidOperationException)
        {
            // StandardInput not available.
        }
    }

    private bool HasExited()
    {
        try
        {
            return _process.HasExited;
        }
        catch (InvalidOperationException)
        {
            return true;
        }
    }

    private void KillTree()
    {
        try
        {
            if (!_process.HasExited)
            {
                _process.Kill(entireProcessTree: true);
            }
        }
        catch (InvalidOperationException)
        {
            // Already gone.
        }
        catch (System.ComponentModel.Win32Exception ex)
        {
            _logger.LogWarning(ex, "Could not kill kata run {RunId}.", RunId);
        }
    }

    private static void RequireToken(string value, string paramName)
    {
        if (string.IsNullOrEmpty(value) || value.Any(char.IsWhiteSpace))
        {
            throw new ArgumentException("An id must be non-empty and contain no whitespace.", paramName);
        }
    }
}
