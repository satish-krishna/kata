using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Kata.Workflows;

/// <summary>
/// Builds and writes the <c>schema = 1</c> JSON run-spec file required by Kata's frozen CLI
/// contract (<c>kata run &lt;run-spec-file&gt;</c> and <c>kata validate &lt;run-spec-file&gt;</c>),
/// translating <see cref="KataRunSpec"/>'s .NET <c>camelCase</c> workflow DTO shape into the exact
/// <c>snake_case</c> schema defined in <c>schema/kata-runspec.schema.json</c>.
/// </summary>
public static partial class KataRunSpecWriter
{
    private static readonly JsonSerializerOptions IndentedOptions = new() { WriteIndented = true };

    [GeneratedRegex("[^A-Za-z0-9_-]")]
    private static partial Regex NonSlugCharsRegex();

    public static JsonObject BuildRunSpec(KataRunSpec spec, string workdir, string correlationKey)
    {
        ArgumentNullException.ThrowIfNull(spec);

        var name = string.IsNullOrWhiteSpace(spec.Name)
            ? SanitizeName(correlationKey)
            : spec.Name;

        var obj = new JsonObject
        {
            ["schema"] = 1,
            ["name"] = name,
            ["task"] = spec.Task,
            ["workdir"] = workdir,
            ["skills"] = ToStringArray(spec.Skills),
        };

        if (spec.Description is not null)
        {
            obj["description"] = spec.Description;
        }

        if (spec.Context is not null)
        {
            obj["context"] = spec.Context;
        }

        if (spec.Identity is not null)
        {
            var identity = new JsonObject
            {
                ["mode"] = FormatIdentityMode(spec.Identity.Mode),
            };
            if (spec.Identity.SystemPrompt is not null)
            {
                identity["system_prompt"] = spec.Identity.SystemPrompt;
            }

            obj["identity"] = identity;
        }

        if (spec.Plugins is { Count: > 0 })
        {
            var plugins = new JsonObject();
            foreach (var (pluginName, config) in spec.Plugins.OrderBy(kv => kv.Key, StringComparer.Ordinal))
            {
                var pluginObj = new JsonObject();
                if (config.Mcp.HasValue)
                {
                    pluginObj["mcp"] = config.Mcp.Value;
                }

                if (config.Env is { Length: > 0 })
                {
                    pluginObj["env"] = ToStringArray(config.Env);
                }

                plugins[pluginName] = pluginObj;
            }

            obj["plugins"] = plugins;
        }

        if (spec.Model is not null && spec.Model.Id is not null)
        {
            obj["model"] = new JsonObject
            {
                ["id"] = spec.Model.Id,
            };
        }

        if (spec.Leash is not null)
        {
            var leash = new JsonObject();
            if (spec.Leash.MaxTurns.HasValue)
            {
                leash["max_turns"] = spec.Leash.MaxTurns.Value;
            }

            if (spec.Leash.TimeoutSecs.HasValue)
            {
                leash["timeout_secs"] = spec.Leash.TimeoutSecs.Value;
            }

            if (spec.Leash.MaxBudgetUsd.HasValue)
            {
                leash["max_budget_usd"] = spec.Leash.MaxBudgetUsd.Value;
            }

            if (spec.Leash.Isolation.HasValue)
            {
                leash["isolation"] = FormatIsolation(spec.Leash.Isolation.Value);
            }

            if (leash.Count > 0)
            {
                obj["leash"] = leash;
            }
        }

        if (spec.Auth is not null)
        {
            var auth = new JsonObject
            {
                ["bare"] = spec.Auth.Bare,
            };
            if (spec.Auth.TokenEnv is not null)
            {
                auth["token_env"] = spec.Auth.TokenEnv;
            }

            obj["auth"] = auth;
        }

        if (spec.Interactive is not null)
        {
            var interactive = new JsonObject
            {
                ["enabled"] = spec.Interactive.Enabled,
            };
            if (spec.Interactive.AnswerTimeoutSecs.HasValue)
            {
                interactive["answer_timeout_secs"] = spec.Interactive.AnswerTimeoutSecs.Value;
            }

            obj["interactive"] = interactive;
        }

        if (spec.Permissions is not null)
        {
            var permissions = new JsonObject
            {
                ["mode"] = FormatPermissionMode(spec.Permissions.Mode),
            };
            if (spec.Permissions.Unmatched.HasValue)
            {
                permissions["unmatched"] = FormatUnmatchedPolicy(spec.Permissions.Unmatched.Value);
            }

            if (spec.Permissions.Allow is { Length: > 0 })
            {
                permissions["allow"] = ToStringArray(spec.Permissions.Allow);
            }

            if (spec.Permissions.Deny is { Length: > 0 })
            {
                permissions["deny"] = ToStringArray(spec.Permissions.Deny);
            }

            if (spec.Permissions.Ask is { Length: > 0 })
            {
                permissions["ask"] = ToStringArray(spec.Permissions.Ask);
            }

            obj["permissions"] = permissions;
        }

        if (spec.Given is not null)
        {
            var given = new JsonObject
            {
                ["hooks"] = ToStringArray(spec.Given.Hooks),
                ["skills"] = ToStringArray(spec.Given.Skills),
                ["plugins"] = ToStringArray(spec.Given.Plugins),
                ["instructions"] = ToStringArray(spec.Given.Instructions),
                ["tool_servers"] = ToStringArray(spec.Given.ToolServers),
            };
            if (spec.Given.Build.HasValue)
            {
                given["build"] = spec.Given.Build.Value;
            }

            if (spec.Given.RequiredPlugins is { Length: > 0 })
            {
                given["required_plugins"] = ToStringArray(spec.Given.RequiredPlugins);
            }

            obj["given"] = given;
        }

        if (spec.Env is { Count: > 0 })
        {
            var env = new JsonObject();
            foreach (var (key, value) in spec.Env.OrderBy(kv => kv.Key, StringComparer.Ordinal))
            {
                env[key] = value;
            }

            obj["env"] = env;
        }

        if (spec.EnvRemove is { Length: > 0 })
        {
            obj["env_remove"] = ToStringArray(spec.EnvRemove);
        }

        return obj;
    }

    public static string SanitizeName(string? correlationKey)
    {
        var sanitized = NonSlugCharsRegex().Replace(correlationKey ?? "", "-");
        return string.IsNullOrEmpty(sanitized) ? "kata-run" : sanitized;
    }

    public static string DefaultFileNameFor(string? correlationKey) =>
        $".kata-run-spec.{SanitizeName(correlationKey)}.json";

    public static string Write(KataRunSpec spec, string workdir, string correlationKey, string filePath)
    {
        var runSpec = BuildRunSpec(spec, workdir, correlationKey);
        File.WriteAllText(filePath, runSpec.ToJsonString(IndentedOptions));
        return filePath;
    }

    /// <summary>
    /// Removes a run-spec file once nothing reads it any more. Best effort: a file that is gone,
    /// locked or not ours to delete is left alone.
    /// </summary>
    public static void TryDelete(string? filePath)
    {
        if (string.IsNullOrEmpty(filePath))
        {
            return;
        }

        try
        {
            File.Delete(filePath);
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
    }

    private static JsonArray ToStringArray(string[]? values)
    {
        if (values is null || values.Length == 0)
        {
            return new JsonArray();
        }

        return new JsonArray(values.Select(v => (JsonNode?)JsonValue.Create(v)).ToArray());
    }

    private static string FormatIdentityMode(KataIdentityMode mode) => mode switch
    {
        KataIdentityMode.Append => "append",
        KataIdentityMode.Replace => "replace",
        _ => throw new ArgumentOutOfRangeException(nameof(mode), mode, null),
    };

    private static string FormatIsolation(KataIsolation isolation) => isolation switch
    {
        KataIsolation.None => "none",
        KataIsolation.Worktree => "worktree",
        _ => throw new ArgumentOutOfRangeException(nameof(isolation), isolation, null),
    };

    private static string FormatPermissionMode(KataPermissionMode mode) => mode switch
    {
        KataPermissionMode.Bypass => "bypass",
        KataPermissionMode.Prompt => "prompt",
        KataPermissionMode.Auto => "auto",
        _ => throw new ArgumentOutOfRangeException(nameof(mode), mode, null),
    };

    private static string FormatUnmatchedPolicy(KataUnmatchedPolicy policy) => policy switch
    {
        KataUnmatchedPolicy.Ask => "ask",
        KataUnmatchedPolicy.Deny => "deny",
        KataUnmatchedPolicy.Allow => "allow",
        _ => throw new ArgumentOutOfRangeException(nameof(policy), policy, null),
    };
}
