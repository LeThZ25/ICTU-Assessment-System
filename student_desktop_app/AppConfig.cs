using System;

namespace student_desktop_app
{
    public sealed record DesktopLaunchOptions(
        string BackendBaseUrl,
        string PortalUrl,
        bool UseLegacyLoginForm);

    public static class AppConfig
    {
        public const string AzureProductionBaseUrl = "https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net";
        public const string LocalDevelopmentBaseUrl = "http://localhost:5000";

        // Mặc định dùng Azure HTTPS; localhost chỉ dùng khi chạy cấu hình phát triển (--local)
        public const string BackendBaseUrl = AzureProductionBaseUrl;

        public static DesktopLaunchOptions ResolveLaunchOptions(string[]? args)
        {
            string baseUrl = AzureProductionBaseUrl;
            string? explicitPortalUrl = null;
            bool useLegacy = false;

            if (args != null)
            {
                foreach (var arg in args)
                {
                    if (string.IsNullOrWhiteSpace(arg)) continue;

                    if (arg.Equals("--legacy", StringComparison.OrdinalIgnoreCase))
                    {
                        useLegacy = true;
                    }
                    else if (arg.Equals("--local", StringComparison.OrdinalIgnoreCase))
                    {
                        baseUrl = LocalDevelopmentBaseUrl;
                    }
                    else if (Uri.TryCreate(arg, UriKind.Absolute, out var parsed) &&
                             (parsed.Scheme == Uri.UriSchemeHttps || parsed.Scheme == Uri.UriSchemeHttp))
                    {
                        explicitPortalUrl = arg;
                        baseUrl = parsed.GetLeftPart(UriPartial.Authority);
                    }
                }
            }

            string portalUrl = explicitPortalUrl ?? $"{baseUrl}/student_web.html?mode=desktop_kiosk";
            return new DesktopLaunchOptions(baseUrl, portalUrl, useLegacy);
        }
    }
}
