using System.Text.Json;

namespace backend_api.Models;

public sealed record MonitoringAppPolicy(string[] AllowedApps, string[] BlockedApps, bool RemindUnknownApps = false)
{
    public static string? Normalize(string? input)
    {
        var name = input?.Trim().ToLowerInvariant();
        if (name is null or { Length: 0 or > 68 }) return null;
        if (name.EndsWith(".exe", StringComparison.Ordinal)) name = name[..^4];
        name = name switch
        {
            "vscode" or "visual studio code" => "code",
            "visual studio" => "devenv",
            "calc" or "calculatorapp" => "calculator",
            _ => name
        };
        if (name.EndsWith(".exe", StringComparison.Ordinal)) return null;
        if (name.Length is 0 or > 64 || !char.IsAsciiLetterOrDigit(name[0]) ||
            !name.All(c => char.IsAsciiLetterOrDigit(c) || c is '.' or '-' or '_')) return null;
        return name;
    }

    public static bool IsTransient(string app) => app is "applicationframehost" or "shellexperiencehost"
        or "startmenuexperiencehost" or "searchhost" or "searchapp" or "textinputhost" or "lockapp"
        or "credentialuibroker" or "consent" or "dwm" or "taskhostw" or "sihost" or "student_desktop_app";

    public string? Classify(string app) => IsTransient(app) || AllowedApps.Contains(app) ? null :
        BlockedApps.Contains(app) ? "MonitoringBlockedApp" : "MonitoringUnknownApp";

    private static string[]? NormalizeList(string[]? items)
    {
        if (items == null) return [];
        if (items.Length > 25) return null;
        var normalized = items.Select(Normalize).ToArray();
        return normalized.Any(n => n == null) ? null : normalized.Select(n => n!).Distinct(StringComparer.Ordinal).Order().ToArray();
    }

    public static bool TryCreate(string[]? allowed, string[]? blocked, out MonitoringAppPolicy? policy, bool remind = false)
    {
        policy = null;
        var a = NormalizeList(allowed);
        var b = NormalizeList(blocked);
        if (a == null || b == null || a.Intersect(b, StringComparer.Ordinal).Any()) return false;
        if (a.Length + b.Length > 0) policy = new(a, b, remind);
        return true;
    }

    private static readonly JsonSerializerOptions ReadOptions = new() { PropertyNameCaseInsensitive = true };
    public string ToJson() => JsonSerializer.Serialize(this);
    public static MonitoringAppPolicy? FromJson(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            var parsed = JsonSerializer.Deserialize<MonitoringAppPolicy>(json, ReadOptions);
            return parsed != null && TryCreate(parsed.AllowedApps, parsed.BlockedApps, out var result, parsed.RemindUnknownApps) ? result : null;
        }
        catch (JsonException) { return null; }
    }
}
