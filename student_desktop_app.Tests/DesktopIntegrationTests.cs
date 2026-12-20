using System;
using Xunit;
using student_desktop_app;

namespace student_desktop_app.Tests
{
    public class DesktopIntegrationTests
    {
        [Fact]
        public void ResolveLaunchOptions_DefaultsToAzureHttps_WithoutLoginFormOrUrlCredentials()
        {
            var options = AppConfig.ResolveLaunchOptions(Array.Empty<string>());

            Assert.StartsWith("https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net", options.BackendBaseUrl);
            Assert.Equal("https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net/student_web.html?mode=desktop_kiosk", options.PortalUrl);
            Assert.False(options.UseLegacyLoginForm);
            Assert.DoesNotContain("studentCode=", options.PortalUrl, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("loggedIn=", options.PortalUrl, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("syncPwd=", options.PortalUrl, StringComparison.OrdinalIgnoreCase);
        }

        [Fact]
        public void ResolveLaunchOptions_LocalFlag_UsesDevelopmentLocalhost()
        {
            var options = AppConfig.ResolveLaunchOptions(new[] { "--local" });

            Assert.Equal("http://localhost:5000", options.BackendBaseUrl);
            Assert.Equal("http://localhost:5000/student_web.html?mode=desktop_kiosk", options.PortalUrl);
            Assert.False(options.UseLegacyLoginForm);
        }

        [Fact]
        public void IsTrustedOrigin_AllowsConfiguredOriginAndRejectsOthers()
        {
            var configured = new Uri("https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net/student_web.html?mode=desktop_kiosk");

            Assert.True(ExamSessionCoordinator.IsTrustedOrigin(configured, "https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net/student_web.html"));
            Assert.False(ExamSessionCoordinator.IsTrustedOrigin(configured, "http://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net/student_web.html"));
            Assert.False(ExamSessionCoordinator.IsTrustedOrigin(configured, "https://evil.example.com/student_web.html"));
            Assert.False(ExamSessionCoordinator.IsTrustedOrigin(configured, ""));
        }

        [Fact]
        public void Coordinator_ExamStarted_KioskMode_LocksOnlyWithValidSession()
        {
            var coordinator = new ExamSessionCoordinator();

            var invalid = coordinator.HandleExamStarted(0, "SV01", "Test", "kiosk", "");
            Assert.False(invalid.ShouldLockKiosk);
            Assert.False(invalid.ShouldRunMonitoring);

            var valid = coordinator.HandleExamStarted(42, "SV01", "Test", "kiosk", "");
            Assert.True(valid.ShouldLockKiosk);
            Assert.True(valid.ShouldRunMonitoring);
            Assert.Equal(42, coordinator.ActiveSessionId);
        }

        [Fact]
        public void Coordinator_ExamStarted_MonitoringMode_DoesNotLockAndEnablesMonitoring()
        {
            var coordinator = new ExamSessionCoordinator();

            var state = coordinator.HandleExamStarted(55, "SV02", "Test SV", "monitoring", "");

            Assert.False(state.ShouldLockKiosk);
            Assert.True(state.ShouldRunMonitoring);
            Assert.Equal(55, coordinator.ActiveSessionId);
        }

        [Fact]
        public void Coordinator_ExamEnded_UnlocksAndResetsSession()
        {
            var coordinator = new ExamSessionCoordinator();
            coordinator.HandleExamStarted(77, "SV03", "Test SV", "kiosk", "");

            var ended = coordinator.HandleExamEnded();

            Assert.False(ended.ShouldLockKiosk);
            Assert.False(ended.ShouldRunMonitoring);
            Assert.Equal(0, coordinator.ActiveSessionId);
        }

        [Fact]
        public void Coordinator_ProctorExit_DoesNotAcceptHardcodedPin()
        {
            var coordinator = new ExamSessionCoordinator();
            coordinator.HandleExamStarted(88, "SV04", "Test SV", "kiosk", "");

            Assert.False(coordinator.CanUnlockWithLocalPin("ICTU2026"));
            Assert.False(coordinator.CanUnlockWithLocalPin("123456"));
        }
    }
}
