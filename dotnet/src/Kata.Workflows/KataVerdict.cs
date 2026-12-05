using Microsoft.Extensions.Logging;

namespace Kata.Workflows;

/// <summary>
/// Reads a completed run's structured verdict file into its <see cref="KataOutcome"/>: optional
/// <c>result.json</c> by default, required when a verdict file is named or required.
/// </summary>
internal static class KataVerdict
{
    public static void Apply(
        KataOutcome outcome,
        string workdir,
        string? verdictFileName,
        bool requireVerdict,
        ILogger logger,
        string runId)
    {
        var verdictRequired = requireVerdict || !string.IsNullOrWhiteSpace(verdictFileName);
        var verdictFile = string.IsNullOrWhiteSpace(verdictFileName)
            ? ResultJsonReader.DefaultFileName
            : verdictFileName;

        if (!verdictRequired)
        {
            // Opportunistic read: if the default result.json exists and is a valid JSON object,
            // attach it; if it does not exist, a completed run succeeds without one.
            if (!File.Exists(Path.Combine(workdir, verdictFile)))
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
                logger.LogWarning(
                    "Optional verdict file was present but unreadable for {RunId}: {Error}",
                    runId,
                    optionalError);
            }

            return;
        }

        var read = ResultJsonReader.Read(workdir, verdictFile, out var readError);
        if (read is null)
        {
            logger.LogError(
                "kata exited 0 but required verdict file '{VerdictFile}' was unreadable for {RunId}: {Error}",
                verdictFile,
                runId,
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
}
