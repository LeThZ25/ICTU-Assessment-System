using System;

namespace student_desktop_app
{
    public static class AppConfig
    {
        public const string BackendBaseUrl = "https://ictu-lcms-cjbbhyeuhrhsguf3.japaneast-01.azurewebsites.net";
        public const string PortalPath = "/student_web.html";

        public static Uri BuildPortal(string[] args)
        {
            var origin = new Uri(BackendBaseUrl);
            if (args.Length == 2 && args[0] == "--local-qa" &&
                Uri.TryCreate(args[1], UriKind.Absolute, out var local) &&
                local.Scheme == Uri.UriSchemeHttp && local.Host == "127.0.0.1" &&
                local.UserInfo.Length == 0 && local.AbsolutePath == "/" &&
                local.Query.Length == 0 && local.Fragment.Length == 0)
                origin = local;
            else if (args.Length != 0)
                throw new ArgumentException("Use no arguments for Azure or --local-qa http://127.0.0.1:PORT for local QA.");

            return new UriBuilder(origin) { Path = PortalPath, Query = "mode=desktop_kiosk" }.Uri;
        }
    }
}