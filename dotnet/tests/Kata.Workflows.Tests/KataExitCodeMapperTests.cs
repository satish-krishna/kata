using FluentAssertions;
using Xunit;

namespace Kata.Workflows.Tests;

/// <summary>
/// Proves <see cref="KataExitCodeMapper"/> against Kata's frozen exit-code contract
/// (<c>CONTRACTS.md</c> §3): 0=completed, 122=budget, 123=answerTimeout, 124=timeout,
/// 125=turnCap, 130=cancelled, anything else=error.
/// </summary>
public sealed class KataExitCodeMapperTests
{
    [Theory]
    [InlineData(0, KataExitStatus.Completed)]
    [InlineData(122, KataExitStatus.Budget)]
    [InlineData(123, KataExitStatus.AnswerTimeout)]
    [InlineData(124, KataExitStatus.Timeout)]
    [InlineData(125, KataExitStatus.TurnCap)]
    [InlineData(130, KataExitStatus.Cancelled)]
    [InlineData(1, KataExitStatus.Error)]
    [InlineData(2, KataExitStatus.Error)]
    [InlineData(255, KataExitStatus.Error)]
    [InlineData(-1, KataExitStatus.Error)]
    public void Map_matches_katas_frozen_exit_code_contract(int exitCode, KataExitStatus expected)
    {
        KataExitCodeMapper.Map(exitCode).Should().Be(expected);
    }
}
