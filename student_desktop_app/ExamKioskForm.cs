using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace student_desktop_app
{
    public class ExamKioskForm : Form
    {
        private WebView2? _webView;
        private Panel? _fallbackPanel;
        private TextBox? _txtServerUrl;
        private Label? _lblFallbackStatus;
        private Button? _btnRetry;

        private System.Windows.Forms.Timer? _processScanTimer;
        private readonly HashSet<string> _reportedProcesses = new();
        private readonly string[] _blacklistedProcesses = new[] { "anydesk", "teamviewer", "ultraviewer", "discord", "obs64" };

        private int _violationCount = 0;
        private int _activeSessionId = 0;
        private string _activeStudentCode = "";
        private string _activeStudentName = "";
        private bool _isExamSecurityActive = false;
        private bool _isMonitoringOnlyActive = false;
        private bool _isInternalDialogOpen = false;
        private bool _isFormFullyLoaded = false;
        private DateTime _lastDeactivateViolation = DateTime.MinValue;

        private readonly ApiClient _api;
        private readonly ExamSessionCoordinator _coordinator = new();
        private Uri? _expectedPortalUri;
        private string _targetUrl;

        // Win32 Low-Level Keyboard Hook
        private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);
        private static LowLevelKeyboardProc? _hookProc;
        private static IntPtr _hookId = IntPtr.Zero;
        private const int WH_KEYBOARD_LL = 13;
        private const int WM_KEYDOWN = 0x0100;
        private const int WM_SYSKEYDOWN = 0x0104;

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        private static ExamKioskForm? _currentInstance;

        public ExamKioskForm(
            string serverUrl = $"{AppConfig.BackendBaseUrl}/student_web.html?mode=desktop_kiosk",
            string backendBaseUrl = AppConfig.BackendBaseUrl,
            string studentCode = "",
            string studentName = "")
        {
            _targetUrl = serverUrl;
            Uri.TryCreate(_targetUrl, UriKind.Absolute, out _expectedPortalUri);

            _activeStudentCode = studentCode?.Trim() ?? "";
            _activeStudentName = studentName?.Trim() ?? "";
            _coordinator.UpdateStudentIdentity(_activeStudentCode, _activeStudentName);

            string resolvedBaseUrl = string.IsNullOrWhiteSpace(backendBaseUrl)
                ? (_expectedPortalUri?.GetLeftPart(UriPartial.Authority) ?? AppConfig.BackendBaseUrl)
                : backendBaseUrl;
            _api = new ApiClient(resolvedBaseUrl);

            ConfigureKioskWindow();
            InitializeComponent();
            SetupKeyboardHook();
            SetupProcessScanner();
        }

        public ExamKioskForm(string serverUrl, string studentCode, string studentName)
            : this(serverUrl, AppConfig.BackendBaseUrl, studentCode, studentName)
        {
        }

        private void ConfigureKioskWindow()
        {
            // Khởi đầu ở chế độ cửa sổ bình thường khi xem Bảng tin / Thời khóa biểu / Hồ sơ.
            // Chỉ bật Fullscreen không viền + Anti-Cheat khi sinh viên bấm vào chức năng Kiểm tra / Thi.
            this.FormBorderStyle = FormBorderStyle.Sizable;
            this.WindowState = FormWindowState.Maximized;
            this.TopMost = false;
            this.KeyPreview = true;
            this.BackColor = Color.FromArgb(0, 51, 102);
            this.Text = "IAS - ICTU Assessment System";

            this.Shown += (s, e) => { _isFormFullyLoaded = true; };

            this.Deactivate += (s, e) =>
            {
                if (!_isFormFullyLoaded || _isInternalDialogOpen) return;
                if (!_isExamSecurityActive && !_isMonitoringOnlyActive) return;

                try
                {
                    IntPtr fgWindow = GetForegroundWindow();
                    if (fgWindow == this.Handle || Form.ActiveForm == this)
                        return;
                }
                catch { }

                if ((DateTime.UtcNow - _lastDeactivateViolation).TotalSeconds < 6) return;
                _lastDeactivateViolation = DateTime.UtcNow;

                string reason = _isExamSecurityActive
                    ? "Thí sinh mất tiêu điểm cửa sổ trong chế độ kiểm tra an toàn"
                    : "Thí sinh chuyển sang cửa sổ khác trong chế độ Monitoring";
                TriggerViolation("WindowDeactivated (Alt+Tab)", reason);
            };

            this.FormClosing += (s, e) =>
            {
                _coordinator.HandleExamEnded();
                _isExamSecurityActive = false;
                _isMonitoringOnlyActive = false;
                CleanupTimersAndHook();
            };
        }

        private void SetExamSecurityMode(bool enable)
        {
            if (this.InvokeRequired)
            {
                this.Invoke(new Action(() => SetExamSecurityMode(enable)));
                return;
            }

            _isExamSecurityActive = enable;
            if (enable)
            {
                this.Text = "Phòng Thi An Toàn - Chế Độ Khóa Màn Hình & Chống Gian Lận";
                this.WindowState = FormWindowState.Normal;
                this.FormBorderStyle = FormBorderStyle.None;
                this.TopMost = true;
                this.WindowState = FormWindowState.Maximized;
                _processScanTimer?.Start();
            }
            else
            {
                this.Text = "IAS - ICTU Assessment System";
                _processScanTimer?.Stop();
                this.TopMost = false;
                this.FormBorderStyle = FormBorderStyle.Sizable;
            }
        }

        private void InitializeComponent()
        {
            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(248, 250, 252)
            };
            this.Controls.Add(_webView);

            BuildFallbackPanel();
            _ = InitializeWebViewAsync();
        }

        private void BuildFallbackPanel()
        {
            _fallbackPanel = new Panel
            {
                Dock = DockStyle.Fill,
                BackColor = Color.FromArgb(0, 51, 102),
                Visible = false
            };

            var centerCard = new Panel
            {
                Width = 520,
                Height = 360,
                BackColor = Color.White,
                Padding = new Padding(30)
            };
            centerCard.Location = new Point((this.ClientSize.Width - centerCard.Width) / 2, (this.ClientSize.Height - centerCard.Height) / 2);

            _fallbackPanel.Resize += (s, e) =>
            {
                centerCard.Location = new Point((_fallbackPanel.Width - centerCard.Width) / 2, (_fallbackPanel.Height - centerCard.Height) / 2);
            };

            var picLogo = new PictureBox
            {
                Size = new Size(64, 64),
                SizeMode = PictureBoxSizeMode.Zoom,
                Location = new Point((centerCard.Width - 64) / 2, 20),
                BackColor = Color.Transparent
            };
            if (File.Exists("ictu_logo.png"))
            {
                picLogo.Image = Image.FromFile("ictu_logo.png");
            }

            var lblTitle = new Label
            {
                Text = "HỆ THỐNG HỌC TẬP & KHẢO THÍ THÔNG MINH",
                Font = new Font("Segoe UI", 12F, FontStyle.Bold),
                ForeColor = Color.FromArgb(0, 51, 102),
                TextAlign = ContentAlignment.MiddleCenter,
                Location = new Point(10, 95),
                Size = new Size(500, 30)
            };

            _lblFallbackStatus = new Label
            {
                Text = "Chưa kết nối được tới máy chủ khảo thí.\nVui lòng kiểm tra kết nối mạng hoặc địa chỉ máy chủ.",
                Font = new Font("Segoe UI", 9F),
                ForeColor = Color.FromArgb(100, 116, 139),
                TextAlign = ContentAlignment.MiddleCenter,
                Location = new Point(10, 130),
                Size = new Size(500, 40)
            };

            var lblUrl = new Label
            {
                Text = "Địa chỉ máy chủ (Server URL):",
                Font = new Font("Segoe UI", 8.5F, FontStyle.Bold),
                ForeColor = Color.FromArgb(51, 65, 85),
                Location = new Point(40, 185),
                AutoSize = true
            };

            _txtServerUrl = new TextBox
            {
                Text = _targetUrl,
                Font = new Font("Segoe UI", 9.5F),
                Location = new Point(40, 210),
                Size = new Size(440, 32)
            };

            _btnRetry = new Button
            {
                Text = "KẾT NỐI LẠI HỆ THỐNG LMS",
                Font = new Font("Segoe UI", 10F, FontStyle.Bold),
                ForeColor = Color.White,
                BackColor = Color.FromArgb(0, 74, 153),
                FlatStyle = FlatStyle.Flat,
                Location = new Point(40, 260),
                Size = new Size(440, 42),
                Cursor = Cursors.Hand
            };
            _btnRetry.FlatAppearance.BorderSize = 0;
            _btnRetry.Click += async (s, e) =>
            {
                _targetUrl = _txtServerUrl.Text.Trim();
                Uri.TryCreate(_targetUrl, UriKind.Absolute, out _expectedPortalUri);
                _lblFallbackStatus.Text = "Đang kết nối lại tới máy chủ...";
                _lblFallbackStatus.ForeColor = Color.FromArgb(0, 74, 153);
                _btnRetry.Enabled = false;

                await Task.Delay(500);
                if (_webView != null && _webView.CoreWebView2 != null)
                {
                    string navUrl = _targetUrl.Contains("?")
                    ? $"{_targetUrl}&_t={DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}"
                    : $"{_targetUrl}?_t={DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
                _webView.CoreWebView2.Navigate(navUrl);
                }
                else
                {
                    await InitializeWebViewAsync();
                }
                _btnRetry.Enabled = true;
            };

            centerCard.Controls.Add(picLogo);
            centerCard.Controls.Add(lblTitle);
            centerCard.Controls.Add(_lblFallbackStatus);
            centerCard.Controls.Add(lblUrl);
            centerCard.Controls.Add(_txtServerUrl);
            centerCard.Controls.Add(_btnRetry);

            _fallbackPanel.Controls.Add(centerCard);
            this.Controls.Add(_fallbackPanel);
        }

        private async Task InitializeWebViewAsync()
        {
            try
            {
                // Create custom user data folder in Temp to isolate exam session
                string userDataFolder = Path.Combine(Path.GetTempPath(), "ICTU_Exam_WebView2_Profile");
                var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);

                await _webView!.EnsureCoreWebView2Async(env);

                // Security Hardening: Lockdown browser settings
                var settings = _webView.CoreWebView2.Settings;
                settings.AreDevToolsEnabled = false;               // Block F12 / Inspect
                settings.AreDefaultContextMenusEnabled = false;     // Block right-click context menu
                settings.IsStatusBarEnabled = false;                // Hide bottom url status
                settings.AreBrowserAcceleratorKeysEnabled = true;   // Allow F5 reload in normal study mode (blocked by HookCallback in Exam mode)
                settings.IsBuiltInErrorPageEnabled = false;

                try
                {
                    await _webView.CoreWebView2.CallDevToolsProtocolMethodAsync("Network.enable", "{}");
                    await _webView.CoreWebView2.CallDevToolsProtocolMethodAsync("Network.setCacheDisabled", "{\"cacheDisabled\":true}");
                }
                catch { }

                // Block any external popups / new window attempts
                _webView.CoreWebView2.NewWindowRequested += (s, e) =>
                {
                    e.Handled = true; // Block opening outside windows
                };

                // Bridge communication from Web to Native C#
                _webView.CoreWebView2.WebMessageReceived += HandleWebMessageReceived;

                _webView.NavigationCompleted += async (s, e) =>
                {
                    if (e.IsSuccess)
                    {
                        if (_fallbackPanel != null) _fallbackPanel.Visible = false;
                        _webView.Visible = true;
                        await SyncStudentIdentityFromBackendSessionAsync();
                    }
                    else
                    {
                        _coordinator.HandleExamEnded();
                        _activeSessionId = 0;
                        _isMonitoringOnlyActive = false;
                        SetExamSecurityMode(false);
                        ShowFallbackScreen($"Không thể tải cổng LMS: {e.WebErrorStatus}. Vui lòng kiểm tra kết nối tới máy chủ {_expectedPortalUri?.Host ?? AppConfig.BackendBaseUrl}.");
                    }
                };

                string navUrl = _targetUrl.Contains("?")
                    ? $"{_targetUrl}&_t={DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}"
                    : $"{_targetUrl}?_t={DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
                _webView.CoreWebView2.Navigate(navUrl);
            }
            catch (Exception ex)
            {
                ShowFallbackScreen($"Lỗi khởi tạo nhân trình duyệt: {ex.Message}");
            }
        }

        private void ShowFallbackScreen(string msg)
        {
            if (_lblFallbackStatus != null)
            {
                _lblFallbackStatus.Text = msg;
                _lblFallbackStatus.ForeColor = Color.FromArgb(225, 29, 72);
            }
            if (_webView != null) _webView.Visible = false;
            if (_fallbackPanel != null) _fallbackPanel.Visible = true;
        }

        private void HandleWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                string? sourceUrl = e.Source;
                if (string.IsNullOrWhiteSpace(sourceUrl))
                {
                    sourceUrl = _webView?.Source?.ToString();
                }

                if (!ExamSessionCoordinator.IsTrustedOrigin(_expectedPortalUri, sourceUrl))
                {
                    return;
                }

                string raw = e.TryGetWebMessageAsString();
                if (string.IsNullOrEmpty(raw)) return;

                using var doc = JsonDocument.Parse(raw);
                if (doc.RootElement.TryGetProperty("action", out var actionElem))
                {
                    string action = actionElem.GetString() ?? "";
                    if (action == "exit")
                    {
                        _coordinator.HandleExamEnded();
                        _activeSessionId = 0;
                        _isMonitoringOnlyActive = false;
                        SetExamSecurityMode(false);
                        CleanupTimersAndHook();
                        this.Close();
                    }
                    else if (action == "proctorExit")
                    {
                        HandleProctorExit();
                    }
                    else if (action == "enableExamMode")
                    {
                        // Chỉ khóa khi đã có phiên thi Kiosk hợp lệ do backend xác nhận qua examStarted
                        if (_coordinator.IsExamSecurityActive && _coordinator.ActiveSessionId > 0)
                        {
                            SetExamSecurityMode(true);
                        }
                    }
                    else if (action == "disableExamMode")
                    {
                        if (_coordinator.ActiveSessionId == 0)
                        {
                            _isMonitoringOnlyActive = false;
                            SetExamSecurityMode(false);
                        }
                    }
                    else if (action == "examStarted")
                    {
                        int sid = doc.RootElement.TryGetProperty("sessionId", out var sidElem) && sidElem.TryGetInt32(out int parsedSid)
                            ? parsedSid
                            : 0;
                        string sc = doc.RootElement.TryGetProperty("studentCode", out var scElem) ? (scElem.GetString() ?? "") : "";
                        string sn = doc.RootElement.TryGetProperty("studentName", out var snElem) ? (snElem.GetString() ?? "") : "";
                        string examCategory = doc.RootElement.TryGetProperty("examCategory", out var catEl) ? (catEl.GetString() ?? "") : "";
                        string examMode = doc.RootElement.TryGetProperty("examMode", out var modeEl) ? (modeEl.GetString() ?? "kiosk") : "kiosk";

                        var transition = _coordinator.HandleExamStarted(sid, sc, sn, examMode, examCategory);
                        _activeSessionId = _coordinator.ActiveSessionId;
                        _activeStudentCode = _coordinator.ActiveStudentCode;
                        _activeStudentName = _coordinator.ActiveStudentName;
                        _violationCount = 0;

                        if (transition.ShouldLockKiosk)
                        {
                            _isMonitoringOnlyActive = false;
                            SetExamSecurityMode(true);
                        }
                        else if (transition.ShouldRunMonitoring)
                        {
                            // Monitoring: giữ nguyên WebView2 hiện tại, không khóa máy, vẫn giám sát sự kiện cho GV
                            _isMonitoringOnlyActive = true;
                            SetExamSecurityMode(false);
                            this.Text = $"IAS - Chế Độ Giám Sát (Monitoring) | Phiên #{_activeSessionId}";
                            _processScanTimer?.Start();
                        }
                        else
                        {
                            _isMonitoringOnlyActive = false;
                            SetExamSecurityMode(false);
                        }
                    }
                    else if (action == "examEnded")
                    {
                        _coordinator.HandleExamEnded();
                        _activeSessionId = 0;
                        _isMonitoringOnlyActive = false;
                        SetExamSecurityMode(false);
                    }
                }
            }
            catch { }
        }

        private async Task SyncStudentIdentityFromBackendSessionAsync()
        {
            if (_webView?.CoreWebView2 == null) return;
            try
            {
                string json = await _webView.CoreWebView2.ExecuteScriptAsync(@"
(async function() {
  try {
    const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = await res.json();
    return JSON.stringify(data);
  } catch { return null; }
})();");

                if (string.IsNullOrWhiteSpace(json) || json == "null") return;
                string? unescaped = JsonSerializer.Deserialize<string>(json);
                if (string.IsNullOrWhiteSpace(unescaped)) return;

                using var doc = JsonDocument.Parse(unescaped);
                var root = doc.RootElement;
                if (root.TryGetProperty("authenticated", out var authEl) && !authEl.GetBoolean())
                {
                    return;
                }

                string role = root.TryGetProperty("role", out var roleEl) ? (roleEl.GetString() ?? "") : "";
                if (!string.Equals(role, "Student", StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                string studentCode = root.TryGetProperty("studentCode", out var codeEl) ? (codeEl.GetString() ?? "") : "";
                string fullName = root.TryGetProperty("fullName", out var nameEl) ? (nameEl.GetString() ?? "") : "";
                _coordinator.UpdateStudentIdentity(studentCode, fullName);
                _activeStudentCode = _coordinator.ActiveStudentCode;
                _activeStudentName = _coordinator.ActiveStudentName;
            }
            catch { }
        }

        private void SetupKeyboardHook()
        {
            _currentInstance = this;
            _hookProc = HookCallback;
            using (var curProcess = Process.GetCurrentProcess())
            using (var curModule = curProcess.MainModule)
            {
                if (curModule != null)
                {
                    _hookId = SetWindowsHookEx(WH_KEYBOARD_LL, _hookProc, GetModuleHandle(curModule.ModuleName!), 0);
                }
            }
        }

        private void SetupProcessScanner()
        {
            _processScanTimer = new System.Windows.Forms.Timer { Interval = 10000 };
            _processScanTimer.Tick += (s, e) =>
            {
                if (!_isExamSecurityActive && !_isMonitoringOnlyActive) return;
                try
                {
                    var running = Process.GetProcesses();
                    foreach (var p in running)
                    {
                        string pName = p.ProcessName.ToLower();
                        foreach (var black in _blacklistedProcesses)
                        {
                            if (pName.Contains(black) && !_reportedProcesses.Contains(pName))
                            {
                                _reportedProcesses.Add(pName);
                                TriggerViolation($"BlacklistedProcess ({pName})", $"Phát hiện phần mềm chia sẻ màn hình/điều khiển từ xa: {p.ProcessName}");
                            }
                        }
                    }
                }
                catch { }
            };
        }

        private void CleanupTimersAndHook()
        {
            _processScanTimer?.Stop();
            if (_hookId != IntPtr.Zero)
            {
                UnhookWindowsHookEx(_hookId);
                _hookId = IntPtr.Zero;
            }
        }

        private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (_currentInstance != null && _currentInstance._isExamSecurityActive &&
                nCode >= 0 && (wParam == (IntPtr)WM_KEYDOWN || wParam == (IntPtr)WM_SYSKEYDOWN))
            {
                int vkCode = Marshal.ReadInt32(lParam);
                int flags = Marshal.ReadInt32(lParam, 8);
                bool altDown = (flags & 0x20) != 0;

                // Block Alt+Tab (9), Alt+Esc (27), Win (0x5B, 0x5C), Alt+F4 (0x73) only when in exam mode
                if ((vkCode == 9 && altDown) || (vkCode == 27 && altDown) || vkCode == 0x5B || vkCode == 0x5C || (vkCode == 0x73 && altDown))
                {
                    _currentInstance?.TriggerViolation("SystemKeyBlocked (Win/Alt+Tab)", "Chặn phím tắt chuyển màn hình hoặc thoát ứng dụng");
                    return (IntPtr)1; // Swallow key event
                }
            }
            return CallNextHookEx(_hookId, nCode, wParam, lParam);
        }

        public async void TriggerViolation(string type, string details)
        {
            if (_activeSessionId <= 0) return;

            _violationCount++;
            System.Media.SystemSounds.Beep.Play();

            bool sentViaWebView = false;
            try
            {
                if (_webView != null && _webView.CoreWebView2 != null)
                {
                    string jsonMsg = JsonSerializer.Serialize(new
                    {
                        eventType = "nativeViolation",
                        violationCount = _violationCount,
                        type = type,
                        details = details
                    });
                    _webView.CoreWebView2.PostWebMessageAsJson(jsonMsg);

                    string payloadJson = JsonSerializer.Serialize(new
                    {
                        sessionId = _activeSessionId,
                        studentCode = _activeStudentCode,
                        studentName = _activeStudentName,
                        violationType = type,
                        details = details
                    });
                    await _webView.CoreWebView2.ExecuteScriptAsync($@"
(function() {{
  fetch('/api/anticheat/log-violation', {{
    method: 'POST',
    credentials: 'same-origin',
    headers: {{ 'Content-Type': 'application/json' }},
    body: JSON.stringify({payloadJson})
  }}).catch(function() {{}});
}})();");
                    sentViaWebView = true;
                }
            }
            catch { }

            if (!sentViaWebView)
            {
                await _api.LogViolationAsync(_activeSessionId, _activeStudentCode, _activeStudentName, type, details);
            }
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            // Supervisor / Proctor Emergency Exit: Ctrl + Shift + F12
            if (keyData == (Keys.Control | Keys.Shift | Keys.F12))
            {
                HandleProctorExit();
                return true;
            }

            // Block Alt+F4 only when exam security is active
            if (_isExamSecurityActive && keyData == (Keys.Alt | Keys.F4))
            {
                TriggerViolation("Alt+F4 Attempt", "Cố tình đóng ứng dụng phòng thi");
                return true;
            }

            return base.ProcessCmdKey(ref msg, keyData);
        }

        private void HandleProctorExit()
        {
            if (_coordinator.CanUnlockWithLocalPin(null))
            {
                CleanupTimersAndHook();
                this.Close();
                return;
            }

            _isInternalDialogOpen = true;
            try
            {
                MessageBox.Show(
                    this,
                    "Không hỗ trợ mở khóa ca thi Kiosk bằng mã PIN cứng cục bộ.\nVui lòng hoàn tất nộp bài hoặc sử dụng cơ chế mở khóa có xác thực giám thị từ máy chủ.",
                    "Yêu cầu xác thực giám thị từ máy chủ",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information);
            }
            finally
            {
                _isInternalDialogOpen = false;
            }
        }
    }
}
