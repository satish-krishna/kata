using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// <see cref="InProcessKataChanges"/> against the <c>fake-kata</c> fixture, which echoes the
/// arguments of <c>kata changes</c> as JSON.
/// </summary>
public sealed class KataChangesTests : IDisposable
{
    private static readonly string FakeKataBinaryPath = Path.Combine(
        AppContext.BaseDirectory,
        "fixtures",
        OperatingSystem.IsWindows() ? "fake-kata.cmd" : "fake-kata.sh");

    public void Dispose() => Environment.SetEnvironmentVariable("KATA_FAKE_MODE", null);

    [Fact]
    public async Task Show_passes_the_folder_system_and_change()
    {
        var result = await Changes().ShowAsync("/repo", "demo", "greet-by-name");

        result.Ok.Should().BeTrue();
        result.ExitCode.Should().Be(0);
        result.Answer!["verb"]!.GetValue<string>().Should().Be("show");
        if (!OperatingSystem.IsWindows())
        {
            Args(result).Should().Equal("show", "/repo", "demo", "greet-by-name");
        }
    }

    [Fact]
    public async Task Context_and_diff_pass_their_arguments()
    {
        var context = await Changes().ContextAsync("/repo");
        var diff = await Changes().DiffAsync("/repo", "demo", "greet-by-name");

        context.Ok.Should().BeTrue();
        diff.Ok.Should().BeTrue();
        if (!OperatingSystem.IsWindows())
        {
            Args(context).Should().Equal("context", "/repo");
            Args(diff).Should().Equal("diff", "/repo", "demo", "greet-by-name");
        }
    }

    [Fact]
    public async Task Set_names_the_edit_in_the_engine_s_words()
    {
        var result = await Changes().SetAsync("/repo", "demo", "greet-by-name", KataChangeEdit.AcceptSpec);

        result.Ok.Should().BeTrue();
        if (!OperatingSystem.IsWindows())
        {
            Args(result).Should().Equal("set", "/repo", "demo", "greet-by-name", "accept-spec");
        }
    }

    [Fact]
    public async Task Delete_passes_the_folder_system_and_change()
    {
        var result = await Changes().DeleteAsync("/repo", "demo", "greet-by-name");

        result.Ok.Should().BeTrue();
        if (!OperatingSystem.IsWindows())
        {
            Args(result).Should().Equal("delete", "/repo", "demo", "greet-by-name");
        }
    }

    [Fact]
    public async Task Check_and_ready_pass_the_configured_plugin()
    {
        var changes = Changes(plugin: "/plugins/hoshin");

        var check = await changes.CheckAsync("/repo", "demo", "greet-by-name");
        var ready = await changes.ReadyAsync("/repo");

        check.Ok.Should().BeTrue();
        ready.Ok.Should().BeTrue();
        if (!OperatingSystem.IsWindows())
        {
            Args(check).Should().Equal("check", "/repo", "demo", "greet-by-name", "--plugin", "/plugins/hoshin");
            Args(ready).Should().Equal("ready", "--workdir", "/repo", "--plugin", "/plugins/hoshin");
        }
    }

    [Fact]
    public async Task RunSpec_passes_the_request_as_one_json_argument()
    {
        var request = new System.Text.Json.Nodes.JsonObject { ["kind"] = "context", ["system"] = "demo" };

        var result = await Changes().RunSpecAsync("/repo", request);

        result.Ok.Should().BeTrue();
        result.Answer!["verb"]!.GetValue<string>().Should().Be("runspec");
        if (!OperatingSystem.IsWindows())
        {
            Args(result).Should().HaveCount(3);
            Args(result)[0].Should().Be("runspec");
        }
    }

    [Fact]
    public async Task Ticket_calls_pass_their_arguments_and_the_tickets_switch()
    {
        var tickets = new KataTicketAccess(true, "dev@shop.test");
        var github = new System.Text.Json.Nodes.JsonObject
        {
            ["tracker"] = "github",
            ["host"] = "https://github.com",
            ["owner"] = "shop",
            ["number"] = 3,
            ["repository"] = "shop/app",
            ["statusField"] = null,
        };

        var status = await Changes().TicketStatusAsync("/repo", tickets);
        var show = await Changes().TicketShowAsync("/repo", "demo", "#12", tickets);
        var moves = await Changes().TicketMovesAsync("/repo", "demo", "SHOP-12", tickets);
        var move = await Changes().TicketMoveAsync("/repo", "demo", "SHOP-12", "31", tickets);
        var whoami = await Changes().TicketWhoamiAsync("/repo", "demo", tickets);
        var setup = await Changes().TicketSetupAsync("/repo", "demo", github, tickets);

        new[] { status, show, moves, move, whoami, setup }.Should().OnlyContain(r => r.Ok);
        if (!OperatingSystem.IsWindows())
        {
            Args(status).Should().Equal("ticket", "status", "/repo");
            Args(show).Should().Equal("ticket", "show", "/repo", "demo", "#12");
            Args(moves).Should().Equal("ticket", "moves", "/repo", "demo", "SHOP-12");
            Args(move).Should().Equal("ticket", "move", "/repo", "demo", "SHOP-12", "31");
            Args(whoami).Should().Equal("ticket", "whoami", "/repo", "demo");
            Args(setup).Should().HaveCount(5);
            Args(setup)[1].Should().Be("setup");
            System.Text.Json.Nodes.JsonNode.Parse(Args(setup)[4])!["owner"]!.GetValue<string>().Should().Be("shop");
            show.Answer!["tickets"]!.GetValue<string>().Should().Be("1");
            show.Answer!["email"]!.GetValue<string>().Should().Be("dev@shop.test");
        }
    }

    [Fact]
    public async Task A_new_change_s_run_spec_passes_tickets_switched_off()
    {
        var request = new System.Text.Json.Nodes.JsonObject { ["kind"] = "new", ["system"] = "demo", ["ticket"] = "SHOP-12" };

        var result = await Changes().RunSpecAsync("/repo", request, new KataTicketAccess(false));

        result.Ok.Should().BeTrue();
        if (!OperatingSystem.IsWindows())
        {
            result.Answer!["tickets"]!.GetValue<string>().Should().Be("0");
            result.Answer!["email"]!.GetValue<string>().Should().BeEmpty();
        }
    }

    [Fact]
    public async Task Login_sends_the_token_on_standard_input_never_as_an_argument()
    {
        var result = await Changes().TicketLoginAsync(KataTracker.GitHub, "https://github.com", "s3cret");

        result.Ok.Should().BeTrue();
        if (!OperatingSystem.IsWindows())
        {
            Args(result).Should().Equal("ticket", "login", "--tracker", "github", "--host", "https://github.com");
            result.Answer!["stdin"]!.GetValue<string>().Should().Be("s3cret");
        }
    }

    [Fact]
    public async Task A_refused_edit_reports_exit_one_and_the_reason()
    {
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", "changes-refused");

        var result = await Changes().SetAsync("/repo", "demo", "greet-by-name", KataChangeEdit.AcceptSpec);

        result.Ok.Should().BeFalse();
        result.ExitCode.Should().Be(1);
        result.Answer.Should().BeNull();
        result.Errors.Should().Equal("error: the change does not offer AcceptSpec where it stands now");
    }

    [Fact]
    public async Task A_binary_that_cannot_start_fails_cleanly()
    {
        var missing = Path.Combine(Path.GetTempPath(), "no-such-kata-" + Guid.NewGuid().ToString("N"));

        var result = await Changes(binary: missing).RepoAsync("/repo");

        result.Ok.Should().BeFalse();
        result.ExitCode.Should().BeNull();
        result.Errors.Should().ContainSingle();
    }

    [Theory]
    [InlineData(KataChangeEdit.AcceptIntent, "accept-intent")]
    [InlineData(KataChangeEdit.RejectIntent, "reject-intent")]
    [InlineData(KataChangeEdit.AcceptSpec, "accept-spec")]
    [InlineData(KataChangeEdit.RejectSpec, "reject-spec")]
    [InlineData(KataChangeEdit.AcceptPlan, "accept-plan")]
    [InlineData(KataChangeEdit.RejectPlan, "reject-plan")]
    public void Every_edit_has_its_engine_word(KataChangeEdit edit, string word)
    {
        InProcessKataChanges.EditWord(edit).Should().Be(word);
    }

    private static InProcessKataChanges Changes(string? binary = null, string plugin = "") => new(
        Options.Create(new KataOptions { BinaryPath = binary ?? FakeKataBinaryPath, HoshinPluginPath = plugin }),
        NullLogger<InProcessKataChanges>.Instance);

    private static string[] Args(KataChangesResult result) =>
        result.Answer!["args"]!.AsArray().Select(a => a!.GetValue<string>()).ToArray();
}
