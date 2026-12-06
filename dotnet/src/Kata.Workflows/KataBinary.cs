using System.Runtime.InteropServices;

namespace Kata.Workflows;

/// <summary>
/// Finds the <c>kata</c> binary a run starts. <see cref="KataOptions.BinaryPath"/> wins when set;
/// otherwise the binary this package ships for the machine's platform is used.
/// </summary>
/// <remarks>
/// The package carries <c>runtimes/&lt;rid&gt;/native/kata[.exe]</c> for <c>linux-x64</c>,
/// <c>linux-arm64</c>, <c>win-x64</c>, <c>osx-x64</c> and <c>osx-arm64</c>. A build for one runtime
/// copies that binary next to the app; a portable build keeps the <c>runtimes</c> folder, so both
/// places are looked at.
/// </remarks>
public static class KataBinary
{
    /// <summary>The file name of the binary on this platform.</summary>
    public static string FileName => OperatingSystem.IsWindows() ? "kata.exe" : "kata";

    /// <summary>
    /// The binary to start: <see cref="KataOptions.BinaryPath"/> when set, else the bundled one,
    /// else <see langword="null"/>.
    /// </summary>
    public static string? Resolve(KataOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        if (!string.IsNullOrWhiteSpace(options.BinaryPath))
        {
            return options.BinaryPath;
        }

        return FindBundled(AppContext.BaseDirectory, PortableRuntimeIdentifier)
            ?? FindBundled(AppContext.BaseDirectory, RuntimeInformation.RuntimeIdentifier);
    }

    /// <summary>
    /// The portable runtime id the package folders are named by (<c>linux-x64</c>, <c>osx-arm64</c>,
    /// <c>win-x64</c>). <see cref="RuntimeInformation.RuntimeIdentifier"/> can name a distribution
    /// instead (<c>ubuntu.24.04-x64</c> on a distribution-built .NET), so it is built from the OS and
    /// the process architecture.
    /// </summary>
    public static string PortableRuntimeIdentifier
    {
        get
        {
            var os = OperatingSystem.IsWindows() ? "win" : OperatingSystem.IsMacOS() ? "osx" : "linux";
            var arch = RuntimeInformation.ProcessArchitecture.ToString().ToLowerInvariant();
            return $"{os}-{arch}";
        }
    }

    /// <summary>The message a run or validation fails with when <see cref="Resolve"/> finds nothing.</summary>
    public static string NotFoundMessage =>
        $"Kata:BinaryPath is not configured and this package has no kata binary for {PortableRuntimeIdentifier}.";

    /// <summary>
    /// Looks for the bundled binary under <paramref name="baseDirectory"/>: beside the app first,
    /// then under <c>runtimes/&lt;rid&gt;/native/</c>.
    /// </summary>
    public static string? FindBundled(string baseDirectory, string runtimeIdentifier)
    {
        var candidates = new[]
        {
            Path.Combine(baseDirectory, FileName),
            Path.Combine(baseDirectory, "runtimes", runtimeIdentifier, "native", FileName),
        };

        foreach (var candidate in candidates)
        {
            if (File.Exists(candidate))
            {
                EnsureExecutable(candidate);
                return candidate;
            }
        }

        return null;
    }

    // A NuGet package is a zip, so the execute bit can be lost on the way to the app's folder.
    private static void EnsureExecutable(string path)
    {
        if (OperatingSystem.IsWindows())
        {
            return;
        }

        try
        {
            var mode = File.GetUnixFileMode(path);
            const UnixFileMode exec = UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute;
            if ((mode & UnixFileMode.UserExecute) == 0)
            {
                File.SetUnixFileMode(path, mode | exec);
            }
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
    }
}
