using System.Text.Json;

namespace Kata.Workflows;

/// <summary>One changed file from a <c>run.diff</c> event.</summary>
public sealed class KataDiffFile
{
    public string Status { get; set; } = "";

    public string Path { get; set; } = "";
}

/// <summary>Per-extension changeset slice from a <c>run.diff</c> event.</summary>
public sealed class KataDiffTypeStat
{
    public string FileType { get; set; } = "";

    public int Files { get; set; }

    public int Insertions { get; set; }

    public int Deletions { get; set; }
}

/// <summary>Changeset summary emitted by Kata's <c>run.diff</c> event.</summary>
public sealed class KataDiffSummary
{
    public string? Worktree { get; set; }

    public string? Branch { get; set; }

    public KataDiffFile[] Files { get; set; } = [];

    public int Insertions { get; set; }

    public int Deletions { get; set; }

    public KataDiffTypeStat[] ByType { get; set; } = [];
}

/// <summary>
/// Summary extracted from a <c>kata run</c> NDJSON stdout stream (<c>protocolVersion = 1</c>,
/// <c>schema/kata-events.schema.json</c>).
/// </summary>
public sealed record KataEventSummary(
    string? TerminalEventType,
    int? TerminalExitCode,
    bool IsError,
    int? NumTurns,
    double? CostUsd,
    long? DurationMs,
    string? Result,
    string? ErrorMessage,
    KataDiffSummary? Diff)
{
    public static KataEventSummary Empty { get; } = new(null, null, false, null, null, null, null, null, null);
}

/// <summary>
/// Parses Kata's frozen stdout NDJSON event stream (<c>CONTRACTS.md</c> §2). Tolerates blank or
/// non-JSON lines without throwing so malformed or partial output never crashes a background
/// launcher task.
/// </summary>
public static class KataEventStreamParser
{
    public static KataEventSummary Parse(string? stdout)
    {
        if (string.IsNullOrWhiteSpace(stdout))
        {
            return KataEventSummary.Empty;
        }

        string? terminalType = null;
        int? terminalExitCode = null;
        var isError = false;
        int? numTurns = null;
        double? costUsd = null;
        long? durationMs = null;
        string? result = null;
        string? errorMessage = null;
        KataDiffSummary? diff = null;

        using var reader = new StringReader(stdout);
        string? line;
        while ((line = reader.ReadLine()) is not null)
        {
            if (string.IsNullOrWhiteSpace(line))
            {
                continue;
            }

            try
            {
                using var doc = JsonDocument.Parse(line);
                if (doc.RootElement.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                var root = doc.RootElement;
                if (!root.TryGetProperty("type", out var typeProp) || typeProp.ValueKind != JsonValueKind.String)
                {
                    continue;
                }

                switch (typeProp.GetString())
                {
                    case "run.diff":
                        diff = ParseDiff(root);
                        break;

                    case "run.completed":
                        terminalType = "run.completed";
                        terminalExitCode = ReadInt(root, "exit_code");
                        isError = ReadBool(root, "is_error") ?? false;
                        numTurns = ReadInt(root, "num_turns");
                        costUsd = ReadDouble(root, "cost_usd");
                        durationMs = ReadLong(root, "duration_ms");
                        result = ReadString(root, "result");
                        errorMessage = null;
                        break;

                    case "run.error":
                        terminalType = "run.error";
                        terminalExitCode = ReadInt(root, "exit_code");
                        isError = true;
                        costUsd = ReadDouble(root, "cost_usd");
                        durationMs = ReadLong(root, "duration_ms");
                        errorMessage = ReadString(root, "message");
                        break;

                    case "run.cancelled":
                        terminalType = "run.cancelled";
                        terminalExitCode = ReadInt(root, "exit_code");
                        isError = true;
                        costUsd = ReadDouble(root, "cost_usd");
                        durationMs = ReadLong(root, "duration_ms");
                        break;
                }
            }
            catch (JsonException)
            {
                // Ignore non-JSON lines defensively: the parser must never throw on unexpected output.
            }
        }

        return new KataEventSummary(
            terminalType,
            terminalExitCode,
            isError,
            numTurns,
            costUsd,
            durationMs,
            result,
            errorMessage,
            diff);
    }

    private static KataDiffSummary ParseDiff(JsonElement root)
    {
        var files = new List<KataDiffFile>();
        if (root.TryGetProperty("files", out var filesEl) && filesEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in filesEl.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                files.Add(new KataDiffFile
                {
                    Status = ReadString(item, "status") ?? "",
                    Path = ReadString(item, "path") ?? "",
                });
            }
        }

        var byType = new List<KataDiffTypeStat>();
        if (root.TryGetProperty("by_type", out var byTypeEl) && byTypeEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in byTypeEl.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                byType.Add(new KataDiffTypeStat
                {
                    FileType = ReadString(item, "file_type") ?? "",
                    Files = ReadInt(item, "files") ?? 0,
                    Insertions = ReadInt(item, "insertions") ?? 0,
                    Deletions = ReadInt(item, "deletions") ?? 0,
                });
            }
        }

        return new KataDiffSummary
        {
            Worktree = ReadString(root, "worktree"),
            Branch = ReadString(root, "branch"),
            Files = files.ToArray(),
            Insertions = ReadInt(root, "insertions") ?? 0,
            Deletions = ReadInt(root, "deletions") ?? 0,
            ByType = byType.ToArray(),
        };
    }

    private static string? ReadString(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.String
            ? prop.GetString()
            : null;

    private static bool? ReadBool(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var prop) && prop.ValueKind is JsonValueKind.True or JsonValueKind.False
            ? prop.GetBoolean()
            : null;

    private static int? ReadInt(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.Number && prop.TryGetInt32(out var value)
            ? value
            : null;

    private static long? ReadLong(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.Number && prop.TryGetInt64(out var value)
            ? value
            : null;

    private static double? ReadDouble(JsonElement obj, string name) =>
        obj.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.Number && prop.TryGetDouble(out var value)
            ? value
            : null;
}
