using System.Security.Claims;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Models;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

internal static class LcmsGroupCTests
{
    public static async Task RunAsync(Action<bool, string> check)
    {
        var dbPath = Path.Combine(Path.GetTempPath(), $"ictu-lcms-group-c-{Guid.NewGuid():N}.db");
        var connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = dbPath,
            DefaultTimeout = 30
        }.ToString();
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(connectionString).Options;

        try
        {
            await using (var seed = new ApplicationDbContext(options))
            {
                await seed.Database.EnsureCreatedAsync();
                seed.CourseClasses.Add(new CourseClass
                {
                    Id = 301, SubjectId = 1, ClassCode = "GROUPC.01", ClassName = "Concurrency",
                    LecturerEmail = "lecturer@ictu.edu.vn"
                });
                seed.ClassEnrollments.Add(new ClassEnrollment
                {
                    CourseClassId = 301, StudentCode = "SV001", StudentName = "Student"
                });
                seed.HomeAssignments.AddRange(
                    new HomeAssignment
                    {
                        Id = 3011, SubjectId = 1, CourseClassId = 301, Title = "Normal homework",
                        IsActive = true, DeadlineUtc = DateTime.UtcNow.AddDays(3), MaxRetakeCount = 1
                    },
                    new HomeAssignment
                    {
                        Id = 3012, SubjectId = 1, CourseClassId = 301, Title = "Expired homework",
                        IsActive = true, DeadlineUtc = DateTime.UtcNow.AddMinutes(-1)
                    },
                    new HomeAssignment
                    {
                        Id = 3016, SubjectId = 1, CourseClassId = 301, Title = "Index verification",
                        IsActive = true, DeadlineUtc = DateTime.UtcNow.AddDays(3)
                    });
                seed.InClassAssessments.Add(new InClassAssessment { Id = 3013, SubjectId = 1, Title = "Code review" });
                seed.ExamRoomSessions.Add(new ExamRoomSession
                {
                    Id = 3014, InClassAssessmentId = 3013, CourseClassId = 301,
                    SessionOtp = "123456", OtpExpiresAtUtc = DateTime.UtcNow.AddDays(1)
                });
                seed.CodeSubmissions.Add(new CodeSubmission
                {
                    Id = 3015, ExamRoomSessionId = 3014, StudentCode = "SV001",
                    StoredPath = "test.cs", OriginalFileName = "test.cs"
                });
                await seed.SaveChangesAsync();
            }

            await using (var connection = new SqliteConnection(connectionString))
            {
                await connection.OpenAsync();
                SqlitePerformanceIndexes.EnsureCreated(connection);
                SqlitePerformanceIndexes.EnsureCreated(connection);
                using var index = connection.CreateCommand();
                index.CommandText = "SELECT count(*) FROM sqlite_master WHERE type='index' AND name='IX_HomeSubmissions_Assignment_Student_Attempt_NoCase'";
                check(Convert.ToInt64(await index.ExecuteScalarAsync()) == 1,
                    "C: new SQLite databases enforce unique homework attempts");
            }

            await using (var seed = new ApplicationDbContext(options))
            {
                seed.HomeSubmissions.Add(new HomeSubmission
                {
                    HomeAssignmentId = 3016, StudentCode = "sv001", AttemptNumber = 1
                });
                await seed.SaveChangesAsync();
            }
            await using (var verify = new ApplicationDbContext(options))
            {
                verify.HomeSubmissions.Add(new HomeSubmission
                {
                    HomeAssignmentId = 3016, StudentCode = "SV001", AttemptNumber = 1
                });
                try
                {
                    await verify.SaveChangesAsync();
                    check(false, "C: unique attempt index rejects differing student-code case");
                }
                catch (DbUpdateException ex) when (ex.InnerException is SqliteException { SqliteErrorCode: 19 })
                {
                    check(true, "C: unique attempt index rejects differing student-code case");
                }
            }

            async Task<IActionResult> Submit(int assignmentId, string answer)
            {
                await using var db = new ApplicationDbContext(options);
                return await Student(db).SubmitHomeAssignment(assignmentId, new SubmitHomeAssignmentDto { AnswerText = answer });
            }

            async Task<IActionResult> GradeHome(int submissionId, double percent)
            {
                await using var db = new ApplicationDbContext(options);
                return await Lecturer(db).GradeHomeSubmission(submissionId, new GradeHomeSubmissionDto { CorrectPercent = percent });
            }

            async Task<IActionResult> ConfirmCode(double score)
            {
                await using var db = new ApplicationDbContext(options);
                return await Lecturer(db).ConfirmCodeSubmissionGrade(3015, new ConfirmGradeDto { Score = score });
            }

            var firstResults = await Task.WhenAll(
                Task.Run(() => Submit(3011, "first")), Task.Run(() => Submit(3011, "second")));
            check(firstResults.Count(r => Status(r) == 200) == 1 && firstResults.Count(r => Status(r) == 409) == 1,
                "C: simultaneous first homework submissions accept exactly one attempt");
            await using (var verify = new ApplicationDbContext(options))
            {
                check(await verify.HomeSubmissions.CountAsync(s => s.HomeAssignmentId == 3011) == 1,
                    "C: concurrent requests persist one first attempt");
            }

            var expiredResults = await Task.WhenAll(
                Task.Run(() => Submit(3012, "late first")), Task.Run(() => Submit(3012, "late second")));
            check(expiredResults.All(r => Status(r) == 409),
                "C: concurrent expired homework requests are rejected");
            await using (var verify = new ApplicationDbContext(options))
            {
                check(await verify.HomeSubmissions.CountAsync(s => s.HomeAssignmentId == 3012 && s.FailReason == "DeadlineMissed") == 1,
                    "C: concurrent expired homework creates one deadline record");
            }

            int firstId;
            await using (var verify = new ApplicationDbContext(options))
                firstId = await verify.HomeSubmissions.Where(s => s.HomeAssignmentId == 3011).Select(s => s.Id).SingleAsync();

            var homeGrades = await Task.WhenAll(
                Task.Run(() => GradeHome(firstId, 42)), Task.Run(() => GradeHome(firstId, 88)));
            check(homeGrades.Count(r => Status(r) == 200) == 1 && homeGrades.Count(r => Status(r) == 409) == 1,
                "C: simultaneous lecturer homework grades cannot overwrite each other");
            await using (var verify = new ApplicationDbContext(options))
            {
                var graded = await verify.HomeSubmissions.FindAsync(firstId);
                check(graded?.RawPercent is 42 or 88 && graded.Result == (graded.RawPercent == 42 ? "Fail" : "Pass"),
                    "C: persisted homework result matches the winning grade");
                if (graded!.Result == "Pass")
                {
                    // Prepare a legitimate failing submission for the retake workflow.
                    graded.Result = "Fail";
                    graded.RawPercent = 42;
                    graded.FailReason = "BelowThreshold";
                    await verify.SaveChangesAsync();
                }
            }

            async Task<IActionResult> RequestRetake()
            {
                await using var db = new ApplicationDbContext(options);
                return await Student(db).RequestHomeAssignmentRetake(3011);
            }
            async Task<IActionResult> ApproveRetake()
            {
                await using var db = new ApplicationDbContext(options);
                return await Lecturer(db).ApproveHomeAssignmentRetake(firstId);
            }

            var requests = await Task.WhenAll(Task.Run(RequestRetake), Task.Run(RequestRetake));
            check(requests.Count(r => Status(r) == 200) == 1 && requests.Count(r => Status(r) == 409) == 1,
                "C: parallel retake requests result in one state transition");
            var approvals = await Task.WhenAll(Task.Run(ApproveRetake), Task.Run(ApproveRetake));
            check(approvals.Count(r => Status(r) == 200) == 1 && approvals.Count(r => Status(r) is 400 or 409) == 1,
                "C: parallel lecturer retake approvals result in one state transition");

            var secondResults = await Task.WhenAll(
                Task.Run(() => Submit(3011, "retake one")), Task.Run(() => Submit(3011, "retake two")));
            check(secondResults.Count(r => Status(r) == 200) == 1 && secondResults.Count(r => Status(r) == 409) == 1,
                "C: simultaneous approved retakes accept exactly one next attempt");
            await using (var verify = new ApplicationDbContext(options))
            {
                var attempts = await verify.HomeSubmissions.Where(s => s.HomeAssignmentId == 3011)
                    .OrderBy(s => s.AttemptNumber).Select(s => s.AttemptNumber).ToListAsync();
                check(attempts.SequenceEqual([1, 2]), "C: retake attempt numbers are consecutive and unique");
            }

            var codeGrades = await Task.WhenAll(Task.Run(() => ConfirmCode(3.4)), Task.Run(() => ConfirmCode(9.1)));
            check(codeGrades.Count(r => Status(r) == 200) == 1 && codeGrades.Count(r => Status(r) == 409) == 1,
                "C: concurrent code-grade confirmations accept exactly one official score");
            await using (var verify = new ApplicationDbContext(options))
            {
                var grade = await verify.CodeSubmissions.FindAsync(3015);
                check(grade?.Status == "LecturerConfirmed" && grade.Score is 3.4 or 9.1 && grade.GradedAtUtc.HasValue,
                    "C: official code grade persists with confirmed state and timestamp");
            }

            // Legacy data may contain colliding attempts from versions without the index.
            // Keeping those rows must not abort additive index setup.
            await using (var legacy = new SqliteConnection("Data Source=:memory:"))
            {
                await legacy.OpenAsync();
                using var table = legacy.CreateCommand();
                table.CommandText = "CREATE TABLE HomeSubmissions (HomeAssignmentId INTEGER, StudentCode TEXT, AttemptNumber INTEGER);" +
                    "INSERT INTO HomeSubmissions VALUES (1, 'sv001', 1), (1, 'SV001', 1);";
                await table.ExecuteNonQueryAsync();
                SqlitePerformanceIndexes.EnsureCreated(legacy);
                using var count = legacy.CreateCommand();
                count.CommandText = "SELECT count(*) FROM HomeSubmissions";
                check(Convert.ToInt64(await count.ExecuteScalarAsync()) == 2,
                    "C: legacy conflicting attempts remain intact during index upgrade");
            }
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            if (File.Exists(dbPath)) File.Delete(dbPath);
            if (File.Exists(dbPath + "-wal")) File.Delete(dbPath + "-wal");
            if (File.Exists(dbPath + "-shm")) File.Delete(dbPath + "-shm");
        }
    }

    private static StudentController Student(ApplicationDbContext db) => new(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.Role, "Student"), new Claim("StudentCode", "sv001")], "test"))
            }
        }
    };

    private static LecturerController Lecturer(ApplicationDbContext db) => new(db, null!, null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.Role, "Lecturer"), new Claim(ClaimTypes.Email, "lecturer@ictu.edu.vn")], "test"))
            }
        }
    };

    private static int Status(IActionResult result) => result switch
    {
        ObjectResult value => value.StatusCode ?? 200,
        ForbidResult => 403,
        _ => 0
    };
}
