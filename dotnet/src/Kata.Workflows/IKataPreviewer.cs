using System.Text.Json.Nodes;

namespace Kata.Workflows;

/// <summary>
/// What a run of a spec would start with, from <c>kata preview &lt;spec&gt;</c>: the items it is
/// given (skills, plugins, MCP servers, hooks, context files), the settings and environment it
/// gets, the items it names that are missing, and any problems. The same call the Workbench makes
/// before a run.
/// </summary>
/// <param name="Ok"><see langword="true"/> when <c>kata preview</c> exited 0 and printed JSON.</param>
/// <param name="Preview">
/// The engine's preview object (<c>items</c>, <c>settings</c>, <c>env</c>, <c>missing</c>,
/// <c>problems</c>), passed on as the engine wrote it; <see langword="null"/> when not <see cref="Ok"/>.
/// </param>
/// <param name="ExitCode">The process exit code, or <see langword="null"/> when it never started.</param>
/// <param name="Errors">The engine's error lines when not <see cref="Ok"/>.</param>
public sealed record KataPreviewResult(bool Ok, JsonObject? Preview, int? ExitCode, string[] Errors);

/// <summary>
/// Shows what a <see cref="KataRunSpec"/> would start with, without starting Claude.
/// </summary>
public interface IKataPreviewer
{
    Task<KataPreviewResult> PreviewAsync(KataRunSpec spec, CancellationToken cancellationToken = default);
}
