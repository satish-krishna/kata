using System.Text.Json;
using System.Text.Json.Nodes;

namespace Kata.Workflows;

/// <summary>
/// Reads a structured Kata verdict JSON file (default <c>&lt;workdir&gt;/result.json</c>) into a
/// <see cref="JsonObject"/>. A missing file, unreadable file, malformed JSON, or non-object JSON
/// root is a defined failure mode: returns <see langword="null"/> and populates
/// <paramref name="error"/> -- never throws.
/// </summary>
public static class ResultJsonReader
{
    public const string DefaultFileName = "result.json";

    public static JsonObject? Read(string workdir, out string? error) =>
        Read(workdir, DefaultFileName, out error);

    public static JsonObject? Read(string workdir, string? fileName, out string? error)
    {
        var targetName = string.IsNullOrWhiteSpace(fileName) ? DefaultFileName : fileName;

        if (string.IsNullOrWhiteSpace(workdir) && !Path.IsPathRooted(targetName))
        {
            error = "No workdir was provided to read verdict JSON from.";
            return null;
        }

        var path = Path.IsPathRooted(targetName)
            ? targetName
            : Path.Combine(workdir, targetName);

        if (!File.Exists(path))
        {
            error = $"Verdict file not found at '{path}'.";
            return null;
        }

        string text;
        try
        {
            text = File.ReadAllText(path);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            error = $"Verdict file at '{path}' could not be read: {ex.Message}";
            return null;
        }

        JsonNode? node;
        try
        {
            node = JsonNode.Parse(text);
        }
        catch (JsonException ex)
        {
            error = $"Verdict file at '{path}' is not valid JSON: {ex.Message}";
            return null;
        }

        if (node is not JsonObject obj)
        {
            var foundKind = node is null ? "Null" : node.GetValueKind().ToString();
            error = $"Verdict file at '{path}' must contain a JSON object at its root, found {foundKind}.";
            return null;
        }

        error = null;
        return obj;
    }
}
