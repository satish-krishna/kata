using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Kata.Workflows;

/// <summary>
/// One event from a running <c>kata run</c>, as the engine printed it on stdout
/// (<c>CONTRACTS.md</c> §2, <c>schema/kata-events.schema.json</c>). <see cref="RawJson"/> is the line
/// unchanged, so a host can relay it (for example to a browser over Server-Sent Events) without
/// parsing it; <see cref="Data"/> is the object with Kata's own <c>snake_case</c> field names. Typed views cover the events a host must
/// act on: <see cref="AsAskRequest"/> for the <c>ask_user</c> tool and
/// <see cref="AsPermissionRequest"/> for the <c>approve_tool</c> tool.
/// </summary>
/// <remarks>
/// An event type this version does not know still arrives, with its <see cref="Type"/> and
/// <see cref="Data"/>: new event types are a minor change under the contract.
/// </remarks>
public sealed class KataEvent
{
    private JsonObject? _data;

    /// <summary>An event from an already-parsed object.</summary>
    public KataEvent(string type, JsonObject data)
    {
        Type = type;
        _data = data;
        RawJson = data.ToJsonString();
    }

    private KataEvent(string type, string rawJson)
    {
        Type = type;
        RawJson = rawJson;
    }

    /// <summary>The event's <c>type</c> tag, for example <c>assistant.text</c>.</summary>
    public string Type { get; }

    /// <summary>
    /// The line exactly as the engine printed it. Relay this to forward an event without parsing it.
    /// </summary>
    public string RawJson { get; }

    /// <summary>
    /// The whole event object, <c>type</c> included. Parsed from <see cref="RawJson"/> on first
    /// access and kept, so an event nobody inspects is never parsed past its <c>type</c>.
    /// </summary>
    /// <exception cref="JsonException">The line is not well-formed JSON after its <c>type</c>.</exception>
    public JsonObject Data => _data ??= JsonNode.Parse(RawJson) as JsonObject
        ?? throw new JsonException("A Kata event line is not a JSON object.");

    /// <summary>True for <c>run.completed</c>, <c>run.error</c> and <c>run.cancelled</c>.</summary>
    public bool IsTerminal => Type is "run.completed" or "run.error" or "run.cancelled";

    /// <summary>
    /// Reads one stdout line's <c>type</c> without building the object: a forward scan of the
    /// top-level properties that stops at <c>type</c>, which Kata prints first. Returns
    /// <see langword="null"/> for a blank line, a line that is not a JSON object, or an object
    /// without a string <c>type</c>.
    /// </summary>
    public static KataEvent? TryParse(string? line)
    {
        if (string.IsNullOrWhiteSpace(line))
        {
            return null;
        }

        // Kata prints "type" first, so a short prefix nearly always holds it; the whole line is
        // encoded only when the prefix runs out before the type is found.
        if (line.Length > TypeScanPrefix)
        {
            Span<byte> prefix = stackalloc byte[TypeScanPrefix * 3];
            var written = Encoding.UTF8.GetBytes(line.AsSpan(0, TypeScanPrefix), prefix);
            switch (ScanType(prefix[..written], isFinalBlock: false, out var prefixType))
            {
                case ScanResult.Found:
                    return new KataEvent(prefixType!, line);
                case ScanResult.NotAnEvent:
                    return null;
            }
        }

        return ScanType(Encoding.UTF8.GetBytes(line), isFinalBlock: true, out var type) == ScanResult.Found
            ? new KataEvent(type!, line)
            : null;
    }

    private const int TypeScanPrefix = 256;

    private enum ScanResult
    {
        Found,
        NotAnEvent,
        NeedMore,
    }

    private static ScanResult ScanType(ReadOnlySpan<byte> utf8, bool isFinalBlock, out string? type)
    {
        type = null;
        try
        {
            var reader = new Utf8JsonReader(utf8, isFinalBlock, default);
            if (!reader.Read())
            {
                return isFinalBlock ? ScanResult.NotAnEvent : ScanResult.NeedMore;
            }

            if (reader.TokenType != JsonTokenType.StartObject)
            {
                return ScanResult.NotAnEvent;
            }

            while (true)
            {
                if (!reader.Read())
                {
                    return isFinalBlock ? ScanResult.NotAnEvent : ScanResult.NeedMore;
                }

                if (reader.TokenType != JsonTokenType.PropertyName)
                {
                    return ScanResult.NotAnEvent;
                }

                var isType = reader.ValueTextEquals("type"u8);
                if (!reader.Read())
                {
                    return isFinalBlock ? ScanResult.NotAnEvent : ScanResult.NeedMore;
                }

                if (isType)
                {
                    if (reader.TokenType != JsonTokenType.String)
                    {
                        return ScanResult.NotAnEvent;
                    }

                    type = reader.GetString();
                    return ScanResult.Found;
                }

                if (!reader.TrySkip())
                {
                    return isFinalBlock ? ScanResult.NotAnEvent : ScanResult.NeedMore;
                }
            }
        }
        catch (JsonException)
        {
            // A prefix can end mid-token; only the whole line can prove it is not JSON.
            return isFinalBlock ? ScanResult.NotAnEvent : ScanResult.NeedMore;
        }
    }

    /// <summary>
    /// The question batch when this is <c>ask.requested</c> (Kata's <c>ask_user</c> tool), else
    /// <see langword="null"/>. Answer it with <see cref="IKataRun.AnswerAsync"/>.
    /// </summary>
    public KataAskRequest? AsAskRequest()
    {
        if (Type != "ask.requested" || ReadString(Data, "id") is not { } id)
        {
            return null;
        }

        var questions = new List<KataQuestion>();
        if (Data["questions"] is JsonArray items)
        {
            foreach (var item in items)
            {
                if (item is not JsonObject q)
                {
                    continue;
                }

                var options = new List<KataQuestionOption>();
                if (q["options"] is JsonArray opts)
                {
                    foreach (var opt in opts)
                    {
                        if (opt is JsonObject o && ReadString(o, "label") is { } label)
                        {
                            options.Add(new KataQuestionOption(label, ReadString(o, "description")));
                        }
                    }
                }

                questions.Add(new KataQuestion(
                    Kind: ReadString(q, "kind") ?? "",
                    Header: ReadString(q, "header") ?? "",
                    Question: ReadString(q, "question") ?? "",
                    Options: options,
                    MultiSelect: ReadBool(q, "multi_select"),
                    Optional: ReadBool(q, "optional"),
                    Placeholder: ReadString(q, "placeholder")));
            }
        }

        return new KataAskRequest(id, questions);
    }

    /// <summary>
    /// The paused tool call when this is <c>permission.requested</c> (Kata's <c>approve_tool</c>
    /// tool), else <see langword="null"/>. Settle it with <see cref="IKataRun.DecideAsync"/>.
    /// </summary>
    public KataPermissionRequest? AsPermissionRequest()
    {
        if (Type != "permission.requested" || ReadString(Data, "id") is not { } id)
        {
            return null;
        }

        return new KataPermissionRequest(
            id,
            ReadString(Data, "tool") ?? "",
            ReadString(Data, "input_summary") ?? "");
    }

    /// <summary>The line as the engine printed it.</summary>
    public override string ToString() => RawJson;

    private static string? ReadString(JsonObject obj, string name) =>
        obj[name] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    private static bool ReadBool(JsonObject obj, string name) =>
        obj[name] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
}

/// <summary>An <c>ask.requested</c> batch: the run is paused until it is answered.</summary>
public sealed record KataAskRequest(string Id, IReadOnlyList<KataQuestion> Questions);

/// <summary>
/// One question of an <c>ask.requested</c> batch. <see cref="Kind"/> is <c>confirm</c>,
/// <c>select</c> or <c>text</c>.
/// </summary>
public sealed record KataQuestion(
    string Kind,
    string Header,
    string Question,
    IReadOnlyList<KataQuestionOption> Options,
    bool MultiSelect,
    bool Optional,
    string? Placeholder);

/// <summary>One choice of a <c>select</c> or <c>confirm</c> question.</summary>
public sealed record KataQuestionOption(string Label, string? Description);

/// <summary>A <c>permission.requested</c> check: the tool call is paused until it is decided.</summary>
public sealed record KataPermissionRequest(string Id, string Tool, string InputSummary);
