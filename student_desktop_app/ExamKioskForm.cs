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
        private Label? _connectionTitle;
        private Label? _lblFallbackStatus;
        private Button? _btnRetry;

        private System.Windows.Forms.Timer? _processScanTimer;
        private MonitoringAppWatcher? _appWatcher;
        private readonly HashSet<string> _reportedProcesses = new();
        private readonly string[] _blacklistedProcesses = new[] { "anydesk", "teamviewer", "ultraviewer", "discord", "obs64" };

        private int _violationCount = 0;
        private readonly ExamSessionCoordinator _sessions;
        private bool _isExamSecurityActive = false;
        private bool _isInternalDialogOpen = false;
        private bool _isFormFullyLoaded = false;
        private DateTime _lastDeactivateViolation = DateTime.MinValue;


        private readonly string _targetUrl;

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

        public ExamKioskForm(string serverUrl)
        {
            _targetUrl = serverUrl;
            _sessions = new ExamSessionCoordinator(new Uri(serverUrl));

            ConfigureKioskWindow();
            InitializeComponent();
            SetupProcessScanner();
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
                if (!_isFormFullyLoaded || _isInternalDialogOpen || !_isExamSecurityActive) return;

                try
                {
                    IntPtr fgWindow = GetForegroundWindow();
                    if (fgWindow == this.Handle || Form.ActiveForm == this)
                        return;
                }
                catch { }

                if ((DateTime.UtcNow - _lastDeactivateViolation).TotalSeconds < 6) return;
                _lastDeactivateViolation = DateTime.UtcNow;

                TriggerViolation("WindowDeactivated (Alt+Tab)", "Thí sinh mất tiêu điểm cửa sổ trong chế độ kiểm tra an toàn");
            };

            this.FormClosing += (s, e) =>
            {
                if (e.CloseReason == CloseReason.UserClosing && _sessions.BlockUserClose)
                {
                    e.Cancel = true;
                    return;
                }
                CleanupTimersAndHook();
                StopAppMonitoring();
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
                if (_hookId == IntPtr.Zero) SetupKeyboardHook();
                _processScanTimer?.Start();
            }
            else
            {
                this.Text = "IAS - ICTU Assessment System";
                CleanupTimersAndHook();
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
            var blue = Color.FromArgb(0, 79, 164);
            _fallbackPanel = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, AutoScroll = true };
            Controls.Add(_fallbackPanel);
            _fallbackPanel.BringToFront();

            var content = new Panel { BackColor = Color.White };
            _fallbackPanel.Controls.Add(content);
            Label Line(string text, float size, bool bold, Color color)
            {
                var label = new Label
                {
                    Text = text, Font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular),
                    ForeColor = color, TextAlign = ContentAlignment.MiddleCenter, UseMnemonic = false
                };
                content.Controls.Add(label);
                return label;
            }

            var logo = new PictureBox { SizeMode = PictureBoxSizeMode.Zoom, AccessibleName = "ICTU" };
            using (var stream = typeof(ExamKioskForm).Assembly.GetManifestResourceStream("ictu_logo.png"))
            {
                if (stream != null)
                {
                    using var image = Image.FromStream(stream);
                    logo.Image = new Bitmap(image);
                    logo.Disposed += (_, _) => logo.Image.Dispose();
                }
            }
            content.Controls.Add(logo);
            var brand = Line("ICTU   /   CỔNG SINH VIÊN", 10, true, blue);
            _connectionTitle = Line("Đang kết nối với ICTU…", 19, true, Color.FromArgb(15, 42, 76));
            _lblFallbackStatus = Line("Vui lòng chờ trong khi ứng dụng mở cổng sinh viên.", 11, false,
                Color.FromArgb(62, 83, 108));
            _btnRetry = new Button
            {
                Text = "Thử kết nối lại", ForeColor = Color.White, BackColor = blue,
                FlatStyle = FlatStyle.Flat, Font = new Font("Segoe UI", 11, FontStyle.Bold),
                Cursor = Cursors.Hand, Visible = false, TabIndex = 0
            };
            _btnRetry.FlatAppearance.BorderSize = 0;
            content.Controls.Add(_btnRetry);
            void Arrange()
            {
                int Px(int n) => LogicalToDeviceUnits(n);
                var width = Math.Max(Px(310), Math.Min(Px(530), ClientSize.Width - Px(40)));
                var height = Px(346);
                content.SetBounds(Math.Max(0, (ClientSize.Width - width) / 2),
                    Math.Max(0, (ClientSize.Height - height) / 2), width, height);
                logo.SetBounds((width - Px(76)) / 2, 0, Px(76), Px(76));
                brand.SetBounds(0, Px(90), width, Px(26));
                _connectionTitle.SetBounds(0, Px(120), width, Px(72));
                _lblFallbackStatus.SetBounds(0, Px(192), width, Px(82));
                _btnRetry.SetBounds((width - Px(220)) / 2, Px(290), Px(220), Px(48));
            }
            Resize += (_, _) => Arrange();
            DpiChanged += (_, _) => Arrange();
            Arrange();
            _btnRetry.Click += async (_, _) =>
            {
                _btnRetry.Visible = false;
                _connectionTitle.Text = "Đang kết nối lại…";
                _lblFallbackStatus.Text = "Vui lòng chờ trong khi ứng dụng mở cổng sinh viên.";
                if (_webView?.CoreWebView2 == null) await InitializeWebViewAsync();
                else _webView.CoreWebView2.Navigate(_targetUrl);
            };
        }

        private async Task InitializeWebViewAsync()
        {
            try
            {
                // Create custom user data folder in Temp to isolate exam session
                string userDataFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ICTU", new Uri(_targetUrl).IsLoopback ? "DesktopQATestProfile" : "DesktopPortalProfile");
                var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);

                await _webView!.EnsureCoreWebView2Async(env);

                _webView.CoreWebView2.Profile.PreferredColorScheme = CoreWebView2PreferredColorScheme.Light;
                // Older LCMS releases hard-code a dark sign-in panel, even in light mode.
                var portal = new Uri(_targetUrl).GetLeftPart(UriPartial.Path);
                await _webView.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync($$"""
                    if (window === window.top && location.origin + location.pathname === {{JsonSerializer.Serialize(portal)}}) {
                      document.addEventListener('DOMContentLoaded', () => {
                        if (document.documentElement.classList.contains('ictu-desktop')) return;
                        const style = document.createElement('style');
                        style.textContent = `
                          #accountSwitchModal {
                            color-scheme: light;
                            background: #f0f6fc !important;
                            overflow: auto;
                            align-items: safe center;
                          }
                          #accountSwitchModal > div {
                            margin: auto;
                            background: white;
                            border-color: #cad8e9;
                            box-shadow: 0 16px 50px #163c6917;
                          }
                          #accountSwitchModal h2 { color: #112e53 }
                          #accountSwitchModal :is(label,p) { color: #435976 }
                          #accountSwitchModal input {
                            background: white !important;
                            color: #112e53 !important;
                            border-color: #899eb7 !important;
                          }
                          #accountSwitchModal :is(a,button) {
                            background: #eef5ff;
                            color: #10447f;
                            border: 1px solid #becfe4;
                          }
                          #accountSwitchModal #studentPasswordForm button {
                            background: #0755ae;
                            color: white;
                            font-size: 14px;
                          }
                          #accountSwitchModal #studentPasswordForm button:hover { background: #063f87 }
                          #accountSwitchModal :focus-visible { outline: 3px solid #0755ae; outline-offset: 3px }
                          #accountSwitchModal #loginGateError { color: #952411; background: #fff1ee }
                          #demoStudentLogins { border-color: #cad8e9 }
                        `;
                        document.head.append(style);
                      }, {once:true});
                    }
                    """);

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
                _webView.CoreWebView2.NavigationStarting += (_, nav) =>
                {
                    nav.Cancel = !_sessions.IsPortalPage(nav.Uri);
                    if (!nav.Cancel && _appWatcher != null)
                    {
                        StopAppMonitoring();
                        _sessions.ResetMonitoringForNavigation();
                    }
                };
                _webView.CoreWebView2.ProcessFailed += (_, _) =>
                {
                    if (_appWatcher == null) return;
                    StopAppMonitoring();
                    _sessions.ResetMonitoringForNavigation();
                };
                _webView.CoreWebView2.WebMessageReceived += HandleWebMessageReceived;

                _webView.NavigationCompleted += (s, e) =>
                {
                    if (e.IsSuccess)
                    {
                        if (_fallbackPanel != null) _fallbackPanel.Visible = false;
                        _webView.Visible = true;
                    }
                    else
                    {
                        ShowFallbackScreen("Chưa kết nối được với ICTU",
                            "Kiểm tra kết nối mạng rồi thử lại. Nếu đang thi, hãy báo giám thị và kiểm tra trạng thái bài trước khi nộp lại.");
                    }
                };

                string navUrl = _targetUrl.Contains("?")
                    ? $"{_targetUrl}&_t={DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}"
                    : $"{_targetUrl}?_t={DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}";
                _webView.CoreWebView2.Navigate(navUrl);
            }
            catch (Exception)
            {
                ShowFallbackScreen("Không mở được cổng sinh viên",
                    "Thử kết nối lại. Nếu vẫn gặp lỗi, hãy nhờ cán bộ kỹ thuật kiểm tra Microsoft Edge WebView2 Runtime.");
            }
        }

        private void ShowFallbackScreen(string title, string message)
        {
            _connectionTitle!.Text = title;
            _lblFallbackStatus!.Text = message;
            _fallbackPanel!.Visible = true;
            _fallbackPanel.BringToFront();
            _btnRetry!.Visible = true;
            _btnRetry.Focus();
        }

        private void HandleWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                var message = e.TryGetWebMessageAsString();
                var decision = _sessions.Receive(e.Source, message);
                switch (decision)
                {
                    case Decision.Exit:
                        Close();
                        break;
                    case Decision.RequestProctor:
                        HandleProctorExit();
                        break;
                    case Decision.Kiosk:
                    case Decision.Monitoring:
                        _violationCount = 0;
                        _reportedProcesses.Clear();
                        SetExamSecurityMode(decision == Decision.Kiosk);
                        if (decision == Decision.Monitoring)
                        {
                            Text = "IAS - ICTU Assessment System [Monitoring]";
                            StartAppMonitoring(message);
                        }
                        break;
                    case Decision.End:
                        StopAppMonitoring();
                        SetExamSecurityMode(false);
                        break;
                }
            }
            catch (JsonException) { }
            catch (InvalidOperationException) { }
            catch (ArgumentException) { }
        }


        private void StartAppMonitoring(string message)
        {
            StopAppMonitoring();
            using var document = JsonDocument.Parse(message);
            var root = document.RootElement;
            if (!root.TryGetProperty("sessionId", out var id) || !id.TryGetInt32(out var sessionId) ||
                !root.TryGetProperty("monitoringPolicy", out var policy) || policy.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("monitoringRemainingMs", out var expires) || !expires.TryGetInt32(out var remainingMs) ||
                remainingMs <= 0 || remainingMs > 24 * 60 * 60 * 1000)
                return;

            var config = backend_api.Models.MonitoringAppPolicy.FromJson(policy.GetRawText());
            if (config == null) return;
            _appWatcher = new MonitoringAppWatcher(this, config, remainingMs, (eventType, app) =>
                SendAppMonitoringMessage(new { eventType, sessionId, app }), () =>
                SendAppMonitoringMessage(new { eventType = "monitoringPolicyState", sessionId, active = false }));
            SendAppMonitoringMessage(new { eventType = "monitoringPolicyState", sessionId, active = true });
        }

        private void SendAppMonitoringMessage(object payload)
        {
            if (_webView?.CoreWebView2 is { } web && _sessions.IsPortalPage(web.Source))
                web.PostWebMessageAsJson(JsonSerializer.Serialize(payload));
        }

        private void StopAppMonitoring()
        {
            _appWatcher?.Dispose();
            _appWatcher = null;
        }

        private static void SaveLocalStudentPassword(string studentCode, string newPassword)
        {
            try
            {
                string filePath = Path.Combine(Path.GetTempPath(), "ICTU_Student_Passwords.json");
                Dictionary<string, string> map = new(StringComparer.OrdinalIgnoreCase);
                if (File.Exists(filePath))
                {
                    string raw = File.ReadAllText(filePath);
                    var existing = JsonSerializer.Deserialize<Dictionary<string, string>>(raw);
                    if (existing != null)
                    {
                        foreach (var kv in existing) map[kv.Key] = kv.Value;
                    }
                }
                map[studentCode] = newPassword;
                File.WriteAllText(filePath, JsonSerializer.Serialize(map));
            }
            catch { }
        }

        public void SwitchToMonitoringForm()
        {
            CleanupTimersAndHook();

            string monitorUrl = _targetUrl;
            if (monitorUrl.Contains("examMode=kiosk", StringComparison.OrdinalIgnoreCase))
            {
                monitorUrl = monitorUrl.Replace("examMode=kiosk", "examMode=monitoring", StringComparison.OrdinalIgnoreCase);
            }
            else if (!monitorUrl.Contains("examMode=", StringComparison.OrdinalIgnoreCase))
            {
                string sep = monitorUrl.Contains("?") ? "&" : "?";
                monitorUrl = $"{monitorUrl}{sep}examMode=monitoring";
            }

            this.Hide();
            var monitoringForm = new ExamMonitoringForm(monitorUrl, _activeStudentCode, _activeStudentName, _activeSessionId);
            monitoringForm.FormClosed += (s, args) => this.Close();
            monitoringForm.Show();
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
                if (!_isExamSecurityActive) return;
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
            _violationCount++;
            System.Media.SystemSounds.Beep.Play();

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
                }
            }
            catch { }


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
            if (!_isExamSecurityActive) return;
            _isInternalDialogOpen = true;
            try
            {
                MessageBox.Show(this,
                    "Giám thị cần thu bài từ màn hình giám sát của hệ thống. Ứng dụng sẽ mở khóa sau khi nhận xác nhận từ máy chủ.",
                    "Yêu cầu giám thị", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            finally
            {
                _isInternalDialogOpen = false;
            }
        }
    }
}
