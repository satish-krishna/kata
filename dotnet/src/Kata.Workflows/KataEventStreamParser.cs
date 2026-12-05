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

        var fold = new KataEventFold();
        using var reader = new StringReader(stdout);
        string? line;
        while ((line = reader.ReadLine()) is not null)
        {
            fold.AddLine(line);
        }

        return fold.ToSummary();
    }

    /// <summary>
    /// Folds one event object into <paramref name="state"/>. Shared by <see cref="Parse"/> and the
    /// line-by-line <see cref="KataEventFold"/> a streaming run uses.
    /// </summary>
    internal static void Apply(JsonElement root, KataEventFold state)
    {
        if (root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("type", out var typeProp)
            || typeProp.ValueKind != JsonValueKind.String)
        {
            return;
        }

        switch (typeProp.GetString())
        {
            case "run.diff":
                state.Diff = ParseDiff(root);
                break;

            case "run.completed":
                state.TerminalType = "run.completed";
                state.TerminalExitCode = ReadInt(root, "exit_code");
                state.IsError = ReadBool(root, "is_error") ?? false;
                state.NumTurns = ReadInt(root, "num_turns");
                state.CostUsd = ReadDouble(root, "cost_usd");
                state.DurationMs = ReadLong(root, "duration_ms");
                state.Result = ReadString(root, "result");
                state.ErrorMessage = null;
                break;

            case "run.error":
                state.TerminalType = "run.error";
                state.TerminalExitCode = ReadInt(root, "exit_code");
                state.IsError = true;
                state.CostUsd = ReadDouble(root, "cost_usd");
                state.DurationMs = ReadLong(root, "duration_ms");
                state.ErrorMessage = ReadString(root, "message");
                break;

            case "run.cancelled":
                state.TerminalType = "run.cancelled";
                state.TerminalExitCode = ReadInt(root, "exit_code");
                state.IsError = true;
                state.CostUsd = ReadDouble(root, "cost_usd");
                state.DurationMs = ReadLong(root, "duration_ms");
                break;
        }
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

/// <summary>
/// Accumulates a <see cref="KataEventSummary"/> one NDJSON line or event at a time, so a streaming
/// run never holds its whole stdout in memory. Tolerates blank and non-JSON lines.
/// </summary>
public sealed class KataEventFold
{
    internal string? TerminalType { get; set; }

    internal int? TerminalExitCode { get; set; }

    internal bool IsError { get; set; }

    internal int? NumTurns { get; set; }

    internal double? CostUsd { get; set; }

    internal long? DurationMs { get; set; }

    internal string? Result { get; set; }

    internal string? ErrorMessage { get; set; }

    internal KataDiffSummary? Diff { get; set; }

    /// <summary>Folds one stdout line; blank and non-JSON lines are ignored.</summary>
    public void AddLine(string? line)
    {
        if (string.IsNullOrWhiteSpace(line))
        {
            return;
        }

        try
        {
            using var doc = JsonDocument.Parse(line);
            KataEventStreamParser.Apply(doc.RootElement, this);
        }
        catch (JsonException)
        {
            // Never throw on unexpected output.
        }
    }

    /// <summary>Folds one already-parsed event object.</summary>
    public void Add(JsonElement root) => KataEventStreamParser.Apply(root, this);

    /// <summary>
    /// Folds one event. Only <c>run.diff</c> and the terminal events carry outcome fields, so every
    /// other event costs nothing here and its line is never parsed.
    /// </summary>
    public void Add(KataEvent ev)
    {
        ArgumentNullException.ThrowIfNull(ev);
        if (ev.Type is not ("run.diff" or "run.completed" or "run.error" or "run.cancelled"))
        {
            return;
        }

        AddLine(ev.RawJson);
    }

    /// <summary>The summary of every event folded so far.</summary>
    public KataEventSummary ToSummary() => new(
        TerminalType,
        TerminalExitCode,
        IsError,
        NumTurns,
        CostUsd,
        DurationMs,
        Result,
        ErrorMessage,
        Diff);
}
