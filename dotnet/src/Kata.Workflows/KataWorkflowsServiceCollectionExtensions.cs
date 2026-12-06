using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Kata.Workflows;

/// <summary>
/// DI registration helpers for wiring Kata workflow steps into a Shokunin host
/// (ADR-0026 DI-primary step construction + lazy <see cref="KataOptions"/> binding).
/// </summary>
public static class KataWorkflowsServiceCollectionExtensions
{
    /// <summary>
    /// Registers <see cref="KataOptions"/> bound lazily from <paramref name="configurationSection"/>,
    /// <see cref="IKataRunner"/> (<see cref="ProcessKataRunner"/>, the streaming runner),
    /// <see cref="IKataLauncher"/> (<see cref="InProcessKataLauncher"/>),
    /// <see cref="IKataValidator"/> (<see cref="InProcessKataValidator"/>),
    /// <see cref="IKataPreviewer"/> (<see cref="InProcessKataPreviewer"/>),
    /// <see cref="IKataChanges"/> (<see cref="InProcessKataChanges"/>), and the transient step
    /// bodies (<see cref="KataLaunchStep"/> and <see cref="KataValidateStep"/>).
    /// </summary>
    /// <remarks>
    /// Uses <c>TryAddTransient</c> for <see cref="IKataLauncher"/> and <see cref="IKataValidator"/>
    /// so tests or custom hosts can supply their own fakes before or after calling this method.
    /// Remember to also include <see cref="KataStepTypes.All"/> in your host's
    /// <c>IStepTypeRegistry</c>.
    /// </remarks>
    public static IServiceCollection AddKataWorkflows(
        this IServiceCollection services,
        string configurationSection = "Kata")
    {
        ArgumentNullException.ThrowIfNull(services);

        services.AddOptions<KataOptions>().BindConfiguration(configurationSection);
        RegisterCoreServices(services);
        return services;
    }

    /// <summary>
    /// Registers Kata workflow steps with programmatic <see cref="KataOptions"/> configuration
    /// (for hosts or tests without <c>IConfiguration</c>).
    /// </summary>
    public static IServiceCollection AddKataWorkflows(
        this IServiceCollection services,
        Action<KataOptions> configure)
    {
        ArgumentNullException.ThrowIfNull(services);
        ArgumentNullException.ThrowIfNull(configure);

        services.AddOptions<KataOptions>().Configure(configure);
        RegisterCoreServices(services);
        return services;
    }

    private static void RegisterCoreServices(IServiceCollection services)
    {
        services.TryAddTransient<IKataRunner, ProcessKataRunner>();
        services.TryAddTransient<IKataLauncher, InProcessKataLauncher>();
        services.TryAddTransient<IKataValidator, InProcessKataValidator>();
        services.TryAddTransient<IKataPreviewer, InProcessKataPreviewer>();
        services.TryAddTransient<IKataChanges, InProcessKataChanges>();
        services.AddTransient<KataLaunchStep>();
        services.AddTransient<KataValidateStep>();
    }
}
