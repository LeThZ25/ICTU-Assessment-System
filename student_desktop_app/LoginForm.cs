using System;
using System.Windows.Forms;

namespace student_desktop_app;

// Kept as a source-level compatibility marker; the application authenticates only in WebView2.
[Obsolete("Use the Student portal hosted by ExamKioskForm. Local credentials are not supported.")]
public sealed class LoginForm : Form
{
    public LoginForm(string? serverUrl = null, bool useLegacy = false)
    {
        throw new NotSupportedException("Use the signed-in backend Student portal in WebView2.");
    }
}