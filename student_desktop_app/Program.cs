using System;
using System.Windows.Forms;

namespace student_desktop_app
{
    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            ApplicationConfiguration.Initialize();

            var options = AppConfig.ResolveLaunchOptions(args);

            if (options.UseLegacyLoginForm)
            {
                // Chỉ dùng cho luồng phát triển legacy (--legacy)
                Application.Run(new LoginForm(options.PortalUrl, useLegacy: true));
                return;
            }

            // Mở thẳng cổng Sinh viên trong WebView2; danh tính & SSO do phiên backend quản lý
            Application.Run(new ExamKioskForm(options.PortalUrl, options.BackendBaseUrl));
        }
    }
}
