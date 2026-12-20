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
            Uri portal;
            try { portal = AppConfig.BuildPortal(args); }
            catch (ArgumentException error)
            {
                MessageBox.Show(error.Message, "ICTU Desktop");
                return;
            }
            Application.Run(new ExamKioskForm(portal.AbsoluteUri));
        }
    }
}