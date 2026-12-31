using backend_api.Models;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace student_desktop_app;

// Only the foreground process name is examined during the authenticated exam.
// No screenshots, document titles, commands, paths or background process inventory.
internal sealed class MonitoringAppWatcher : IDisposable
{
    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [return: MarshalAs(UnmanagedType.Bool)]
    private delegate bool ChildWindowCallback(IntPtr window, IntPtr data);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool EnumChildWindows(IntPtr parent, ChildWindowCallback callback, IntPtr data);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsWindowVisible(IntPtr window);

    private readonly Form _owner;
    private readonly MonitoringAppPolicy _policy;
    private readonly Action<string, string> _notify;
    private readonly Action _expired;
    private readonly long _deadline;
    private readonly NotifyIcon _icon;
    private readonly ContextMenuStrip _menu;
    private readonly System.Windows.Forms.Timer _timer;
    private string? _candidate;
    private long _since;
    private bool _reported;
    private bool _reminded;
    private bool _disposed;

    public MonitoringAppWatcher(Form owner, MonitoringAppPolicy policy, int remainingMs, Action<string, string> notify, Action expired)
    {
        _owner = owner;
        _policy = policy;
        _notify = notify;
        _expired = expired;
        _deadline = Environment.TickCount64 + remainingMs;
        _menu = new ContextMenuStrip();
        _menu.Items.Add("Mở lại bài thi", null, (_, _) => RestoreExam());
        _icon = new NotifyIcon { Icon = SystemIcons.Application, Text = "ICTU: giám sát ứng dụng đang sử dụng",
            ContextMenuStrip = _menu, Visible = true };
        _icon.DoubleClick += (_, _) => RestoreExam();
        _icon.BalloonTipClicked += (_, _) => RestoreExam();
        _timer = new System.Windows.Forms.Timer { Interval = 600 };
        _timer.Tick += (_, _) => ObserveForeground();
        _timer.Start();
    }

    private void RestoreExam()
    {
        if (_owner.IsDisposed) return;
        if (_owner.WindowState == FormWindowState.Minimized) _owner.WindowState = FormWindowState.Normal;
        _owner.Activate();
    }

    private void ObserveForeground()
    {
        var now = Environment.TickCount64;
        if (now >= _deadline)
        {
            Dispose();
            _expired();
            return;
        }

        var app = MonitoringAppPolicy.Normalize(ForegroundApp());
        if (_candidate != app)
        {
            _candidate = app;
            _since = now;
            _reported = _reminded = false;
            return;
        }
        if (app == null || _policy.Classify(app) is not { } kind) return;
        if (!_reported)
        {
            _reported = true;
            if (kind == "MonitoringBlockedApp")
            {
                _icon.Text = "ICTU: có cảnh báo, mở lại bài thi để xem";
                System.Media.SystemSounds.Exclamation.Play();
                _icon.ShowBalloonTip(5000, "ICTU Monitoring",
                    $"Ứng dụng bị cấm: {app}. Hãy quay lại bài thi.", ToolTipIcon.Warning);
                _notify("monitoringAppWarning", app);
                return;
            }
            _notify("monitoringAppObservation", app);
        }
        if (kind == "MonitoringUnknownApp" && _policy.RemindUnknownApps && !_reminded && now - _since >= 3000)
        {
            _reminded = true;
            _icon.ShowBalloonTip(5000, "ICTU Monitoring",
                $"App chưa xác định: {app}. Hãy kiểm tra quy định của đề.", ToolTipIcon.Info);
            _notify("monitoringAppReminder", app);
        }
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr handle, System.Text.StringBuilder buffer, int size);

    private static string? ForegroundApp()
    {
        var window = GetForegroundWindow();
        if (window == IntPtr.Zero || GetWindowThreadProcessId(window, out var pid) == 0) return null;
        var windowClass = new System.Text.StringBuilder(128);
        if (GetClassName(window, windowClass, windowClass.Capacity) == 0 ||
            windowClass.ToString() is "Shell_TrayWnd" or "Shell_SecondaryTrayWnd" or "Progman" or "WorkerW"
                or "NotifyIconOverflowWindow" or "#32768" or "MultitaskingViewFrame") return null;
        var name = ReadProcessName(pid);
        if (!string.Equals(name, "ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) return name;

        // Some packaged Windows apps use a shared shell host. Resolve only a
        // visible child of the actual active window, never the host itself.
        var children = new HashSet<uint>();
        EnumChildWindows(window, (child, _) =>
        {
            if (IsWindowVisible(child) && GetWindowThreadProcessId(child, out var childPid) != 0 &&
                childPid != 0 && childPid != pid) children.Add(childPid);
            return children.Count <= 1;
        }, IntPtr.Zero);
        return children.Count == 1 ? ReadProcessName(children.Single()) : null;
    }

    private static string? ReadProcessName(uint pid)
    {
        if (pid == 0 || pid == Environment.ProcessId) return null;
        try
        {
            using var process = Process.GetProcessById((int)pid);
            return process.ProcessName;
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            // A process closed or could not be inspected. Do not infer a violation.
            return null;
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _timer.Dispose();
        _icon.Visible = false;
        _icon.Dispose();
        _menu.Dispose();
    }
}
