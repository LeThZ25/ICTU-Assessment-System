using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using backend_api.Controllers;
using backend_api.Data;
using backend_api.Models;
using backend_api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

internal static class RubricSnapshotTests
{
    public static async Task RunAsync(Action<bool, string> check)
    {
        await using var sqlite = new SqliteConnection("Data Source=:memory:");
        await sqlite.OpenAsync();
        SqliteSchemaVersioning.EnsureCurrent(sqlite);
        var options = new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(sqlite).Options;
        await using var db = new ApplicationDbContext(options);
        var subject = new Subject { Code = "H01-SNAPSHOT", Name = "Synthetic snapshot fixture", TotalCredits = 1 };
        db.Subjects.Add(subject);
        await db.SaveChangesAsync();
        const string teacher = "snapshot-teacher@example.invalid";
        var course = new CourseClass { SubjectId = subject.Id, ClassCode = "H01-1", ClassName = "H01 synthetic class", LecturerEmail = teacher };
        var assessment = new InClassAssessment { SubjectId = subject.Id, Title = "Original code exercise", WeightPercentage = 100 };
        db.AddRange(course, assessment);
        await db.SaveChangesAsync();
        foreach (var student in new[] { "H01A", "H01B", "H01C" })
            db.ClassEnrollments.Add(new ClassEnrollment { CourseClassId = course.Id, StudentCode = student, StudentName = student });
        var home = new HomeAssignment
        {
            SubjectId = subject.Id, CourseClassId = course.Id, Title = "Synthetic homework",
            DeadlineUtc = DateTime.UtcNow.AddHours(3), IsActive = true, PassThreshold = 60
        };
        db.Add(home);
        await db.SaveChangesAsync();
        var queue = new HomeworkAiGradingQueue();
        StudentController Student(string code) => new(db, null!, null!) { ControllerContext = Context("Student", "StudentCode", code) };
        var lecturer = new LecturerController(db, null!, null!) { ControllerContext = Context("Lecturer", ClaimTypes.Email, teacher) };
        AiRubric Rubric(string mark, int? homeId = null, int? assessmentId = null) => new()
        {
            SubjectId = subject.Id, HomeAssignmentId = homeId, InClassAssessmentId = assessmentId,
            AssessmentContext = homeId.HasValue ? "homework" : "in_class",
            Status = "Approved", ApprovedAtUtc = DateTime.UtcNow, CreatedByEmail = teacher,
            QuestionText = $"Synthetic prompt {mark}", ExpectedAnswer = $"Reference {mark}",
            RubricJson = new JsonObject { ["fixture"] = mark }.ToJsonString()
        };
        var unpinned = Ok(await Student("H01C").SubmitHomeAssignment(home.Id,
            new SubmitHomeAssignmentDto { AnswerText = "Answer submitted before any rubric" }, queue));
        check(!unpinned.GetProperty("aiGrading").GetBoolean(), "H01 homework: no approved rubric leaves the attempt for manual grading");

        var rubricA = Rubric("Home-A", homeId: home.Id);
        var roomA = Rubric("Room-A", assessmentId: assessment.Id);
        db.AddRange(rubricA, roomA);
        await db.SaveChangesAsync();
        var oldResult = Ok(await Student("H01A").SubmitHomeAssignment(home.Id,
            new SubmitHomeAssignmentDto { AnswerText = "Answer bound to A" }, queue));
        var oldId = oldResult.GetProperty("submission").GetProperty("Id").GetInt32();
        check(oldResult.GetProperty("aiGrading").GetBoolean() &&
            !oldResult.GetRawText().Contains("rubric", StringComparison.OrdinalIgnoreCase),
            "H01 homework: the student receives no private rubric payload");
        var published = Ok(await lecturer.PublishExamRoomSession(assessment.Id,
            new PublishSessionDto { CourseClassId = course.Id, IpPolicy = "any" }, new ConfigurationBuilder().Build()));
        var oldRoomId = published.GetProperty("session").GetProperty("Id").GetInt32();
        var oldRoom = await db.ExamRoomSessions.SingleAsync(x => x.Id == oldRoomId);
        check(oldRoom.GradingSnapshotJson?.Contains("Room-A", StringComparison.Ordinal) == true &&
            !published.GetRawText().Contains("Room-A", StringComparison.Ordinal) &&
            !JsonSerializer.Serialize(oldRoom, new JsonSerializerOptions
            {
                ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles
            }).Contains("Room-A", StringComparison.Ordinal),
            "H01 code room: publishing freezes rubric and hides it from JSON responses");

        var rubricB = Rubric("Home-B", homeId: home.Id);
        rubricB.Status = "Draft";
        var roomB = Rubric("Room-B", assessmentId: assessment.Id);
        db.RemoveRange(rubricA, roomA);
        db.AddRange(rubricB, roomB);
        assessment.Title = "Changed live code exercise";
        oldRoom.Status = "Closed";
        await db.SaveChangesAsync();
        var stub = new Module3QuestionStub();
        var approved = Ok(await lecturer.ApproveAiRubric(rubricB.Id, stub, queue));
        check(approved.GetProperty("queuedSubmissions").GetInt32() == 0, "H01 homework: approval does not enqueue older unpinned work");
        var newResult = Ok(await Student("H01B").SubmitHomeAssignment(home.Id,
            new SubmitHomeAssignmentDto { AnswerText = "Answer bound to B" }, queue));
        var newId = newResult.GetProperty("submission").GetProperty("Id").GetInt32();
        var newRoomResult = Ok(await lecturer.PublishExamRoomSession(assessment.Id,
            new PublishSessionDto { CourseClassId = course.Id, IpPolicy = "any" }, new ConfigurationBuilder().Build()));
        var newRoomId = newRoomResult.GetProperty("session").GetProperty("Id").GetInt32();
        var withoutRubricId = unpinned.GetProperty("submission").GetProperty("Id").GetInt32();

        var seen = new List<(string Mark, string Prompt, string Ref)>();
        var failOnce = true;
        stub.GradeRespond = json =>
        {
            var marker = json["rubric"]!["fixture"]!.GetValue<string>();
            seen.Add((marker, json["question"]!.GetValue<string>(), json["expected_answer"]!.GetValue<string>()));
            if (marker == "Home-A" && failOnce)
            {
                failOnce = false;
                return Module3Result.Fail(503, "TEST_UNAVAILABLE", "Synthetic outage");
            }
            return new Module3Result { Ok = true, StatusCode = 200, Body = new JsonObject
            {
                ["result"] = "PASS", ["status"] = "final", ["suggested_total"] = 8.0, ["max_score"] = 10.0
            }};
        };
        await using (var afterRestart = new ApplicationDbContext(options))
        {
            var grader = new HomeworkAiGrader(afterRestart, stub, NullLogger<HomeworkAiGrader>.Instance);
            check((await grader.GradeAsync(oldId)).Outcome == HomeworkAiOutcome.AiFailed,
                "H01 homework: outage keeps the original pending attempt");
        }
        await using (var anotherWorkerScope = new ApplicationDbContext(options))
        {
            var grader = new HomeworkAiGrader(anotherWorkerScope, stub, NullLogger<HomeworkAiGrader>.Instance);
            check((await grader.GradeAsync(oldId)).Outcome == HomeworkAiOutcome.Graded &&
                (await grader.GradeAsync(newId)).Outcome == HomeworkAiOutcome.Graded &&
                (await grader.GradeAsync(withoutRubricId)).Outcome == HomeworkAiOutcome.NoApprovedRubric &&
                seen.SequenceEqual(new[] { ("Home-A", "Synthetic prompt Home-A", "Reference Home-A"),
                    ("Home-A", "Synthetic prompt Home-A", "Reference Home-A"), ("Home-B", "Synthetic prompt Home-B", "Reference Home-B") }),
                "H01 homework: retry reads original JSON after source deletion, new work uses B and legacy work is not backfilled");
        }

        var sourceFile = Path.Combine(Path.GetTempPath(), $"ictu-h01-code-{Guid.NewGuid():N}.sql");
        await File.WriteAllTextAsync(sourceFile, "-- synthetic fixture\nSELECT 1;");
        try
        {
            var oldCode = new CodeSubmission { ExamRoomSessionId = oldRoomId, StudentCode = "H01A", StoredPath = sourceFile, OriginalFileName = "sample.sql" };
            var newCode = new CodeSubmission { ExamRoomSessionId = newRoomId, StudentCode = "H01B", StoredPath = sourceFile, OriginalFileName = "sample.sql" };
            db.AddRange(oldCode, newCode);
            await db.SaveChangesAsync();
            Ok(await lecturer.GradeCodeByAi(oldCode.Id, stub));
            Ok(await lecturer.GradeCodeByAi(newCode.Id, stub));
            check(seen.TakeLast(2).SequenceEqual(new[] { ("Room-A", "Synthetic prompt Room-A", "Reference Room-A"),
                ("Room-B", "Synthetic prompt Room-B", "Reference Room-B") }) &&
                await db.CodeSubmissions.AsNoTracking().Where(s => s.Id == oldCode.Id || s.Id == newCode.Id)
                    .AllAsync(s => s.Score == null && s.AiSuggestedScore == 8),
                "H01 code room: old and new rooms use different frozen rubrics, both pending lecturer confirmation");
        }
        finally { File.Delete(sourceFile); }

        await using var oldSchema = new SqliteConnection("Data Source=:memory:");
        await oldSchema.OpenAsync();
        sqlite.BackupDatabase(oldSchema);
        using (var downgrade = oldSchema.CreateCommand())
        {
            downgrade.CommandText = """
                ALTER TABLE ExamSessions DROP COLUMN AiRubricSnapshotJson;
                ALTER TABLE HomeSubmissions DROP COLUMN AiRubricSnapshotJson;
                ALTER TABLE ExamRoomSessions DROP COLUMN GradingSnapshotJson;
                ALTER TABLE CodeSubmissions DROP COLUMN AiCriteriaJson;
                ALTER TABLE CodeSubmissions DROP COLUMN AiFlags;
                DELETE FROM SchemaMigrations WHERE Version = 9;
                """;
            downgrade.ExecuteNonQuery();
        }
        await using var upgraded = new SqliteConnection("Data Source=:memory:");
        await upgraded.OpenAsync();
        oldSchema.BackupDatabase(upgraded);
        SqliteSchemaVersioning.EnsureCurrent(upgraded);
        SqliteSchemaVersioning.EnsureCurrent(upgraded);
        await using var restored = new ApplicationDbContext(new DbContextOptionsBuilder<ApplicationDbContext>().UseSqlite(upgraded).Options);
        var restoredOld = await restored.HomeSubmissions.SingleAsync(s => s.Id == oldId);
        check(restoredOld.AiRubricSnapshotJson == null && restoredOld.Result == "Pass" &&
              (await restored.ExamRoomSessions.SingleAsync(s => s.Id == oldRoomId)).GradingSnapshotJson == null &&
              await restored.CodeSubmissions.CountAsync() == 2,
            "H01 migration: SQLite v8 backup keeps existing verdicts and leaves historical rubric snapshots unknown");
    }

    private static ControllerContext Context(string role, string key, string value) => new()
    {
        HttpContext = new DefaultHttpContext
        {
            User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.Role, role), new Claim(key, value)], "test"))
        }
    };

    private static JsonElement Ok(IActionResult result) => result is OkObjectResult ok
        ? JsonSerializer.SerializeToElement(ok.Value)
        : throw new InvalidOperationException($"Expected success in rubric snapshot regression: {result}");
}
