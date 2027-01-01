using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace student_desktop_app
{
    /// <summary>
    /// Chế độ Monitoring (Giám sát kiểm tra trên lớp):
    /// - Chỉ Giảng viên (GV) mới có quyền thiết lập / chuyển đổi chế độ này trước khi mở bài thi trên lớp.
    /// - Theo dõi trạng thái tập trung cửa sổ, ứng dụng chạy ngầm và ghi nhận sự kiện về máy chủ LCMS.
    /// - Việc nộp file code thực hành được xử lý trực tiếp qua phòng thi LCMS (ExamRoomSession) trên backend.
    /// </summary>
    public class ExamMonitoringForm : Form
    {
        private WebView2? _webView;
        private Panel _topMonitorBar = null!;
        private Label _lblModeStatus = null!;
        private Label _lblFocusStatus = null!;
        private Label _lblViolationBadge = null!;

        private System.Windows.Forms.Timer? _monitorTimer;
        private readonly HashSet<string> _reportedProcesses = new();
        private readonly string[] _monitoredProcesses = new[]
        {
            "anydesk", "teamviewer", "ultraviewer", "discord", "obs64", "telegram", "zalo"
        };

        private int _monitoringLogCount = 0;
        private int _activeSessionId = 0;
        private string _activeStudentCode;
        private string _activeStudentName;
        private bool _isExamActive = false;
        private bool _isInternalDialogOpen = false;
        private bool _isSwitchingToKiosk = false;
        private DateTime _lastFocusLostLog = DateTime.MinValue;

        private readonly ApiClient _api;
        private readonly string _targetUrl;

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

        public ExamMonitoringForm(
            string serverUrl = $"{AppConfig.BackendBaseUrl}/student_web.html?mode=desktop_kiosk&examMode=monitoring",
            string studentCode = "",
            string studentName = "",
            int activeSessionId = 0)
        {
            _targetUrl = EnsureMonitoringParam(serverUrl);
            _activeStudentCode = studentCode?.Trim() ?? "";
            _activeStudentName = studentName?.Trim() ?? "";
            _activeSessionId = activeSessionId;
            _api = new ApiClient(AppConfig.BackendBaseUrl);

            ConfigureMonitoringWindow();
            InitializeComponent();
            SetupClassroomMonitoringTimer();
        }

        private static string EnsureMonitoringParam(string url)
        {
            if (string.IsNullOrWhiteSpace(url))
                return $"{AppConfig.BackendBaseUrl}/student_web.html?mode=desktop_kiosk&examMode=monitoring";

            if (url.Contains("examMode=kiosk", StringComparison.OrdinalIgnoreCase))
                return url.Replace("examMode=kiosk", "examMode=monitoring", StringComparison.OrdinalIgnoreCase);

            if (!url.Contains("examMode=", StringComparison.OrdinalIgnoreCase))
            {
                string sep = url.Contains("?") ? "&" : "?";
                return $"{url}{sep}examMode=monitoring";
            }
            return url;
        }

        private void ConfigureMonitoringWindow()
        {
            this.Text = "IAS - ICTU Assessment System [Chế độ Monitoring - Kiểm tra trên lớp]";
            this.FormBorderStyle = FormBorderStyle.Sizable;
            this.WindowState = FormWindowState.Maximized;
            this.MinimumSize = new Size(1080, 680);
            this.TopMost = false;
            this.KeyPreview = true;
            this.BackColor = Color.FromArgb(15, 23, 42);

            this.Deactivate += (s, e) =>
            {
                if (_isInternalDialogOpen || !_isExamActive) return;

                if ((DateTime.UtcNow - _lastFocusLostLog).TotalSeconds < 5) return;
                _lastFocusLostLog = DateTime.UtcNow;

                string activeWinTitle = GetActiveWindowTitle();
                UpdateFocusIndicator(false, activeWinTitle);
                RecordMonitoringEvent(
                    "MonitoringWindowSwitch",
                    $"Chế độ Monitoring trên lớp: Sinh viên chuyển sang cửa sổ khác ({activeWinTitle})");
            };

            this.Activated += (s, e) =>
            {
                UpdateFocusIndicator(true, "Cửa sổ bài làm IAS");
            };

            this.FormClosing += (s, e) =>
            {
                _monitorTimer?.Stop();
            };
        }

        private void InitializeComponent()
        {
            _topMonitorBar = new Panel
            {
                Dock = DockStyle.Top,
                Height = 44,
                BackColor = Color.FromArgb(15, 23, 42),
                Padding = new Padding(12, 6, 12, 6)
            };

            _lblModeStatus = new Label
            {
                Text = $"👁 MONITORING TRÊN LỚP | SV: {_activeStudentName} ({_activeStudentCode})",
                ForeColor = Color.FromArgb(56, 189, 248),
                Font = new Font("Segoe UI", 9F, FontStyle.Bold),
                AutoSize = true,
                Location = new Point(12, 12)
            };

            _lblFocusStatus = new Label
            {
                Text = "● Đang tập trung làm bài",
                ForeColor = Color.FromArgb(52, 211, 153),
                Font = new Font("Segoe UI", 8.5F, FontStyle.Regular),
                AutoSize = true,
                Location = new Point(375, 13)
            };

            _lblViolationBadge = new Label
            {
                Text = "Giám sát: 0 sự kiện",
                ForeColor = Color.FromArgb(251, 191, 36),
                BackColor = Color.FromArgb(30, 41, 59),
                Font = new Font("Segoe UI", 8.5F, FontStyle.Bold),
                AutoSize = true,
                Padding = new Padding(7, 3, 7, 3),
                Location = new Point(560, 10)
            };

            _topMonitorBar.Controls.Add(_lblModeStatus);
            _topMonitorBar.Controls.Add(_lblFocusStatus);
            _topMonitorBar.Controls.Add(_lblViolationBadge);

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(248, 250, 252)
            };

            this.Controls.Add(_webView);
            this.Controls.Add(_topMonitorBar);

            _ = InitializeWebViewAsync();
        }

        private async Task InitializeWebViewAsync()
        {
            try
            {
                string userDataFolder = Path.Combine(Path.GetTempPath(), "ICTU_Exam_WebView2_Profile");
                var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);

                await _webView!.EnsureCoreWebView2Async(env);

                var settings = _webView.CoreWebView2.Settings;
                settings.AreDevToolsEnabled = false;
                settings.AreDefaultContextMenusEnabled = false;
                settings.IsStatusBarEnabled = false;
                settings.AreBrowserAcceleratorKeysEnabled = true;
                settings.IsBuiltInErrorPageEnabled = false;

                _webView.CoreWebView2.NewWindowRequested += (s, e) =>
                {
                    e.Handled = true;
                };

                _webView.CoreWebView2.WebMessageReceived += HandleWebMessageReceived;

                string navUrl = _targetUrl.Contains("?")
                    ? $"{_targetUrl}&_t={DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}"
                    : $"{_targetUrl}?_t={DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
                _webView.CoreWebView2.Navigate(navUrl);
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, $"Lỗi khởi tạo chế độ Monitoring: {ex.Message}", "Lỗi hệ thống", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void SetupClassroomMonitoringTimer()
        {
            _monitorTimer = new System.Windows.Forms.Timer { Interval = 8000 };
            _monitorTimer.Tick += (s, e) =>
            {
                if (!_isExamActive) return;

                try
                {
                    IntPtr fg = GetForegroundWindow();
                    if (fg != IntPtr.Zero && fg != this.Handle)
                    {
                        string title = GetActiveWindowTitle();
                        UpdateFocusIndicator(false, title);
                    }
                    else
                    {
                        UpdateFocusIndicator(true, "Cửa sổ bài làm IAS");
                    }

                    var running = Process.GetProcesses();
                    foreach (var p in running)
                    {
                        string pName = p.ProcessName.ToLowerInvariant();
                        foreach (var watched in _monitoredProcesses)
                        {
                            if (pName.Contains(watched) && !_reportedProcesses.Contains(pName))
                            {
                                _reportedProcesses.Add(pName);
                                RecordMonitoringEvent(
                                    $"MonitoredProcess ({p.ProcessName})",
                                    $"Chế độ Monitoring phát hiện ứng dụng đang mở trong giờ kiểm tra trên lớp: {p.ProcessName}");
                            }
                        }
                    }
                }
                catch { }
            };
            _monitorTimer.Start();
        }

        private string GetActiveWindowTitle()
        {
            try
            {
                IntPtr handle = GetForegroundWindow();
                if (handle == IntPtr.Zero) return "Không xác định";
                var sb = new StringBuilder(256);
                if (GetWindowText(handle, sb, 256) > 0)
                {
                    string t = sb.ToString().Trim();
                    return string.IsNullOrEmpty(t) ? "Ứng dụng ngoài" : t;
                }
            }
            catch { }
            return "Ứng dụng ngoài";
        }

        private void UpdateFocusIndicator(bool isFocused, string windowName)
        {
            if (this.InvokeRequired)
            {
                this.Invoke(new Action(() => UpdateFocusIndicator(isFocused, windowName)));
                return;
            }

            if (isFocused)
            {
                _lblFocusStatus.Text = "● Đang tập trung làm bài";
                _lblFocusStatus.ForeColor = Color.FromArgb(52, 211, 153);
            }
            else
            {
                string shortTitle = windowName.Length > 24 ? windowName.Substring(0, 24) + "..." : windowName;
                _lblFocusStatus.Text = $"⚠ Rời cửa sổ ({shortTitle})";
                _lblFocusStatus.ForeColor = Color.FromArgb(251, 113, 133);
            }
        }

        public async void RecordMonitoringEvent(string type, string details)
        {
            _monitoringLogCount++;
            if (this.IsHandleCreated)
            {
                this.BeginInvoke(new Action(() =>
                {
                    _lblViolationBadge.Text = $"Giám sát: {_monitoringLogCount} sự kiện";
                }));
            }

            try
            {
                if (_webView != null && _webView.CoreWebView2 != null)
                {
                    string jsonMsg = JsonSerializer.Serialize(new
                    {
                        eventType = "nativeViolation",
                        violationCount = _monitoringLogCount,
                        type = type,
                        details = details,
                        mode = "monitoring"
                    });
                    _webView.CoreWebView2.PostWebMessageAsJson(jsonMsg);
                }
            }
            catch { }

            await _api.LogViolationAsync(_activeSessionId, _activeStudentCode, _activeStudentName, type, details);
        }

        private void HandleWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                string raw = e.TryGetWebMessageAsString();
                if (string.IsNullOrEmpty(raw)) return;

                using var doc = JsonDocument.Parse(raw);
                if (!doc.RootElement.TryGetProperty("action", out var actionElem)) return;

                string action = actionElem.GetString() ?? "";
                if (action == "exit")
                {
                    _monitorTimer?.Stop();
                    this.Close();
                }
                else if (action == "examStarted")
                {
                    if (doc.RootElement.TryGetProperty("sessionId", out var sidElem) && sidElem.TryGetInt32(out int sid))
                        _activeSessionId = sid;
                    if (doc.RootElement.TryGetProperty("studentCode", out var scElem))
                        _activeStudentCode = scElem.GetString() ?? _activeStudentCode;
                    if (doc.RootElement.TryGetProperty("studentName", out var snElem))
                        _activeStudentName = snElem.GetString() ?? _activeStudentName;

                    string examCategory = doc.RootElement.TryGetProperty("examCategory", out var catEl) ? (catEl.GetString() ?? "") : "";
                    string examMode = doc.RootElement.TryGetProperty("examMode", out var modeEl) ? (modeEl.GetString() ?? "monitoring") : "monitoring";

                    if (string.Equals(examCategory, "regular", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(examCategory, "homework", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(examMode, "kiosk", StringComparison.OrdinalIgnoreCase))
                    {
                        SwitchToKioskForm(forceForHomework: string.Equals(examCategory, "regular", StringComparison.OrdinalIgnoreCase));
                        return;
                    }

                    _isExamActive = true;
                    _monitoringLogCount = 0;
                    _lblModeStatus.Text = $"👁 MONITORING TRÊN LỚP (ĐANG THI) | SV: {_activeStudentName} ({_activeStudentCode})";
                    _lblViolationBadge.Text = "Giám sát: 0 sự kiện";
                }
                else if (action == "examEnded")
                {
                    _activeSessionId = 0;
                    _isExamActive = false;
                    _lblModeStatus.Text = $"👁 MONITORING TRÊN LỚP | SV: {_activeStudentName} ({_activeStudentCode})";
                }
                else if (action == "switchExamExecutionMode")
                {
                    string targetMode = doc.RootElement.TryGetProperty("targetMode", out var tmEl) ? (tmEl.GetString() ?? "") : "";
                    bool isHomework = doc.RootElement.TryGetProperty("isHomework", out var hwEl) && hwEl.GetBoolean();
                    if (string.Equals(targetMode, "kiosk", StringComparison.OrdinalIgnoreCase) || isHomework)
                    {
                        SwitchToKioskForm(forceForHomework: isHomework);
                    }
                }
            }
            catch { }
        }

        public void SwitchToKioskForm(bool forceForHomework)
        {
            if (_isSwitchingToKiosk) return;
            _isSwitchingToKiosk = true;

            _monitorTimer?.Stop();

            string kioskUrl = _targetUrl.Replace("examMode=monitoring", "examMode=kiosk", StringComparison.OrdinalIgnoreCase);
            if (!kioskUrl.Contains("examMode=", StringComparison.OrdinalIgnoreCase))
            {
                string sep = kioskUrl.Contains("?") ? "&" : "?";
                kioskUrl = $"{kioskUrl}{sep}examMode=kiosk";
            }

            if (forceForHomework)
            {
                MessageBox.Show(
                    this,
                    "Đối với Bài tập về nhà / Kiểm tra ở nhà, hệ thống không bật chống gian lận để sinh viên tự nhập tay đáp án và vấn đáp với AI.",
                    "Chế độ Làm bài ở nhà",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
            }

            this.Hide();
            var kioskForm = new ExamKioskForm(kioskUrl, _activeStudentCode, _activeStudentName);
            kioskForm.FormClosed += (s, args) => this.Close();
            kioskForm.Show();
        }
    }
}
