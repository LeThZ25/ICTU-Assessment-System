using System.Security.Claims;
using System.Text.Json;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

internal static class ExamOtpLifecycleTests
{
    public static async Task RunAsync(Action<bool, string> check)
    {
        using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(connection).Options;
        await using var db = new ApplicationDbContext(options);
        await db.Database.EnsureCreatedAsync();

        db.CourseClasses.Add(new CourseClass
        {
            Id = 650, SubjectId = 1, ClassCode = "OTP.01", ClassName = "OTP class",
            LecturerEmail = "owner@ictu.edu.vn"
        });
        db.ClassEnrollments.AddRange(
            new ClassEnrollment { CourseClassId = 650, StudentCode = "SV650", StudentName = "Student A" },
            new ClassEnrollment { CourseClassId = 650, StudentCode = "SV651", StudentName = "Student B" });
        db.Exams.Add(new Exam
        {
            Id = 650, SubjectId = 1, CourseClassId = 650,
            Title = "OTP lifecycle", RequiresOtp = true, IsActive = false,
            AccessCode = string.Empty, DurationMinutes = 45
        });
        await db.SaveChangesAsync();

        var owner = Lecturer(db, "owner@ictu.edu.vn");
        var outsider = Lecturer(db, "outsider@ictu.edu.vn");
        var student = Student(db, "SV650");
        var secondStudent = Student(db, "SV651");

        check(Status(await outsider.ToggleExamStatus(650)) == 403,
            "OTP: another lecturer cannot open the room");
        check(Status(await owner.ToggleExamStatus(650, 7)) == 400 && !db.Exams.Local.Single(e => e.Id == 650).IsActive,
            "OTP: only supported five, ten or fifteen minute lifetimes are accepted");
        var occupied = owner.GenerateExamOtp();
        db.Exams.Add(new Exam { Id = 651, SubjectId = 1, CourseClassId = 650, Title = "Parallel",
            IsActive = true, RequiresOtp = true, AccessCode = occupied, OtpExpiresAtUtc = DateTime.UtcNow.AddMinutes(15) });
        await db.SaveChangesAsync();
        var random = owner.GenerateExamOtp;
        owner.GenerateExamOtp = () => occupied;
        check(Status(await owner.ToggleExamStatus(650, 5)) == 503 &&
            !await db.Exams.AsNoTracking().AnyAsync(e => e.Id == 650 && e.IsActive) &&
            !await db.ExamOtpAudits.AnyAsync(a => a.ExamId == 650),
            "QA09 exhausted candidates leave room closed without false audit");
        var collide = true;
        owner.GenerateExamOtp = () => { if (!collide) return random(); collide = false; return occupied; };
        var beforeOpen = DateTime.UtcNow;
        var opened = Value(await owner.ToggleExamStatus(650, 5));
        var firstCode = opened.GetProperty("accessCode").GetString()!;
        check(firstCode != occupied, "QA09 open skips occupied candidate");
        var expires = opened.GetProperty("otpExpiresAtUtc").GetDateTime();
        check(firstCode.Length == 6 && firstCode.All(char.IsAsciiDigit) &&
            expires >= beforeOpen.AddMinutes(5) && expires <= DateTime.UtcNow.AddMinutes(5),
            "OTP: opening the room creates a six-digit expiring code on the server");
        check(Status(await outsider.GetExamOtpHistory(650)) == 403,
            "OTP: only the assigned lecturer can view issuance history");
        check(Status(await owner.ReissueExamOtp(650, 6)) == 400,
            "OTP: invalid reissue duration is rejected");

        check(Status(await Student(db, "SV999").StartExam(Join(650, "SV999", firstCode))) == 400,
            "OTP: unenrolled students cannot join");
        check(Status(await student.StartExam(Join(650, "SV651", firstCode))) == 403,
            "OTP: a student cannot impersonate a different identity");
        check(Status(await student.StartExam(Join(650, "SV650", "123NOT"))) == 400,
            "OTP: an invalid code is rejected and counted");

        collide = true;
        var reissued = Value(await owner.ReissueExamOtp(650, 10));
        check(reissued.GetProperty("accessCode").GetString() != occupied, "QA09 rotation skips occupied candidate");
        var secondCode = reissued.GetProperty("accessCode").GetString()!;
        check(secondCode.Length == 6 && secondCode != firstCode &&
            reissued.GetProperty("otpExpiresAtUtc").GetDateTime() > DateTime.UtcNow.AddMinutes(9),
            "OTP: reissue replaces the code and renews its lifetime");
        check(Status(await student.StartExam(Join(650, "SV650", firstCode))) == 400,
            "OTP: reissued codes revoke the previous one immediately");

        var joined = Value(await student.StartExam(Join(650, "SV650", secondCode)));
        var sessionId = joined.GetProperty("SessionId").GetInt32();
        check(sessionId > 0 && await db.ExamSessions.CountAsync(s => s.ExamId == 650) == 1,
            "OTP: an enrolled student starts exactly one session with the valid code");
        var again = Value(await student.StartExam(Join(650, "SV650", "")));
        check(again.GetProperty("SessionId").GetInt32() == sessionId &&
            await db.ExamSessions.CountAsync(s => s.ExamId == 650) == 1,
            "OTP: repeated joins resume the existing session without creating another");

        var room = await db.Exams.SingleAsync(e => e.Id == 650);
        room.OtpExpiresAtUtc = DateTime.UtcNow.AddSeconds(-1);
        await db.SaveChangesAsync();
        check(Status(await secondStudent.StartExam(Join(650, "SV651", secondCode))) == 410,
            "OTP: expired codes reject new students");
        check(Value(await student.StartExam(Join(650, "SV650", "")))
            .GetProperty("SessionId").GetInt32() == sessionId,
            "OTP: a valid in-progress session resumes after the join code expires");

        var closed = Value(await owner.ToggleExamStatus(650));
        check(!closed.GetProperty("isActive").GetBoolean() &&
            closed.GetProperty("accessCode").ValueKind == JsonValueKind.Null,
            "OTP: closing the room removes the active code");
        check(Status(await secondStudent.StartExam(Join(650, "SV651", secondCode))) == 409,
            "OTP: a closed room rejects new joins");
        check(Value(await student.StartExam(Join(650, "SV650", "")))
            .GetProperty("SessionId").GetInt32() == sessionId,
            "OTP: closing the room does not interrupt a valid existing session");
        check(Status(await owner.ReissueExamOtp(650)) == 409,
            "OTP: codes can be reissued only while the room is open");

        var reopened = Value(await owner.ToggleExamStatus(650, 15));
        var thirdCode = reopened.GetProperty("accessCode").GetString()!;
        for (var i = 0; i < 4; i++)
            check(Status(await secondStudent.StartExam(Join(650, "SV651", "wrong"))) == 400,
                $"OTP: incorrect attempt {i + 1} is rejected");
        check(Status(await secondStudent.StartExam(Join(650, "SV651", "wrong"))) == 429 &&
            Status(await secondStudent.StartExam(Join(650, "SV651", thirdCode))) == 429,
            "OTP: five incorrect attempts lock new joins even with the correct code");

        var audit = Value(await owner.GetExamOtpHistory(650));
        check(audit.GetArrayLength() == 4 &&
            audit.EnumerateArray().Any(e => e.GetProperty("Action").GetString() == "Reissued"),
            "OTP: opening, reissuing and closing the room are audited");
    }

    private static StartExamDto Join(int examId, string studentCode, string code) =>
        new() { ExamId = examId, StudentCode = studentCode, AccessCode = code };

    private static JsonElement Value(IActionResult result) => result is OkObjectResult ok
        ? JsonSerializer.SerializeToElement(ok.Value)
        : throw new InvalidOperationException($"Expected OK, got {result.GetType().Name}");

    private static int Status(IActionResult result) => result switch
    {
        ObjectResult value => value.StatusCode ?? 200,
        ForbidResult => 403,
        _ => 0
    };

    private static LecturerController Lecturer(ApplicationDbContext db, string email) => new(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.Role, "Lecturer"), new Claim(ClaimTypes.Email, email)], "test"))
            }
        }
    };

    private static StudentController Student(ApplicationDbContext db, string code) => new(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.Role, "Student"), new Claim("StudentCode", code)], "test"))
            }
        }
    };
}
