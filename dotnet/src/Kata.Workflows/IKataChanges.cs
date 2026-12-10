using System.Text.Json.Nodes;

namespace Kata.Workflows;

/// <summary>
/// The answer of one <c>kata changes</c> call.
/// </summary>
/// <param name="Ok"><see langword="true"/> when the call exited 0 and printed JSON.</param>
/// <param name="Answer">
/// The engine's JSON answer, passed on as the engine wrote it (camelCase, the same values the
/// Workbench reads); <see langword="null"/> when not <see cref="Ok"/>.
/// </param>
/// <param name="ExitCode">
/// The process exit code: 0, 1 when the change does not offer the edit asked for (or, for a delete,
/// its build has started), 2 when the folder,
/// system or change cannot be read; <see langword="null"/> when the binary never started.
/// </param>
/// <param name="Errors">The engine's error lines when not <see cref="Ok"/>.</param>
public sealed record KataChangesResult(bool Ok, JsonNode? Answer, int? ExitCode, string[] Errors);

/// <summary>An edit of a change's intent, spec or plan status that Kata makes itself, without a run.</summary>
public enum KataChangeEdit
{
    AcceptIntent,
    RejectIntent,
    AcceptSpec,
    RejectSpec,
    AcceptPlan,
    RejectPlan,
}

/// <summary>
/// The repository mode for hoshin 2.x repositories, over <c>kata changes</c>: a repository's systems
/// and changes, one change in full, the status edits and the plugin's checks. Every decision (a
/// change's stage, the actions it offers, the task list its build log comes to) is the engine's;
/// a host passes the answers to the <c>@satish-krishna/kata-runner</c> change screens unchanged.
/// </summary>
public interface IKataChanges
{
    /// <summary>Whether this machine can run the mode (<c>kata changes ready</c>).</summary>
    Task<KataChangesResult> ReadyAsync(string? workdir = null, CancellationToken cancellationToken = default);

    /// <summary>The repository <paramref name="folder"/> is in (<c>kata changes repo</c>).</summary>
    Task<KataChangesResult> RepoAsync(string folder, CancellationToken cancellationToken = default);

    /// <summary>One change in full (<c>kata changes show</c>).</summary>
    Task<KataChangesResult> ShowAsync(string folder, string system, string change, CancellationToken cancellationToken = default);

    /// <summary>
    /// Every system's knowledge (<c>kata changes context</c>), as a list by system: each file of each repository's
    /// context folder, and the system's <c>policies.md</c>.
    /// </summary>
    Task<KataChangesResult> ContextAsync(string folder, CancellationToken cancellationToken = default);

    /// <summary>
    /// What the change's branch changed against the default branch (<c>kata changes diff</c>): each file,
    /// committed or not, with its hunks, and the files each build task's commit changed.
    /// </summary>
    Task<KataChangesResult> DiffAsync(string folder, string system, string change, CancellationToken cancellationToken = default);

    /// <summary>Accepts or rejects the change's intent, spec or plan (<c>kata changes set</c>).</summary>
    Task<KataChangesResult> SetAsync(string folder, string system, string change, KataChangeEdit edit, CancellationToken cancellationToken = default);

    /// <summary>
    /// Deletes a change whose build has not started (<c>kata changes delete</c>): removes its folder under
    /// <c>intent/</c>, commits nothing and keeps its branch. Answers the repository as it reads after;
    /// exit 1 when the change's build has started.
    /// </summary>
    Task<KataChangesResult> DeleteAsync(string folder, string system, string change, CancellationToken cancellationToken = default);

    /// <summary>
    /// The run-spec of a run of a hoshin skill (<c>kata changes runspec</c>): <paramref name="request"/> is a
    /// <c>HoshinRunRequest</c>, such as <c>{"kind":"change","system":"demo","change":"greet-by-name","action":"build"}</c>.
    /// Start the answer with <see cref="IKataRunner"/>.
    /// </summary>
    Task<KataChangesResult> RunSpecAsync(string folder, JsonObject request, CancellationToken cancellationToken = default);

    /// <summary>Runs the plugin's checks that apply to the change (<c>kata changes check</c>).</summary>
    Task<KataChangesResult> CheckAsync(string folder, string system, string change, CancellationToken cancellationToken = default);
}
