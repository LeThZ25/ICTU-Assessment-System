using System;

namespace student_desktop_app
{
    public sealed record ExamModeTransition(bool ShouldLockKiosk, bool ShouldRunMonitoring);

    /// <summary>
    /// Điều phối trạng thái phiên thi và kiểm tra origin cho WebView2 xuyên suốt một phiên làm việc.
    /// </summary>
    public sealed class ExamSessionCoordinator
    {
        public int ActiveSessionId { get; private set; }
        public string ActiveStudentCode { get; private set; } = "";
        public string ActiveStudentName { get; private set; } = "";
        public bool IsExamSecurityActive { get; private set; }
        public bool IsMonitoringActive { get; private set; }

        public static bool IsTrustedOrigin(Uri? expectedPortalUri, string? sourceUrl)
        {
            if (expectedPortalUri == null || string.IsNullOrWhiteSpace(sourceUrl))
            {
                return false;
            }

            if (!Uri.TryCreate(sourceUrl, UriKind.Absolute, out var sourceUri))
            {
                return false;
            }

            return string.Equals(expectedPortalUri.Scheme, sourceUri.Scheme, StringComparison.OrdinalIgnoreCase)
                && string.Equals(expectedPortalUri.Host, sourceUri.Host, StringComparison.OrdinalIgnoreCase)
                && expectedPortalUri.Port == sourceUri.Port;
        }

        public void UpdateStudentIdentity(string? studentCode, string? studentName)
        {
            if (!string.IsNullOrWhiteSpace(studentCode))
            {
                ActiveStudentCode = studentCode.Trim();
            }

            if (!string.IsNullOrWhiteSpace(studentName))
            {
                ActiveStudentName = studentName.Trim();
            }
        }

        public ExamModeTransition HandleExamStarted(
            int sessionId,
            string? studentCode,
            string? studentName,
            string? examMode,
            string? examCategory)
        {
            UpdateStudentIdentity(studentCode, studentName);

            if (sessionId <= 0)
            {
                ActiveSessionId = 0;
                IsExamSecurityActive = false;
                IsMonitoringActive = false;
                return new ExamModeTransition(false, false);
            }

            ActiveSessionId = sessionId;

            bool isHomework = string.Equals(examCategory, "regular", StringComparison.OrdinalIgnoreCase)
                           || string.Equals(examCategory, "homework", StringComparison.OrdinalIgnoreCase);

            if (isHomework)
            {
                IsExamSecurityActive = false;
                IsMonitoringActive = false;
                return new ExamModeTransition(false, false);
            }

            if (string.Equals(examMode, "monitoring", StringComparison.OrdinalIgnoreCase))
            {
                IsExamSecurityActive = false;
                IsMonitoringActive = true;
                return new ExamModeTransition(false, true);
            }

            IsExamSecurityActive = true;
            IsMonitoringActive = true;
            return new ExamModeTransition(true, true);
        }

        public ExamModeTransition HandleExamEnded()
        {
            ActiveSessionId = 0;
            IsExamSecurityActive = false;
            IsMonitoringActive = false;
            return new ExamModeTransition(false, false);
        }

        /// <summary>
        /// Không chấp nhận PIN cứng cục bộ để mở khóa ca thi Kiosk.
        /// Việc thoát khẩn cấp trong ca thi cần lệnh có chữ ký/xác thực từ backend.
        /// </summary>
        public bool CanUnlockWithLocalPin(string? pin)
        {
            if (!IsExamSecurityActive || ActiveSessionId <= 0)
            {
                return true;
            }

            return false;
        }
    }
}
