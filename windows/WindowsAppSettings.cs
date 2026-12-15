using System.Text.Json;

namespace Alfailakawi.Windows;

internal sealed class WindowsAppSettings
{
    public string DisplayName { get; init; } = "Application";
    public string ArabicName { get; init; } = "Application";
    public string EnglishName { get; init; } = "Application";
    public string StartUrl { get; init; } = string.Empty;
    public string Accent { get; init; } = "#315E55";
    public string BackgroundLight { get; init; } = "#FFFFFF";
    public string BackgroundDark { get; init; } = "#141414";
    public string[] AllowedHosts { get; init; } = Array.Empty<string>();
    public string[] InAppHosts { get; init; } = Array.Empty<string>();
    public string[] CheckoutHosts { get; init; } = Array.Empty<string>();
    public DevicePermissions Permissions { get; init; } = new();
    public string NativeAuthMode { get; init; } = string.Empty;
    public string GoogleClientId { get; init; } = string.Empty;

    public bool IsAllowedHost(string host)
    {
        var normalized = host.TrimEnd('.').ToLowerInvariant();
        return AllowedHosts.Any(entry =>
        {
            var pattern = entry.Trim().TrimEnd('.').ToLowerInvariant();
            return pattern.StartsWith("*.", StringComparison.Ordinal)
                ? normalized.EndsWith(pattern[1..], StringComparison.Ordinal)
                : normalized == pattern;
        });
    }

    public bool IsInAppHost(string host)
    {
        var normalized = host.TrimEnd('.').ToLowerInvariant();
        if (Uri.TryCreate(StartUrl, UriKind.Absolute, out var start) &&
            normalized == start.Host.TrimEnd('.').ToLowerInvariant()) return true;

        return InAppHosts.Any(entry =>
        {
            var pattern = entry.Trim().TrimEnd('.').ToLowerInvariant();
            return pattern.StartsWith("*.", StringComparison.Ordinal)
                ? normalized.EndsWith(pattern[1..], StringComparison.Ordinal)
                : normalized == pattern;
        });
    }

    public bool IsCheckoutHost(string host)
    {
        var normalized = host.TrimEnd('.').ToLowerInvariant();
        return CheckoutHosts.Any(entry =>
        {
            var domain = entry.Trim().TrimStart('*').TrimStart('.').TrimEnd('.').ToLowerInvariant();
            return normalized == domain || normalized.EndsWith($".{domain}", StringComparison.Ordinal);
        });
    }

    public static WindowsAppSettings Load()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "appsettings.json");
        return JsonSerializer.Deserialize<WindowsAppSettings>(File.ReadAllText(path),
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
            ?? throw new InvalidOperationException("Windows app settings are missing.");
    }
}

internal sealed class DevicePermissions
{
    public bool Camera { get; init; }
    public bool Microphone { get; init; }
    public bool Photos { get; init; }
}
