namespace Kata.Workflows;

/// <summary>How <see cref="KataIdentity.SystemPrompt"/> combines with Claude's default prompt.</summary>
public enum KataIdentityMode
{
    Append,
    Replace,
}

/// <summary>Isolation posture for a Kata run (<c>leash.isolation</c>).</summary>
public enum KataIsolation
{
    None,
    Worktree,
}

/// <summary>Permission posture for a Kata run (<c>permissions.mode</c>).</summary>
public enum KataPermissionMode
{
    Bypass,
    Prompt,
    Auto,
}

/// <summary>How unmatched tool calls are handled under <c>permissions.mode = "prompt"</c>.</summary>
public enum KataUnmatchedPolicy
{
    Ask,
    Deny,
    Allow,
}

/// <summary>System-prompt identity configuration (<c>identity</c> in <c>kata-runspec.schema.json</c>).</summary>
public sealed class KataIdentity
{
    public KataIdentityMode Mode { get; set; } = KataIdentityMode.Append;

    public string? SystemPrompt { get; set; }
}

/// <summary>Per-plugin configuration (<c>plugins.&lt;name&gt;</c> in <c>kata-runspec.schema.json</c>).</summary>
public sealed class KataPluginConfig
{
    public bool? Mcp { get; set; }

    public string[]? Env { get; set; }
}

/// <summary>Model selection (<c>model</c> in <c>kata-runspec.schema.json</c>).</summary>
public sealed class KataModel
{
    public string? Id { get; set; }
}

/// <summary>
/// Resource and isolation limits (<c>leash</c> in <c>kata-runspec.schema.json</c>).
/// All numeric limits are nullable: an unset <see cref="MaxTurns"/> is unbounded, an unset
/// <see cref="TimeoutSecs"/> uses Kata's 1800s default, and an unset <see cref="MaxBudgetUsd"/>
/// applies no spend cap.
/// </summary>
public sealed class KataLeash
{
    public int? MaxTurns { get; set; }

    public int? TimeoutSecs { get; set; }

    public double? MaxBudgetUsd { get; set; }

    public KataIsolation? Isolation { get; set; }
}

/// <summary>Auth and empty-room (<c>--bare</c>) settings (<c>auth</c> in <c>kata-runspec.schema.json</c>).</summary>
public sealed class KataAuth
{
    public bool Bare { get; set; } = true;

    public string? TokenEnv { get; set; }
}

/// <summary>Operator-wait settings (<c>interactive</c> in <c>kata-runspec.schema.json</c>).</summary>
public sealed class KataInteractive
{
    public bool Enabled { get; set; }

    public int? AnswerTimeoutSecs { get; set; }
}

/// <summary>Permission rules and posture (<c>permissions</c> in <c>kata-runspec.schema.json</c>).</summary>
public sealed class KataPermissions
{
    public KataPermissionMode Mode { get; set; } = KataPermissionMode.Bypass;

    public KataUnmatchedPolicy? Unmatched { get; set; }

    public string[]? Allow { get; set; }

    public string[]? Deny { get; set; }

    public string[]? Ask { get; set; }
}

/// <summary>Items switched off for a run (<c>given</c> in <c>kata-runspec.schema.json</c>).</summary>
public sealed class KataGiven
{
    public bool? Build { get; set; }

    public string[]? Hooks { get; set; }

    public string[]? Skills { get; set; }

    public string[]? Plugins { get; set; }

    public string[]? Instructions { get; set; }

    public string[]? ToolServers { get; set; }

    public string[]? RequiredPlugins { get; set; }
}

/// <summary>
/// Complete Kata <c>schema = 1</c> run-spec DTO mirroring <c>schema/kata-runspec.schema.json</c>.
/// Bound from workflow data via <c>ShokuninJsonOptions.Default</c> (global <c>camelCase</c> with
/// strict string-only enums, ADR-0035) and written to Kata's <c>snake_case</c> run-spec JSON file
/// by <see cref="KataRunSpecWriter"/>.
/// </summary>
public sealed class KataRunSpec
{
    /// <summary>Optional run name override. When omitted, defaults to a sanitized correlation key.</summary>
    public string? Name { get; set; }

    /// <summary>Optional human note describing the run (ignored by the Kata engine).</summary>
    public string? Description { get; set; }

    /// <summary>The prompt handed to the agent.</summary>
    public string Task { get; set; } = "";

    /// <summary>Optional extra context prepended to <see cref="Task"/>.</summary>
    public string? Context { get; set; }

    /// <summary>Directory the run executes in (absolute, or relative to <see cref="KataOptions.Workdir"/>).</summary>
    public string Workdir { get; set; } = "";

    /// <summary>System-prompt identity configuration.</summary>
    public KataIdentity? Identity { get; set; }

    /// <summary>Skills to vendor into the disposable kit.</summary>
    public string[] Skills { get; set; } = [];

    /// <summary>Plugins to vendor into the disposable kit, keyed by plugin name.</summary>
    public Dictionary<string, KataPluginConfig>? Plugins { get; set; }

    /// <summary>Model selection for the run.</summary>
    public KataModel? Model { get; set; }

    /// <summary>Resource limits and isolation settings.</summary>
    public KataLeash? Leash { get; set; }

    /// <summary>Auth and empty-room settings.</summary>
    public KataAuth? Auth { get; set; }

    /// <summary>Operator-wait settings.</summary>
    public KataInteractive? Interactive { get; set; }

    /// <summary>Permission mode and rule lists.</summary>
    public KataPermissions? Permissions { get; set; }

    /// <summary>Items switched off for this run.</summary>
    public KataGiven? Given { get; set; }

    /// <summary>Environment variables to set on the spawned child process.</summary>
    public Dictionary<string, string>? Env { get; set; }

    /// <summary>Environment variable names to unset on the spawned child process.</summary>
    public string[]? EnvRemove { get; set; }
}
