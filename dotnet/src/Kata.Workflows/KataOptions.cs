namespace Kata.Workflows;

/// <summary>
/// Bound from the top-level <c>"Kata"</c> configuration section. Read lazily by
/// <see cref="InProcessKataLauncher"/> and <see cref="InProcessKataValidator"/> at execution time
/// via <c>IOptions&lt;KataOptions&gt;</c> -- never eagerly at DI registration -- so a host boots
/// even when this section is absent.
/// </summary>
public sealed class KataOptions
{
    /// <summary>
    /// Path to the <c>kata</c> binary or script to spawn -- an absolute path, or a command
    /// resolvable on <c>PATH</c>. Empty by default, which uses the binary this package ships for
    /// the machine's platform (<see cref="KataBinary"/>). Set it to use another build. When it is
    /// empty and no bundled binary fits the platform, a run fails with a defined error (never a
    /// boot-time throw or a parked-workflow hang).
    /// </summary>
    public string BinaryPath { get; set; } = "";

    /// <summary>
    /// Optional base directory. When set and a run's <see cref="KataRunSpec.Workdir"/> is a
    /// relative path, the two are combined; unused when empty or when the spec's workdir is already
    /// rooted.
    /// </summary>
    public string Workdir { get; set; } = "";

    /// <summary>
    /// Optional explicit filename for the run-spec JSON written into the run's working directory.
    /// When empty (the default), <see cref="InProcessKataLauncher"/> generates a collision-free
    /// filename per run (<c>.kata-run-spec.&lt;sanitized-name&gt;.json</c>).
    /// </summary>
    public string? RunSpecFileName { get; set; }

    /// <summary>
    /// Optional folder of the hoshin plugin (2.0.0 or later) that <see cref="IKataChanges"/> checks
    /// run with. When empty (the default), <c>kata changes</c> finds the plugin the catalog finds for
    /// the repository, the way a run would be given it.
    /// </summary>
    public string HoshinPluginPath { get; set; } = "";
}
