using System.Text.Json;
using System.Text.Json.Nodes;

namespace Kata.Workflows;

/// <summary>
/// One event from a running <c>kata run</c>, as the engine printed it on stdout
/// (<c>CONTRACTS.md</c> §2, <c>schema/kata-events.schema.json</c>). <see cref="Data"/> is the whole
/// event object with Kata's own <c>snake_case</c> field names, so a host can relay it unchanged
/// (for example to a browser over Server-Sent Events). Typed views cover the events a host must
/// act on: <see cref="AsAskRequest"/> for the <c>ask_user</c> tool and
/// <see cref="AsPermissionRequest"/> for the <c>approve_tool</c> tool.
/// </summary>
/// <remarks>
/// An event type this version does not know still arrives, with its <see cref="Type"/> and
/// <see cref="Data"/>: new event types are a minor change under the contract.
/// </remarks>
public sealed class KataEvent
{
    public KataEvent(string type, JsonObject data)
    {
        Type = type;
        Data = data;
    }

    /// <summary>The event's <c>type</c> tag, for example <c>assistant.text</c>.</summary>
    public string Type { get; }

    /// <summary>The whole event object, <c>type</c> included.</summary>
    public JsonObject Data { get; }

    /// <summary>True for <c>run.completed</c>, <c>run.error</c> and <c>run.cancelled</c>.</summary>
    public bool IsTerminal => Type is "run.completed" or "run.error" or "run.cancelled";

    /// <summary>
    /// Parses one stdout line. Returns <see langword="null"/> for a blank line, a line that is not
    /// a JSON object, or an object without a string <c>type</c>.
    /// </summary>
    public static KataEvent? TryParse(string? line)
    {
        if (string.IsNullOrWhiteSpace(line))
        {
            return null;
        }

        try
        {
            if (JsonNode.Parse(line) is JsonObject obj
                && obj["type"] is JsonValue typeValue
                && typeValue.TryGetValue<string>(out var type))
            {
                return new KataEvent(type, obj);
            }
        }
        catch (JsonException)
        {
            // Not an event line.
        }

        return null;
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

    /// <summary>The raw JSON line, re-serialized.</summary>
    public override string ToString() => Data.ToJsonString();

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
