using System.Text.Json.Serialization;
using backend_api.Data;
using backend_api.Hubs;
using backend_api.Services;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Authentication;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.RateLimiting;
using System.Threading.RateLimiting;

// Database maintenance runs without starting a web server or opening the live DB.
if (args.Length >= 1 && args[0] is "--db-backup" or "--db-restore")
{
    if (args[0] == "--db-backup" && args.Length == 3)
    {
        SqliteDatabaseMaintenance.Backup(args[1], args[2]);
        Console.WriteLine($"Verified SQLite backup: {Path.GetFullPath(args[2])}");
        return;
    }
    if (args[0] == "--db-restore" && (args.Length == 3 || (args.Length == 4 && args[3] == "--overwrite")))
    {
        var preserved = SqliteDatabaseMaintenance.Restore(args[1], args[2], args.Length == 4);
        Console.WriteLine($"Verified SQLite restore: {Path.GetFullPath(args[2])}");
        if (preserved != null) Console.WriteLine($"Previous database preserved: {preserved}");
        return;
    }
    throw new ArgumentException("Usage: --db-backup <database.db> <backup.db> | --db-restore <backup.db> <database.db> [--overwrite]");
}

var builder = WebApplication.CreateBuilder(args);

// Add Database Context (SQLite)
var configuredDbPath = builder.Configuration["Database:Path"];
var dbPath = Path.GetFullPath(string.IsNullOrWhiteSpace(configuredDbPath) ? "ictu_exam.db" : configuredDbPath,
    AppContext.BaseDirectory);
var sqliteConnectionString = new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder
{
    DataSource = dbPath,
    DefaultTimeout = 30,
    ForeignKeys = true
}.ToString();
builder.Services.AddDbContext<ApplicationDbContext>(options =>
    options.UseSqlite(sqliteConnectionString));

// Add AI Service Client
builder.Services.AddHttpClient<IAiServiceClient, AiServiceClient>();

// Add SignalR
builder.Services.AddSignalR();

// Add MemoryCache for Rubric drafts (LCMS Section 8)
builder.Services.AddMemoryCache();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("password-login", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ => new FixedWindowRateLimiterOptions
        { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "ICTU.Auth.Session";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
            ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromHours(4);
        options.Events.OnRedirectToLogin = context => { context.Response.StatusCode = 401; return Task.CompletedTask; };
        options.Events.OnRedirectToAccessDenied = context => { context.Response.StatusCode = 403; return Task.CompletedTask; };
        options.Events.OnValidatePrincipal = async context =>
        {
            var idText = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
            var email = context.Principal?.FindFirstValue(ClaimTypes.Email);
            var role = context.Principal?.FindFirstValue(ClaimTypes.Role);
            var passwordVersion = context.Principal?.FindFirstValue("PasswordVersion");
            var db = context.HttpContext.RequestServices.GetRequiredService<ApplicationDbContext>();
            if (!int.TryParse(idText, out var id) || string.IsNullOrWhiteSpace(email) ||
                !await db.Users.AsNoTracking().AnyAsync(u => u.Id == id && u.IsActive &&
                    u.Email == email && u.Role == role &&
                    (passwordVersion == null || u.PasswordVersion == passwordVersion)))
            {
                context.RejectPrincipal();
                await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            }
        };
    })
    .AddOpenIdConnect("Google", options =>
    {
        options.Authority = "https://accounts.google.com";
        options.ClientId = builder.Configuration["Authentication:Google:ClientId"] ?? "not-configured";
        options.ClientSecret = builder.Configuration["Authentication:Google:ClientSecret"] ?? "not-configured";
        options.CallbackPath = "/signin-google";
        options.ResponseType = "code";
        options.UsePkce = true;
        options.SaveTokens = false;
        options.Scope.Add("email");
        options.TokenValidationParameters.ValidateIssuer = true;
        options.Events = new OpenIdConnectEvents
        {
            OnRedirectToIdentityProvider = context =>
            {
                context.ProtocolMessage.LoginHint = context.Properties.GetParameter<string>("login_hint");
                var prompt = context.Properties.GetParameter<string>("prompt");
                if (prompt != null) context.ProtocolMessage.Prompt = prompt;
                return Task.CompletedTask;
            },
            OnTokenValidated = async context =>
            {
                if (!string.Equals(context.Principal?.FindFirst("email_verified")?.Value, "true", StringComparison.OrdinalIgnoreCase))
                {
                    context.Fail("Google email has not been verified.");
                    return;
                }
                await backend_api.Services.SsoIdentityMapper.ValidateAndMapAsync(context, "Google", "@ictu.edu.vn");
            },
            OnRemoteFailure = context =>
            {
                context.HttpContext.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("Authentication.Google").LogWarning("Google SSO failed: {Failure}", context.Failure?.Message);
                var destination = context.Properties?.RedirectUri?.StartsWith("/admin.html", StringComparison.Ordinal) == true
                    ? "/admin.html?authError=sso" : "/index.html?authError=sso";
                context.Response.Redirect(destination);
                context.HandleResponse();
                return Task.CompletedTask;
            }
        };
    })
    .AddOpenIdConnect("Microsoft", options =>
    {
        var tenantId = builder.Configuration["Authentication:Microsoft:TenantId"];
        options.Authority = $"https://login.microsoftonline.com/{(Guid.TryParse(tenantId, out _) ? tenantId : "00000000-0000-0000-0000-000000000000")}/v2.0";
        options.ClientId = builder.Configuration["Authentication:Microsoft:ClientId"] ?? "not-configured";
        options.ClientSecret = builder.Configuration["Authentication:Microsoft:ClientSecret"] ?? "not-configured";
        options.CallbackPath = "/signin-microsoft";
        options.ResponseType = "code";
        options.UsePkce = true;
        options.SaveTokens = false;
        options.TokenValidationParameters.ValidateIssuer = true;
        options.Events = new OpenIdConnectEvents
        {
            OnTokenValidated = async context =>
            {
                if (!string.Equals(context.Principal?.FindFirst("tid")?.Value, tenantId, StringComparison.OrdinalIgnoreCase))
                {
                    context.Fail("Microsoft tenant does not match configuration.");
                    return;
                }
                await backend_api.Services.SsoIdentityMapper.ValidateAndMapAsync(context, "Microsoft", "@ms.ictu.edu.vn");
            },
            OnRemoteFailure = context =>
            {
                context.Response.Redirect("/student_web.html?authError=sso");
                context.HandleResponse();
                return Task.CompletedTask;
            }
        };
    });
builder.Services.AddAuthorization();

// The disposable HTTP smoke server uses a writable keyring under its isolated publish directory.
if (builder.Configuration["ICTU_HTTP_SMOKE"] == "1")
    builder.Services.AddDataProtection().PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(AppContext.BaseDirectory, "smoke-keys")));

// Add CORS
builder.Services.AddCors(options =>
{
    var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? Array.Empty<string>();
    options.AddDefaultPolicy(policy =>
    {
        if (allowedOrigins.Length > 0)
            policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials();
    });
});

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.ReferenceHandler = ReferenceHandler.IgnoreCycles;
        options.JsonSerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
    });

var app = builder.Build();
if (builder.Configuration["ICTU_HTTP_SMOKE"] == "1")
    Console.WriteLine($"HTTP smoke Data Protection: {app.Services.GetRequiredService<IDataProtectionProvider>().GetType().FullName}");

// Global Exception Handler -> Guarantees JSON response, NEVER raw HTML or text
app.UseExceptionHandler(errorApp =>
{
    errorApp.Run(async context =>
    {
        context.Response.StatusCode = 500;
        context.Response.ContentType = "application/json";
        var feature = context.Features.Get<IExceptionHandlerPathFeature>();
        app.Logger.LogError(feature?.Error, "Unhandled API error at {Path}", context.Request.Path);
        await context.Response.WriteAsJsonAsync(new { success = false, message = "Lỗi xử lý yêu cầu hệ thống." });
    });
});

// Ensure DB is created and auto-migrate missing tables
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    SqliteSchemaVersioning.Migrate(db, app.Environment.IsDevelopment());

    // Explicit administrator configuration applies to every environment and precedes optional demo data.
    AdminBootstrap.EnsureConfiguredAccount(db, app.Configuration["Admin:BootstrapEmail"],
        app.Configuration["Admin:BootstrapPassword"]);

    try
    {
        // Demo enrollments must never be provisioned in a production database.
        if (app.Environment.IsDevelopment() && !db.CourseClasses.Any() &&
            db.Subjects.Any(subject => subject.Id == 1) && db.Subjects.Any(subject => subject.Id == 2))
        {
            var c1 = new backend_api.Models.CourseClass
            {
                ClassCode = "CS301.01",
                ClassName = "Cơ sở dữ liệu & Hệ phân tán - Nhóm 01",
                SubjectId = 1,
                LecturerName = "TS. Nguyễn Văn A",
                LecturerEmail = "gv_nguyenvana@ictu.edu.vn",
                Semester = "Học kỳ 1",
                AcademicYear = "2026-2027",
                Room = "Lab 302 - Tòa C1",
                DayOfWeek = "Thứ Tư",
                Shift = "Tiết 1-3 (07:00 - 09:25)",
                ScheduleDescription = "Thứ Tư • Tiết 1-3 • Lab 302-C1",
                LearningMode = "Thực hành phòng Lab"
            };
            var c2 = new backend_api.Models.CourseClass
            {
                ClassCode = "AI402.01",
                ClassName = "Trí tuệ nhân tạo và Ứng dụng - Nhóm 01",
                SubjectId = 2,
                LecturerName = "ThS. Lê Thị B",
                LecturerEmail = "gv_lethib@ictu.edu.vn",
                Semester = "Học kỳ 1",
                AcademicYear = "2026-2027",
                Room = "Lab 405 - Tòa C2",
                DayOfWeek = "Thứ Ba",
                Shift = "Tiết 4-6 (09:35 - 12:00)",
                ScheduleDescription = "Thứ Ba • Tiết 4-6 • Lab 405-C2",
                LearningMode = "Thực hành phòng Lab"
            };
            var c3 = new backend_api.Models.CourseClass
            {
                ClassCode = "CS301.02",
                ClassName = "Cơ sở dữ liệu & Hệ phân tán - Nhóm 02",
                SubjectId = 1,
                LecturerName = "TS. Nguyễn Văn A",
                LecturerEmail = "gv_nguyenvana@ictu.edu.vn",
                Semester = "Học kỳ 1",
                AcademicYear = "2026-2027",
                Room = "Lab 304 - Tòa C1",
                DayOfWeek = "Thứ Sáu",
                Shift = "Tiết 7-9 (12:45 - 15:10)",
                ScheduleDescription = "Thứ Sáu • Tiết 7-9 • Lab 304-C1",
                LearningMode = "Thực hành phòng Lab"
            };
            db.CourseClasses.AddRange(c1, c2, c3);
            db.SaveChanges();

            db.ClassEnrollments.AddRange(
                new backend_api.Models.ClassEnrollment { CourseClassId = c1.Id, StudentCode = "DTC205122001", StudentName = "Nguyễn Văn An", AdministrativeClass = "K20-CNTT01", StudentEmail = "dtc205122001@ictu.edu.vn" },
                new backend_api.Models.ClassEnrollment { CourseClassId = c1.Id, StudentCode = "DTC205122002", StudentName = "Trần Thị Bình", AdministrativeClass = "K20-CNTT01", StudentEmail = "dtc205122002@ms.ictu.edu.vn" },
                new backend_api.Models.ClassEnrollment { CourseClassId = c1.Id, StudentCode = "DTC205122003", StudentName = "Lê Hoàng Cường", AdministrativeClass = "K20-CNTT02", StudentEmail = "dtc205122003@ictu.edu.vn" },
                new backend_api.Models.ClassEnrollment { CourseClassId = c2.Id, StudentCode = "DTC205122001", StudentName = "Nguyễn Văn An", AdministrativeClass = "K20-CNTT01", StudentEmail = "dtc205122001@ictu.edu.vn" },
                new backend_api.Models.ClassEnrollment { CourseClassId = c2.Id, StudentCode = "DTC215122010", StudentName = "Phạm Minh Đức", AdministrativeClass = "K21-KTPM01", StudentEmail = "dtc215122010@ictu.edu.vn" },
                new backend_api.Models.ClassEnrollment { CourseClassId = c3.Id, StudentCode = "DTC205122004", StudentName = "Đỗ Hải Nam", AdministrativeClass = "K20-CNTT02", StudentEmail = "dtc205122004@ictu.edu.vn" },
                new backend_api.Models.ClassEnrollment { CourseClassId = c3.Id, StudentCode = "DTC205122005", StudentName = "Vũ Thuỳ Linh", AdministrativeClass = "K20-CNTT03", StudentEmail = "dtc205122005@ictu.edu.vn" }
            );
            db.SaveChanges();

            var exam1 = db.Exams.FirstOrDefault(e => e.Id == 1);
            if (exam1 != null && exam1.CourseClassId == null)
            {
                exam1.CourseClassId = c1.Id;
                db.SaveChanges();
            }
        }

        // Provision missing demo identities on developer workstations, including older databases.
        if (app.Environment.IsDevelopment())
        {
            var demoAccounts = new[]
            {
                new backend_api.Models.UserAccount
                {
                    Email = "gv_nguyenvana@ictu.edu.vn",
                    FullName = "TS. Nguyễn Văn A (Giảng viên)",
                    Role = "Lecturer",
                    AuthProvider = "Google",
                    Department = "Khoa Công nghệ Thông tin - ICTU"
                },
                new backend_api.Models.UserAccount
                {
                    Email = "gv_lethib@ictu.edu.vn",
                    FullName = "ThS. Lê Thị B",
                    Role = "Lecturer",
                    AuthProvider = "Google",
                    Department = "Khoa Công nghệ Thông tin - ICTU"
                },
                new backend_api.Models.UserAccount
                {
                    Email = "gv_tranvanc@ictu.edu.vn",
                    FullName = "TS. Trần Văn C",
                    Role = "Lecturer",
                    AuthProvider = "Google",
                    Department = "Khoa Công nghệ Thông tin - ICTU"
                },
                new backend_api.Models.UserAccount
                {
                    Email = "dtc205122001@ictu.edu.vn",
                    FullName = "Nguyễn Văn An",
                    Role = "Student",
                    StudentCode = "DTC205122001",
                    AuthProvider = "Google",
                    Department = "Lớp K20-CNTT"
                },
                new backend_api.Models.UserAccount
                {
                    Email = "dtc205122002@ms.ictu.edu.vn",
                    FullName = "Trần Thị Bình",
                    Role = "Student",
                    StudentCode = "DTC205122002",
                    AuthProvider = "Microsoft",
                    Department = "Lớp K20-CNTT"
                },
                new backend_api.Models.UserAccount
                {
                    Email = "admin_lcms@ictu.edu.vn",
                    FullName = "Quản trị viên LCMS (demo)",
                    Role = "Admin",
                    AuthProvider = "Google",
                    Department = "Quản trị hệ thống"
                }
            };
            var existingEmails = db.Users.Select(u => u.Email.ToUpper()).ToHashSet();
            var missingAccounts = demoAccounts
                .Where(u => !existingEmails.Contains(u.Email.ToUpperInvariant())).ToList();
            if (missingAccounts.Count > 0)
            {
                db.Users.AddRange(missingAccounts);
                db.SaveChanges();
            }
        }
    }
    catch (Exception ex) when (app.Environment.IsDevelopment())
    {
        Console.WriteLine($"[DB Init Warning] {ex.Message}");
    }
}

app.UseCors();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        var name = context.File.Name;
        if (name.EndsWith(".html", StringComparison.OrdinalIgnoreCase) ||
            name is "auth.js" or "admin.js" or "app-init.js")
            context.Context.Response.Headers.CacheControl = "no-cache";
    }
});

app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHub<ExamHub>("/examHub");

Console.WriteLine("=================================================");
Console.WriteLine(" ICTU AI Assessment & Anti-Cheat Middle Tier API ");
Console.WriteLine(" Cổng chạy: http://localhost:5000               ");
Console.WriteLine($" Database: {Path.GetFullPath(dbPath)}");
Console.WriteLine(" SignalR Hub: /examHub                           ");
Console.WriteLine("=================================================");

// Keep the local Development default while honoring explicit test/deployment bindings.
if (app.Environment.IsDevelopment() &&
    string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ASPNETCORE_URLS")))
    app.Run("http://127.0.0.1:5000");
else app.Run();
