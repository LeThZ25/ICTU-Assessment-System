using System.Text.Json;

namespace student_desktop_app;

internal enum Decision { Ignore, Exit, RequestProctor, Monitoring, Kiosk, End }

internal sealed class ExamSessionCoordinator(Uri portal)
{
    private readonly record struct SessionKey(bool IsRoom, int Id);
    private readonly Dictionary<SessionKey, int> completed = new();
    private (SessionKey Key, int Attempt)? active;
    private bool kiosk;
    public bool BlockUserClose => kiosk;

    // Re-authenticate and obtain a fresh server policy on a real document reload.
    public void ResetMonitoringForNavigation()
    {
        if (!kiosk) active = null;
    }

    public bool IsPortalPage(string address) =>
        Uri.TryCreate(address, UriKind.Absolute, out var uri) &&
        uri.UserInfo.Length == 0 &&
        uri.GetLeftPart(UriPartial.Authority).Equals(portal.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase) &&
        uri.AbsolutePath == AppConfig.PortalPath;

    public Decision Receive(string source, string message)
    {
        if (!IsPortalPage(source)) return Decision.Ignore;
        using var document = JsonDocument.Parse(message);
        var root = document.RootElement;
        if (root.ValueKind != JsonValueKind.Object ||
            !root.TryGetProperty("action", out var action) || action.ValueKind != JsonValueKind.String)
            return Decision.Ignore;

        var name = action.GetString();
        if (name == "exit" && active is null) return Decision.Exit;
        if (name == "proctorExit" && kiosk) return Decision.RequestProctor;
        var isRoom = name is "examRoomStarted" or "examRoomEnded";
        if (!root.TryGetProperty(isRoom ? "roomSessionId" : "sessionId", out var id) || id.ValueKind != JsonValueKind.Number ||
            !id.TryGetInt32(out var number) || number <= 0) return Decision.Ignore;

        var key = new SessionKey(isRoom, number);
        // Older portals only support the first attempt.
        var attempt = 1;
        if (isRoom && root.TryGetProperty("roomAttempt", out var value) &&
            (value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out attempt) || attempt < 1))
            return Decision.Ignore;
        var session = (key, attempt);
        if ((name is "examEnded" or "examRoomEnded") && session == active)
        {
            completed[key] = attempt;
            active = null;
            kiosk = false;
            return Decision.End;
        }

        if (name is not ("examStarted" or "examRoomStarted") || active is not null || attempt <= completed.GetValueOrDefault(key) ||
            !root.TryGetProperty("examMode", out var mode) || mode.ValueKind != JsonValueKind.String ||
            (mode.GetString() != "monitoring" && (isRoom || mode.GetString() != "kiosk"))) return Decision.Ignore;

        active = session;
        kiosk = mode.GetString() == "kiosk";
        return kiosk ? Decision.Kiosk : Decision.Monitoring;
    }
}
