using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// Process tests for the streaming <see cref="ProcessKataRunner"/> against the <c>fake-kata</c>
/// fixture: live events, both of Kata's MCP tools (<c>ask_user</c> through
/// <see cref="IKataRun.AnswerAsync"/>, <c>approve_tool</c> through <see cref="IKataRun.DecideAsync"/>),
/// <c>say</c>, cancel, headless mode and a reader that stops reading.
/// </summary>
public sealed class ProcessKataRunnerTests : IDisposable
{
    private static readonly string FakeKataBinaryPath = Path.Combine(
        AppContext.BaseDirectory,
        "fixtures",
        OperatingSystem.IsWindows() ? "fake-kata.cmd" : "fake-kata.sh");

    private static readonly TimeSpan Deadline = TimeSpan.FromSeconds(20);

    private readonly string _workdir;

    public ProcessKataRunnerTests()
    {
        _workdir = Path.Combine(Path.GetTempPath(), "kata-runner-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_workdir);
    }

    public void Dispose()
    {
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", null);
        try
        {
            Directory.Delete(_workdir, recursive: true);
        }
        catch (IOException)
        {
            // A killed child may still hold the folder for a moment on Windows.
        }
    }

    [Fact]
    public async Task Events_stream_in_order_and_the_outcome_matches_kata_done()
    {
        await using var run = await Start("completed-no-verdict");

        var types = new List<string>();
        await foreach (var ev in run.ReadEventsAsync().WithCancellation(Timeout()))
        {
            types.Add(ev.Type);
        }

        types.Should().Equal("run.started", "run.completed");
        var outcome = await run.Completion.WaitAsync(Deadline);
        outcome.Exit.Should().Be(KataExitStatus.Completed);
        outcome.Result.Should().Be("all checks green");
        outcome.NumTurns.Should().Be(2);
    }

    [Fact]
    public async Task The_run_spec_file_is_removed_once_the_run_ends()
    {
        await using var run = await Start("completed-no-verdict");
        Directory.GetFiles(_workdir, ".kata-run-spec.*").Should().ContainSingle();

        await Drain(run);
        await run.Completion.WaitAsync(Deadline);

        Directory.GetFiles(_workdir, ".kata-run-spec.*").Should().BeEmpty();
    }

    [Fact]
    public async Task The_run_spec_file_is_removed_when_a_run_is_cancelled()
    {
        await using var run = await Start("wait-for-cancel");
        var drain = Drain(run);

        await run.CancelAsync().WaitAsync(Deadline);
        await drain.WaitAsync(Deadline);

        Directory.GetFiles(_workdir, ".kata-run-spec.*").Should().BeEmpty();
    }

    [Fact]
    public async Task Ask_user_question_is_typed_and_its_answer_reaches_the_engine()
    {
        await using var run = await Start("ask");

        KataAskRequest? asked = null;
        string? echoed = null;
        await foreach (var ev in run.ReadEventsAsync().WithCancellation(Timeout()))
        {
            if (ev.AsAskRequest() is { } ask)
            {
                asked = ask;
                await run.AnswerAsync(ask.Id, [["JWT"], ["use a refresh token"]]);
            }

            if (ev.Type == "ask.answered")
            {
                echoed = ev.Data["answers"]!.ToJsonString();
            }
        }

        asked.Should().NotBeNull();
        asked!.Id.Should().Be("q1");
        asked.Questions.Should().HaveCount(2);
        asked.Questions[0].Kind.Should().Be("select");
        asked.Questions[0].Options.Select(o => o.Label).Should().Equal("JWT", "OAuth");
        asked.Questions[0].Options[0].Description.Should().Be("Stateless tokens");
        asked.Questions[1].Optional.Should().BeTrue();
        asked.Questions[1].Placeholder.Should().Be("optional");

        echoed.Should().Be("""[["JWT"],["use a refresh token"]]""");
        (await run.Completion.WaitAsync(Deadline)).Result.Should().Be("answered");
    }

    [Theory]
    [InlineData(true, "true")]
    [InlineData(false, "false")]
    public async Task Approve_tool_check_is_typed_and_its_decision_reaches_the_engine(bool allow, string expected)
    {
        await using var run = await Start("permission");

        KataPermissionRequest? requested = null;
        string? decidedAllow = null;
        string? message = null;
        await foreach (var ev in run.ReadEventsAsync().WithCancellation(Timeout()))
        {
            if (ev.AsPermissionRequest() is { } check)
            {
                requested = check;
                await run.DecideAsync(check.Id, allow, "not on\nmain");
            }

            if (ev.Type == "permission.decided")
            {
                decidedAllow = ev.Data["allow"]!.ToJsonString();
                message = ev.Data["message"]!.GetValue<string>();
            }
        }

        requested.Should().Be(new KataPermissionRequest("p1", "Bash", "rm -rf build"));
        decidedAllow.Should().Be(expected);
        message.Should().Be("not on main", "a reason's line break must not end the control line");
        (await run.Completion.WaitAsync(Deadline)).Exit.Should().Be(KataExitStatus.Completed);
    }

    [Fact]
    public async Task Say_sends_a_multi_line_message_as_one_control_line()
    {
        await using var run = await Start("say");

        string? sent = null;
        await foreach (var ev in run.ReadEventsAsync().WithCancellation(Timeout()))
        {
            if (ev.Type == "run.started")
            {
                await run.SayAsync("m1", "Stop editing the parser;\nthe bug is in the lexer");
            }

            if (ev.Type == "message.sent")
            {
                sent = ev.Data["text"]!.GetValue<string>();
            }
        }

        sent.Should().Be("Stop editing the parser;\nthe bug is in the lexer");
    }

    [Fact]
    public async Task Cancel_writes_the_cancel_line_and_the_run_ends_cancelled()
    {
        await using var run = await Start("wait-for-cancel");

        var types = new List<string>();
        await foreach (var ev in run.ReadEventsAsync().WithCancellation(Timeout()))
        {
            types.Add(ev.Type);
            if (ev.Type == "run.started")
            {
                _ = run.CancelAsync();
            }
        }

        types.Should().EndWith("run.cancelled");
        var outcome = await run.Completion.WaitAsync(Deadline);
        outcome.Exit.Should().Be(KataExitStatus.Cancelled);
        outcome.ExitCode.Should().Be(130);
    }

    [Fact]
    public async Task Cancel_kills_the_process_when_the_engine_does_not_exit_in_time()
    {
        await using var run = await Start("ignore-cancel");
        var reading = Drain(run);

        await run.CancelAsync(TimeSpan.FromMilliseconds(300)).WaitAsync(Deadline);

        var outcome = await run.Completion.WaitAsync(Deadline);
        outcome.Exit.Should().NotBe(KataExitStatus.Completed);
        await reading.WaitAsync(Deadline);
    }

    [Fact]
    public async Task Headless_run_closes_stdin_so_a_question_ends_with_123_and_control_calls_throw()
    {
        await using var run = await Start("ask", interactive: false);
        var reading = Drain(run);

        var outcome = await run.Completion.WaitAsync(Deadline);
        outcome.Exit.Should().Be(KataExitStatus.AnswerTimeout);
        outcome.ExitCode.Should().Be(123);
        await reading.WaitAsync(Deadline);

        var answer = () => run.AnswerAsync("q1", [["JWT"]]);
        await answer.Should().ThrowAsync<InvalidOperationException>();
    }

    [Fact]
    public async Task The_buffer_size_is_not_a_cap_a_reader_gets_every_event()
    {
        await using var run = await Start("chatty", bufferSize: 4);

        var count = 0;
        await foreach (var ev in run.ReadEventsAsync().WithCancellation(Timeout()))
        {
            count++;
        }

        count.Should().Be(3001, "3000 assistant.text events and run.completed all pass a 4-event buffer");
        (await run.Completion.WaitAsync(Deadline)).Result.Should().Be("chatty done");
    }

    [Fact]
    public async Task Disposing_without_reading_does_not_hang_on_a_full_event_buffer()
    {
        var run = await Start("chatty");

        await run.DisposeAsync().AsTask().WaitAsync(Deadline);

        run.Completion.IsCompleted.Should().BeTrue();
    }

    [Fact]
    public async Task Events_can_be_read_once()
    {
        await using var run = await Start("completed-no-verdict");
        var first = run.ReadEventsAsync();

        var second = () => run.ReadEventsAsync();
        second.Should().Throw<InvalidOperationException>();
        await foreach (var _ in first.WithCancellation(Timeout()))
        {
        }
    }

    [Theory]
    [InlineData("")]
    [InlineData("two words")]
    public async Task Control_ids_with_whitespace_are_refused(string id)
    {
        await using var run = await Start("say");
        var reading = Drain(run);

        var say = () => run.SayAsync(id, "hello");
        await say.Should().ThrowAsync<ArgumentException>();

        await run.SayAsync("m1", "hello");
        await reading.WaitAsync(Deadline);
    }

    [Fact]
    public async Task Start_throws_when_BinaryPath_is_blank()
    {
        var runner = new ProcessKataRunner(
            Options.Create(new KataOptions { BinaryPath = "" }),
            NullLogger<ProcessKataRunner>.Instance);

        var start = () => runner.StartAsync(new KataRunRequest(Spec(), "blank"));

        (await start.Should().ThrowAsync<KataRunStartException>())
            .WithMessage(KataBinary.NotFoundMessage);
    }

    [Fact]
    public async Task Start_throws_when_the_binary_cannot_start()
    {
        var runner = new ProcessKataRunner(
            Options.Create(new KataOptions { BinaryPath = Path.Combine(_workdir, "no-such-kata") }),
            NullLogger<ProcessKataRunner>.Instance);

        var start = () => runner.StartAsync(new KataRunRequest(Spec(), "missing"));

        await start.Should().ThrowAsync<KataRunStartException>();
        Directory.GetFiles(_workdir, ".kata-run-spec.*").Should().BeEmpty();
    }

    private async Task<IKataRun> Start(string fakeMode, bool interactive = true, int bufferSize = 1024)
    {
        File.Exists(FakeKataBinaryPath).Should().BeTrue();
        Environment.SetEnvironmentVariable("KATA_FAKE_MODE", fakeMode);
        var runner = new ProcessKataRunner(
            Options.Create(new KataOptions { BinaryPath = FakeKataBinaryPath }),
            NullLogger<ProcessKataRunner>.Instance);
        return await runner.StartAsync(new KataRunRequest(Spec(), "runner-" + fakeMode)
        {
            Interactive = interactive,
            EventBufferSize = bufferSize,
        });
    }

    private KataRunSpec Spec() => new() { Task = "test", Workdir = _workdir };

    private static CancellationToken Timeout() => new CancellationTokenSource(Deadline).Token;

    private static Task Drain(IKataRun run) => Task.Run(async () =>
    {
        await foreach (var _ in run.ReadEventsAsync())
        {
        }
    });
}
