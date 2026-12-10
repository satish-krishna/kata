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
/// What the engineer's machine says about Jira for one call: whether Jira is switched on, and the Atlassian
/// email Jira Cloud signs in with. The token is never here: <c>kata</c> reads it from the OS credential store
/// (service <c>kata</c>, account <c>jira:&lt;host&gt;</c>) or from <c>KATA_JIRA_TOKEN</c>.
/// </summary>
/// <param name="Enabled">The engineer's Jira switch; off means no call reaches Jira.</param>
/// <param name="Email">The Atlassian account email (Cloud only); <see langword="null"/> on Data Center.</param>
public sealed record KataJiraAccess(bool Enabled, string? Email = null);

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

    /// <summary>
    /// <see cref="RunSpecAsync(string, JsonObject, CancellationToken)"/> with Jira as the engineer set it, so a new
    /// change's <c>ticket</c> is read from Jira into the intent run's task.
    /// </summary>
    Task<KataChangesResult> RunSpecAsync(string folder, JsonObject request, KataJiraAccess jira, CancellationToken cancellationToken = default);

    /// <summary>
    /// Which systems have a <c>jira.json</c>, and whether a token is kept for each site
    /// (<c>kata changes ticket status</c>).
    /// </summary>
    Task<KataChangesResult> TicketStatusAsync(string folder, KataJiraAccess jira, CancellationToken cancellationToken = default);

    /// <summary>One ticket: key, summary, description as Markdown, status, URL and the mapped fields (<c>kata changes ticket show</c>).</summary>
    Task<KataChangesResult> TicketShowAsync(string folder, string system, string key, KataJiraAccess jira, CancellationToken cancellationToken = default);

    /// <summary>The moves Jira offers the ticket now (<c>kata changes ticket transitions</c>).</summary>
    Task<KataChangesResult> TicketTransitionsAsync(string folder, string system, string key, KataJiraAccess jira, CancellationToken cancellationToken = default);

    /// <summary>
    /// Moves the ticket with the transition the engineer picked, filling the <c>jira.json</c> defaults it accepts and
    /// never overwriting a set value (<c>kata changes ticket move</c>). Answers the ticket as it reads after; exit 1
    /// when Jira no longer offers the transition. Call it only on the engineer's own click.
    /// </summary>
    Task<KataChangesResult> TicketMoveAsync(string folder, string system, string key, string transition, KataJiraAccess jira, CancellationToken cancellationToken = default);

    /// <summary>The account the token signs in as, to test the setup (<c>kata changes ticket whoami</c>).</summary>
    Task<KataChangesResult> TicketWhoamiAsync(string folder, string system, KataJiraAccess jira, CancellationToken cancellationToken = default);

    /// <summary>
    /// Sets a system's Jira site and project in its <c>intent/&lt;system&gt;/jira.json</c>, making the file the first
    /// time and keeping its fields (<c>kata changes ticket site</c>). Answers the status after. A
    /// <see langword="null"/> or empty <paramref name="project"/> takes the project out. Nothing reaches Jira.
    /// </summary>
    Task<KataChangesResult> TicketSiteAsync(string folder, string system, string host, string? project, KataJiraAccess jira, CancellationToken cancellationToken = default);

    /// <summary>
    /// Keeps <paramref name="token"/> for <paramref name="host"/> in the OS credential store
    /// (<c>kata changes ticket login</c>). The token goes on the binary's standard input, never on its command line;
    /// an empty token forgets the site's token.
    /// </summary>
    Task<KataChangesResult> TicketLoginAsync(string host, string token, CancellationToken cancellationToken = default);

    /// <summary>Runs the plugin's checks that apply to the change (<c>kata changes check</c>).</summary>
    Task<KataChangesResult> CheckAsync(string folder, string system, string change, CancellationToken cancellationToken = default);
}
