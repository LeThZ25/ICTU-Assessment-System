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

            string serverUrl = "http://localhost:5000/student_web.html?mode=desktop_kiosk";

            foreach (var arg in args)
            {
                if (arg.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || arg.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                {
                    serverUrl = arg;
                }
            }

            // Server session / SSO is the single source of student identity.
            Application.Run(new ExamKioskForm(serverUrl));
        }
    }
}
